import { Controller, Get, Query, Res, UseGuards } from '@nestjs/common';
import { Response } from 'express';
import * as QRCode from 'qrcode';
import { RestaurantRole } from '@prisma/client';
import { RestaurantGuard } from '../common/guards/restaurant.guard';
import { CurrentMembership, MembershipInfo, RestaurantRoles } from '../common/decorators';
import { PrismaService } from '../prisma/prisma.service';
import { errors } from '../common/errors';

@Controller('restaurants/:restaurantId/qr')
@UseGuards(RestaurantGuard)
export class QrController {
  constructor(private readonly prisma: PrismaService) {}

  /** QR code pointing at the public menu URL: {PUBLIC_WEB_BASE_URL}/m/{slug}?ref=qr (ref marks QR scans for analytics). */
  @Get()
  @RestaurantRoles(RestaurantRole.MANAGER)
  async qr(
    @CurrentMembership() m: MembershipInfo,
    @Query('format') format: string,
    @Res() res: Response,
  ): Promise<void> {
    const restaurant = await this.prisma.client.restaurant.findUnique({
      where: { id: m.restaurantId },
      select: { slug: true },
    });
    if (!restaurant) throw errors.restaurantNotFound();

    const base = (process.env.PUBLIC_WEB_BASE_URL ?? 'http://localhost:3000').replace(/\/$/, '');
    const url = `${base}/m/${restaurant.slug}?ref=qr`;

    if (format === 'svg') {
      const svg = await QRCode.toString(url, { type: 'svg', margin: 2 });
      res.type('image/svg+xml').send(svg);
      return;
    }
    const png = await QRCode.toBuffer(url, { type: 'png', margin: 2, width: 512 });
    res.type('image/png').send(png);
  }
}
