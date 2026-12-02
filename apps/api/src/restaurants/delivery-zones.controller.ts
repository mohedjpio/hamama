import { Body, Controller, Delete, Get, Param, ParseUUIDPipe, Patch, Post, UseGuards } from '@nestjs/common';
import { RestaurantRole } from '@prisma/client';
import { RestaurantGuard } from '../common/guards/restaurant.guard';
import { RestaurantRoles } from '../common/decorators';
import { RestaurantsService } from './restaurants.service';
import { CreateDeliveryZoneDto, UpdateDeliveryZoneDto } from './dto/delivery-zones.dto';

@Controller('restaurants/:restaurantId/delivery-zones')
export class DeliveryZonesController {
  constructor(private readonly restaurants: RestaurantsService) {}

  @Get()
  @UseGuards(RestaurantGuard)
  @RestaurantRoles(RestaurantRole.CASHIER)
  list(@Param('restaurantId', ParseUUIDPipe) restaurantId: string) {
    return this.restaurants.listDeliveryZones(restaurantId);
  }

  @Post()
  @UseGuards(RestaurantGuard)
  @RestaurantRoles(RestaurantRole.MANAGER)
  create(
    @Param('restaurantId', ParseUUIDPipe) restaurantId: string,
    @Body() dto: CreateDeliveryZoneDto,
  ) {
    return this.restaurants.createDeliveryZone(restaurantId, dto);
  }

  @Patch(':zoneId')
  @UseGuards(RestaurantGuard)
  @RestaurantRoles(RestaurantRole.MANAGER)
  update(
    @Param('restaurantId', ParseUUIDPipe) restaurantId: string,
    @Param('zoneId', ParseUUIDPipe) zoneId: string,
    @Body() dto: UpdateDeliveryZoneDto,
  ) {
    return this.restaurants.updateDeliveryZone(restaurantId, zoneId, dto);
  }

  @Delete(':zoneId')
  @UseGuards(RestaurantGuard)
  @RestaurantRoles(RestaurantRole.MANAGER)
  remove(
    @Param('restaurantId', ParseUUIDPipe) restaurantId: string,
    @Param('zoneId', ParseUUIDPipe) zoneId: string,
  ) {
    return this.restaurants.deleteDeliveryZone(restaurantId, zoneId);
  }
}
