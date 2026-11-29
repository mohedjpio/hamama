import { Module } from '@nestjs/common';
import { MenusController } from './menus.controller';
import { MenusService } from './menus.service';
import { CategoriesService } from './categories.service';
import { ProductsService } from './products.service';
import { ModifiersService } from './modifiers.service';
import { ThemesService } from '../themes/themes.service';
import { RestaurantGuard } from '../common/guards/restaurant.guard';
import { MediaModule } from '../media/media.module';

@Module({
  imports: [MediaModule],
  controllers: [MenusController],
  providers: [
    MenusService,
    CategoriesService,
    ProductsService,
    ModifiersService,
    ThemesService,
    RestaurantGuard,
  ],
})
export class MenusModule {}
