import { Module } from '@nestjs/common';
import { TablesController } from './tables.controller';
import { TablesService } from './tables.service';
import { RestaurantGuard } from '../common/guards/restaurant.guard';

@Module({
  controllers: [TablesController],
  providers: [TablesService, RestaurantGuard],
})
export class TablesModule {}
