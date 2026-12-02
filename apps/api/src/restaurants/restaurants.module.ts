import { Module } from '@nestjs/common';
import { RestaurantsController } from './restaurants.controller';
import { DeliveryZonesController } from './delivery-zones.controller';
import { RestaurantsService } from './restaurants.service';
import { MembershipsController } from '../memberships/memberships.controller';
import { MembershipsService } from '../memberships/memberships.service';
import { RestaurantGuard } from '../common/guards/restaurant.guard';
import { PlatformAdminGuard } from '../common/guards/platform-admin.guard';
import { MediaModule } from '../media/media.module';
import { AuthModule } from '../auth/auth.module';
import { InvitesController } from '../memberships/invites.controller';
import { InvitesService } from '../memberships/invites.service';

@Module({
  imports: [MediaModule, AuthModule],
  controllers: [RestaurantsController, MembershipsController, InvitesController, DeliveryZonesController],
  providers: [RestaurantsService, MembershipsService, InvitesService, RestaurantGuard, PlatformAdminGuard],
})
export class RestaurantsModule {}
