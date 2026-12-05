import { Body, Controller, Get, Param, ParseFloatPipe, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { RestaurantRole } from '@prisma/client';
import { RestaurantsService } from './restaurants.service';
import { CreateRestaurantDto, UpdateAutoPrintDto, UpdateRestaurantDto, UpdateSettingsDto } from './dto/restaurant.dto';
import { CurrentUser, AuthUser, CurrentMembership, MembershipInfo, RestaurantRoles } from '../common/decorators';
import { RestaurantGuard } from '../common/guards/restaurant.guard';
import { ParseUUIDPipe } from '@nestjs/common';

@Controller('restaurants')
export class RestaurantsController {
  constructor(private readonly restaurants: RestaurantsService) {}

  @Post()
  create(@CurrentUser() user: AuthUser, @Body() dto: CreateRestaurantDto) {
    return this.restaurants.create(user.id, dto);
  }

  @Get()
  listMine(@CurrentUser() user: AuthUser) {
    return this.restaurants.listMine(user.id);
  }

  @Get(':restaurantId')
  @UseGuards(RestaurantGuard)
  @RestaurantRoles(RestaurantRole.KITCHEN)
  getOne(@Param('restaurantId', ParseUUIDPipe) restaurantId: string) {
    return this.restaurants.getById(restaurantId);
  }

  @Patch(':restaurantId/settings/auto-print')
  @UseGuards(RestaurantGuard)
  @RestaurantRoles(RestaurantRole.CASHIER)
  setAutoPrint(
    @Param('restaurantId', ParseUUIDPipe) restaurantId: string,
    @Body() dto: UpdateAutoPrintDto,
  ) {
    return this.restaurants.setAutoPrint(restaurantId, dto.autoPrint);
  }

  @Patch(':restaurantId/settings')
  @UseGuards(RestaurantGuard)
  @RestaurantRoles(RestaurantRole.MANAGER)
  updateSettings(
    @Param('restaurantId', ParseUUIDPipe) restaurantId: string,
    @Body() dto: UpdateSettingsDto,
  ) {
    return this.restaurants.updateSettings(restaurantId, dto);
  }

  @Get(':restaurantId/timezone-suggestion')
  @UseGuards(RestaurantGuard)
  @RestaurantRoles(RestaurantRole.MANAGER)
  timezoneSuggestion(
    @Query('lat', new ParseFloatPipe({ errorHttpStatusCode: 400 })) lat: number,
    @Query('lng', new ParseFloatPipe({ errorHttpStatusCode: 400 })) lng: number,
  ) {
    return this.restaurants.suggestTimezone(lat, lng);
  }

  @Patch(':restaurantId')
  @UseGuards(RestaurantGuard)
  @RestaurantRoles(RestaurantRole.MANAGER)
  update(
    @Param('restaurantId', ParseUUIDPipe) restaurantId: string,
    @Body() dto: UpdateRestaurantDto,
    @CurrentMembership() membership: MembershipInfo,
  ) {
    return this.restaurants.update(restaurantId, dto, membership.role);
  }
}
