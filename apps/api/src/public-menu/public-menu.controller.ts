import { Controller, Get, Param } from '@nestjs/common';
import { PublicMenuService } from './public-menu.service';
import { Public } from '../common/decorators';

@Public()
@Controller('public/menus')
export class PublicMenuController {
  constructor(private readonly publicMenu: PublicMenuService) {}

  @Get(':slug')
  getBySlug(@Param('slug') slug: string) {
    return this.publicMenu.getBySlug(slug.toLowerCase());
  }
}
