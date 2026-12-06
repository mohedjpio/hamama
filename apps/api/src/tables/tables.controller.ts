import {
  Body, Controller, Delete, Get, Param, ParseUUIDPipe, Patch, Post, Query, Res, UseGuards,
} from '@nestjs/common';
import { Response } from 'express';
import { RestaurantRole } from '@prisma/client';
import { RestaurantGuard } from '../common/guards/restaurant.guard';
import { CurrentMembership, MembershipInfo, RestaurantRoles } from '../common/decorators';
import { TablesService } from './tables.service';
import { CreateTableDto, ReorderTablesDto, UpdateTableDto } from './dto/tables.dto';

/**
 * Dine-in tables. The owner sets the floor up (add, rename, remove, reorder);
 * everyone on staff can read the list, because the till and the cashier's tab
 * show it.
 */
@Controller('restaurants/:restaurantId/tables')
@UseGuards(RestaurantGuard)
export class TablesController {
  constructor(private readonly tables: TablesService) {}

  @Get()
  @RestaurantRoles(RestaurantRole.CASHIER)
  list(@CurrentMembership() m: MembershipInfo) {
    return this.tables.list(m.restaurantId);
  }

  /** The till's floor view: each table with what is open on it. Cashier and up. */
  @Get('board')
  @RestaurantRoles(RestaurantRole.CASHIER)
  board(@CurrentMembership() m: MembershipInfo) {
    return this.tables.board(m.restaurantId);
  }

  /**
   * Clear a table: close the party's open session once nothing is owed on it.
   * Cashier and up, because it is the cashier working the floor who does it.
   */
  @Post(':tableId/clear')
  @RestaurantRoles(RestaurantRole.CASHIER)
  clear(@CurrentMembership() m: MembershipInfo, @Param('tableId', ParseUUIDPipe) tableId: string) {
    return this.tables.clear(m.restaurantId, tableId, m.userId);
  }

  @Post()
  @RestaurantRoles(RestaurantRole.OWNER)
  create(@CurrentMembership() m: MembershipInfo, @Body() dto: CreateTableDto) {
    return this.tables.create(m.restaurantId, dto);
  }

  @Post('reorder')
  @RestaurantRoles(RestaurantRole.OWNER)
  reorder(@CurrentMembership() m: MembershipInfo, @Body() dto: ReorderTablesDto) {
    return this.tables.reorder(m.restaurantId, dto);
  }

  @Patch(':tableId')
  @RestaurantRoles(RestaurantRole.OWNER)
  update(
    @CurrentMembership() m: MembershipInfo,
    @Param('tableId', ParseUUIDPipe) tableId: string,
    @Body() dto: UpdateTableDto,
  ) {
    return this.tables.update(m.restaurantId, tableId, dto);
  }

  /** Owner-only: kill the printed code for this table and issue a new one. */
  @Post(':tableId/rotate-token')
  @RestaurantRoles(RestaurantRole.OWNER)
  rotateToken(@CurrentMembership() m: MembershipInfo, @Param('tableId', ParseUUIDPipe) tableId: string) {
    return this.tables.rotateToken(m.restaurantId, tableId);
  }

  @Delete(':tableId')
  @RestaurantRoles(RestaurantRole.OWNER)
  remove(@CurrentMembership() m: MembershipInfo, @Param('tableId', ParseUUIDPipe) tableId: string) {
    return this.tables.remove(m.restaurantId, tableId);
  }

  /** Print-ready QR for one table: ?format=svg (default) or ?format=json for the encoded URL. */
  @Get(':tableId/qr')
  @RestaurantRoles(RestaurantRole.CASHIER)
  async qr(
    @CurrentMembership() m: MembershipInfo,
    @Param('tableId', ParseUUIDPipe) tableId: string,
    @Query('format') format: string,
    @Res() res: Response,
  ): Promise<void> {
    if (format === 'json') {
      res.json(await this.tables.qrUrl(m.restaurantId, tableId));
      return;
    }
    const svg = await this.tables.qrSvg(m.restaurantId, tableId);
    res.type('image/svg+xml').send(svg);
  }
}
