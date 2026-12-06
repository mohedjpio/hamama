import {
  Body, CanActivate, Controller, Delete, ExecutionContext, Get, Injectable, Ip, MessageEvent, Param, ParseUUIDPipe, Post, Req, Sse, UseGuards,
} from '@nestjs/common';
import { RestaurantRole } from '@prisma/client';
import { IsOptional, IsString, Length, MaxLength, Matches, IsBoolean } from 'class-validator';
import { Observable } from 'rxjs';
import { CurrentMembership, MembershipInfo, Public, RestaurantRoles } from '../common/decorators';
import { RestaurantGuard } from '../common/guards/restaurant.guard';
import { PrintEvents } from './print-events';
import { AgentDevice, PrintingService } from './printing.service';

export class PairDto {
  // 8 chars, case-insensitive: the service upper-cases before hashing.
  @IsString() @Matches(/^[A-Za-z0-9]{8}$/) code!: string;
  @IsOptional() @IsString() @MaxLength(60) name?: string;
}
export class ClaimDto {
  @IsString() @Length(4, 60) tabId!: string;
}
export class HealthDto {
  @IsBoolean() printerOk!: boolean;
  @IsOptional() @IsString() @MaxLength(200) error?: string;
}
export class AckDto {
  @IsBoolean() ok!: boolean;
  @IsOptional() @IsBoolean() offline?: boolean;
  @IsOptional() @IsString() @MaxLength(300) error?: string;
}

/** Manager and cashier side: pair, list, test, retry. */
@Controller('restaurants/:restaurantId/print')
@UseGuards(RestaurantGuard)
export class PrintingController {
  constructor(private readonly printing: PrintingService) {}

  @Post('pairings')
  @RestaurantRoles(RestaurantRole.MANAGER)
  pairing(@CurrentMembership() m: MembershipInfo) {
    return this.printing.createPairing(m.restaurantId, m.userId);
  }

  @Get('devices')
  @RestaurantRoles(RestaurantRole.CASHIER)
  devices(@CurrentMembership() m: MembershipInfo) {
    return this.printing.listDevices(m.restaurantId);
  }

  /** What is waiting, failed, and printed in the last day - for the printers page and the board. */
  @Get('queue')
  @RestaurantRoles(RestaurantRole.CASHIER)
  queue(@CurrentMembership() m: MembershipInfo) {
    return this.printing.queueState(m.restaurantId);
  }

  /** Any open dashboard page leases the next due job. Two pages never get the same one. */
  @Post('jobs/claim')
  @RestaurantRoles(RestaurantRole.CASHIER)
  claimJob(@CurrentMembership() m: MembershipInfo, @Body() dto: ClaimDto) {
    return this.printing.claimForBrowser(m.restaurantId, dto.tabId);
  }

  @Post('jobs/:jobId/ack')
  @RestaurantRoles(RestaurantRole.CASHIER)
  ackJob(@CurrentMembership() m: MembershipInfo, @Param('jobId', ParseUUIDPipe) jobId: string, @Body() dto: AckDto) {
    return this.printing.ackForBrowser(m.restaurantId, jobId, dto);
  }

  @Get('jobs/failed')
  @RestaurantRoles(RestaurantRole.CASHIER)
  failed(@CurrentMembership() m: MembershipInfo) {
    return this.printing.listFailedJobs(m.restaurantId);
  }

  @Delete('devices/:deviceId')
  @RestaurantRoles(RestaurantRole.MANAGER)
  remove(@CurrentMembership() m: MembershipInfo, @Param('deviceId', ParseUUIDPipe) deviceId: string) {
    return this.printing.removeDevice(m.restaurantId, deviceId);
  }

  @Post('devices/:deviceId/test')
  @RestaurantRoles(RestaurantRole.MANAGER)
  test(@CurrentMembership() m: MembershipInfo, @Param('deviceId', ParseUUIDPipe) deviceId: string) {
    return this.printing.testPage(m.restaurantId, deviceId);
  }

  @Post('jobs/:jobId/retry')
  @RestaurantRoles(RestaurantRole.CASHIER)
  retry(@CurrentMembership() m: MembershipInfo, @Param('jobId', ParseUUIDPipe) jobId: string) {
    return this.printing.retryJob(m.restaurantId, jobId);
  }
}

@Injectable()
export class PrintAgentGuard implements CanActivate {
  constructor(private readonly printing: PrintingService) {}
  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const req = ctx.switchToHttp().getRequest();
    const h = String(req.headers?.authorization ?? '');
    const dev = await this.printing.authenticate(h.startsWith('Bearer ') ? h.slice(7).trim() : undefined);
    await this.printing.touch(dev.id);
    req.printDevice = dev;
    return true;
  }
}

/** The till agent. Authenticates with its device token, never a user session. */
@Public()
@Controller('print-agent')
export class PrintAgentController {
  constructor(private readonly printing: PrintingService, private readonly events: PrintEvents) {}

  @Post('pair')
  pair(@Body() dto: PairDto, @Ip() ip: string) {
    return this.printing.pair(dto.code, dto.name ?? 'Till', ip);
  }

  /** Pushes `job` (data = {jobId}) for every claimable job, now and as they appear; `ping` every 20s. */
  @Sse('stream')
  @UseGuards(PrintAgentGuard)
  stream(@Req() req: { printDevice: AgentDevice }): Observable<MessageEvent> {
    const dev = req.printDevice;
    return new Observable<MessageEvent>((sub) => {
      const seen = new Set<string>();
      const push = (jobId: string) => { sub.next({ type: 'job', data: { jobId } } as MessageEvent); seen.add(jobId); };
      const off = this.events.subscribe(dev.id, push);
      void this.printing.dueJobIds(dev).then((ids) => ids.filter((i) => !seen.has(i)).forEach(push)).catch(() => undefined);
      const beat = setInterval(() => {
        sub.next({ type: 'ping', data: { ts: Date.now() } } as MessageEvent);
        void this.printing.touch(dev.id);
      }, 20_000);
      return () => { off(); clearInterval(beat); };
    });
  }

  /** Poll fallback if the stream is down. */
  @Get('jobs/due')
  @UseGuards(PrintAgentGuard)
  async due(@Req() req: { printDevice: AgentDevice }) {
    return { jobIds: await this.printing.dueJobIds(req.printDevice) };
  }

  /** Printer reachability as the agent sees it (after every print attempt). */
  @Post('health')
  @UseGuards(PrintAgentGuard)
  health(@Req() req: { printDevice: AgentDevice }, @Body() dto: HealthDto) {
    return this.printing.reportPrinter(req.printDevice, dto.printerOk, dto.error);
  }

  @Post('jobs/:jobId/claim')
  @UseGuards(PrintAgentGuard)
  claim(@Req() req: { printDevice: AgentDevice }, @Param('jobId', ParseUUIDPipe) jobId: string) {
    return this.printing.claim(req.printDevice, jobId);
  }

  @Post('jobs/:jobId/ack')
  @UseGuards(PrintAgentGuard)
  ack(@Req() req: { printDevice: AgentDevice }, @Param('jobId', ParseUUIDPipe) jobId: string, @Body() dto: AckDto) {
    return this.printing.ack(req.printDevice, jobId, dto);
  }
}
