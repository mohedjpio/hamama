import {
  Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe,
  Patch, Post, UseGuards,
} from '@nestjs/common';
import { RestaurantRole } from '@prisma/client';
import { MenusService } from './menus.service';
import { CategoriesService } from './categories.service';
import { ProductsService } from './products.service';
import { ModifiersService } from './modifiers.service';
import { ThemesService, CreateThemeDto, UpdateThemeDto } from '../themes/themes.service';
import { RestaurantGuard } from '../common/guards/restaurant.guard';
import { CurrentMembership, MembershipInfo, RestaurantRoles } from '../common/decorators';
import {
  AddProductImageDto, AttachModifierGroupDto, CreateCategoryDto,
  CreateMenuDto, CreateModifierGroupDto, CreateModifierOptionDto,
  CreateProductDto, CreateVariantDto, ReorderDto, SetDesignSettingDto,
  UpdateCategoryDto, UpdateMenuDto, UpdateModifierGroupDto,
  UpdateModifierOptionDto, UpdateProductDto, UpdateVariantDto,
} from './dto/menus.dto';

@Controller('restaurants/:restaurantId')
@UseGuards(RestaurantGuard)
export class MenusController {
  constructor(
    private readonly menus: MenusService,
    private readonly categories: CategoriesService,
    private readonly products: ProductsService,
    private readonly modifiers: ModifiersService,
    private readonly themes: ThemesService,
  ) {}

  // ---------- Menus ----------
  @Get('menus')
  @RestaurantRoles(RestaurantRole.CASHIER)
  listMenus(@CurrentMembership() m: MembershipInfo) {
    return this.menus.list(m.restaurantId);
  }

  @Post('menus')
  @RestaurantRoles(RestaurantRole.MANAGER)
  createMenu(@CurrentMembership() m: MembershipInfo, @Body() dto: CreateMenuDto) {
    return this.menus.create(m.restaurantId, dto);
  }

  @Get('menus/:menuId')
  @RestaurantRoles(RestaurantRole.CASHIER)
  getMenu(@CurrentMembership() m: MembershipInfo, @Param('menuId', ParseUUIDPipe) menuId: string) {
    return this.menus.get(m.restaurantId, menuId);
  }

  @Patch('menus/:menuId')
  @RestaurantRoles(RestaurantRole.MANAGER)
  updateMenu(
    @CurrentMembership() m: MembershipInfo,
    @Param('menuId', ParseUUIDPipe) menuId: string,
    @Body() dto: UpdateMenuDto,
  ) {
    return this.menus.update(m.restaurantId, menuId, dto);
  }

  @Delete('menus/:menuId')
  @HttpCode(204)
  @RestaurantRoles(RestaurantRole.MANAGER)
  async deleteMenu(@CurrentMembership() m: MembershipInfo, @Param('menuId', ParseUUIDPipe) menuId: string) {
    await this.menus.remove(m.restaurantId, menuId);
  }

  @Post('menus/:menuId/publish')
  @RestaurantRoles(RestaurantRole.MANAGER)
  publishMenu(@CurrentMembership() m: MembershipInfo, @Param('menuId', ParseUUIDPipe) menuId: string) {
    return this.menus.publish(m.restaurantId, menuId);
  }

  @Post('menus/:menuId/unpublish')
  @RestaurantRoles(RestaurantRole.MANAGER)
  unpublishMenu(@CurrentMembership() m: MembershipInfo, @Param('menuId', ParseUUIDPipe) menuId: string) {
    return this.menus.unpublish(m.restaurantId, menuId);
  }

  @Post('menus/:menuId/design-settings')
  @RestaurantRoles(RestaurantRole.MANAGER)
  setDesign(
    @CurrentMembership() m: MembershipInfo,
    @Param('menuId', ParseUUIDPipe) menuId: string,
    @Body() dto: SetDesignSettingDto,
  ) {
    return this.menus.setDesignSetting(m.restaurantId, menuId, dto);
  }

  @Delete('menus/:menuId/design-settings/:key')
  @HttpCode(204)
  @RestaurantRoles(RestaurantRole.MANAGER)
  async deleteDesign(
    @CurrentMembership() m: MembershipInfo,
    @Param('menuId', ParseUUIDPipe) menuId: string,
    @Param('key') key: string,
  ) {
    await this.menus.deleteDesignSetting(m.restaurantId, menuId, key);
  }

  // ---------- Categories ----------
  @Get('menus/:menuId/categories')
  @RestaurantRoles(RestaurantRole.CASHIER)
  listCategories(@CurrentMembership() m: MembershipInfo, @Param('menuId', ParseUUIDPipe) menuId: string) {
    return this.categories.list(m.restaurantId, menuId);
  }

  @Post('menus/:menuId/categories')
  @RestaurantRoles(RestaurantRole.MANAGER)
  createCategory(
    @CurrentMembership() m: MembershipInfo,
    @Param('menuId', ParseUUIDPipe) menuId: string,
    @Body() dto: CreateCategoryDto,
  ) {
    return this.categories.create(m.restaurantId, menuId, dto);
  }

  @Post('menus/:menuId/categories/reorder')
  @RestaurantRoles(RestaurantRole.MANAGER)
  reorderCategories(
    @CurrentMembership() m: MembershipInfo,
    @Param('menuId', ParseUUIDPipe) menuId: string,
    @Body() dto: ReorderDto,
  ) {
    return this.categories.reorder(m.restaurantId, menuId, dto);
  }

  @Patch('categories/:categoryId')
  @RestaurantRoles(RestaurantRole.MANAGER)
  updateCategory(
    @CurrentMembership() m: MembershipInfo,
    @Param('categoryId', ParseUUIDPipe) categoryId: string,
    @Body() dto: UpdateCategoryDto,
  ) {
    return this.categories.update(m.restaurantId, categoryId, dto);
  }

  @Delete('categories/:categoryId')
  @HttpCode(204)
  @RestaurantRoles(RestaurantRole.MANAGER)
  async deleteCategory(@CurrentMembership() m: MembershipInfo, @Param('categoryId', ParseUUIDPipe) categoryId: string) {
    await this.categories.remove(m.restaurantId, categoryId);
  }

  // ---------- Products ----------
  @Get('categories/:categoryId/products')
  @RestaurantRoles(RestaurantRole.CASHIER)
  listProducts(@CurrentMembership() m: MembershipInfo, @Param('categoryId', ParseUUIDPipe) categoryId: string) {
    return this.products.list(m.restaurantId, categoryId);
  }

  @Post('categories/:categoryId/products')
  @RestaurantRoles(RestaurantRole.MANAGER)
  createProduct(
    @CurrentMembership() m: MembershipInfo,
    @Param('categoryId', ParseUUIDPipe) categoryId: string,
    @Body() dto: CreateProductDto,
  ) {
    return this.products.create(m.restaurantId, categoryId, dto);
  }

  @Post('categories/:categoryId/products/reorder')
  @RestaurantRoles(RestaurantRole.MANAGER)
  reorderProducts(
    @CurrentMembership() m: MembershipInfo,
    @Param('categoryId', ParseUUIDPipe) categoryId: string,
    @Body() dto: ReorderDto,
  ) {
    return this.products.reorder(m.restaurantId, categoryId, dto);
  }

  @Patch('products/:productId')
  @RestaurantRoles(RestaurantRole.MANAGER)
  updateProduct(
    @CurrentMembership() m: MembershipInfo,
    @Param('productId', ParseUUIDPipe) productId: string,
    @Body() dto: UpdateProductDto,
  ) {
    return this.products.update(m.restaurantId, productId, dto);
  }

  @Delete('products/:productId')
  @HttpCode(204)
  @RestaurantRoles(RestaurantRole.MANAGER)
  async deleteProduct(@CurrentMembership() m: MembershipInfo, @Param('productId', ParseUUIDPipe) productId: string) {
    await this.products.remove(m.restaurantId, productId);
  }

  // ---------- Product images ----------
  @Post('products/:productId/images')
  @RestaurantRoles(RestaurantRole.MANAGER)
  addImage(
    @CurrentMembership() m: MembershipInfo,
    @Param('productId', ParseUUIDPipe) productId: string,
    @Body() dto: AddProductImageDto,
  ) {
    return this.products.addImage(m.restaurantId, productId, dto);
  }

  @Delete('product-images/:imageId')
  @HttpCode(204)
  @RestaurantRoles(RestaurantRole.MANAGER)
  async removeImage(@CurrentMembership() m: MembershipInfo, @Param('imageId', ParseUUIDPipe) imageId: string) {
    await this.products.removeImage(m.restaurantId, imageId);
  }

  // ---------- Variants ----------
  @Post('products/:productId/variants')
  @RestaurantRoles(RestaurantRole.MANAGER)
  addVariant(
    @CurrentMembership() m: MembershipInfo,
    @Param('productId', ParseUUIDPipe) productId: string,
    @Body() dto: CreateVariantDto,
  ) {
    return this.products.addVariant(m.restaurantId, productId, dto);
  }

  @Patch('variants/:variantId')
  @RestaurantRoles(RestaurantRole.MANAGER)
  updateVariant(
    @CurrentMembership() m: MembershipInfo,
    @Param('variantId', ParseUUIDPipe) variantId: string,
    @Body() dto: UpdateVariantDto,
  ) {
    return this.products.updateVariant(m.restaurantId, variantId, dto);
  }

  @Delete('variants/:variantId')
  @HttpCode(204)
  @RestaurantRoles(RestaurantRole.MANAGER)
  async removeVariant(@CurrentMembership() m: MembershipInfo, @Param('variantId', ParseUUIDPipe) variantId: string) {
    await this.products.removeVariant(m.restaurantId, variantId);
  }

  // ---------- Modifier groups & options ----------
  @Get('modifier-groups')
  @RestaurantRoles(RestaurantRole.CASHIER)
  listGroups(@CurrentMembership() m: MembershipInfo) {
    return this.modifiers.listGroups(m.restaurantId);
  }

  @Post('modifier-groups')
  @RestaurantRoles(RestaurantRole.MANAGER)
  createGroup(@CurrentMembership() m: MembershipInfo, @Body() dto: CreateModifierGroupDto) {
    return this.modifiers.createGroup(m.restaurantId, dto);
  }

  @Patch('modifier-groups/:groupId')
  @RestaurantRoles(RestaurantRole.MANAGER)
  updateGroup(
    @CurrentMembership() m: MembershipInfo,
    @Param('groupId', ParseUUIDPipe) groupId: string,
    @Body() dto: UpdateModifierGroupDto,
  ) {
    return this.modifiers.updateGroup(m.restaurantId, groupId, dto);
  }

  @Delete('modifier-groups/:groupId')
  @HttpCode(204)
  @RestaurantRoles(RestaurantRole.MANAGER)
  async removeGroup(@CurrentMembership() m: MembershipInfo, @Param('groupId', ParseUUIDPipe) groupId: string) {
    await this.modifiers.removeGroup(m.restaurantId, groupId);
  }

  @Post('modifier-groups/:groupId/options')
  @RestaurantRoles(RestaurantRole.MANAGER)
  addOption(
    @CurrentMembership() m: MembershipInfo,
    @Param('groupId', ParseUUIDPipe) groupId: string,
    @Body() dto: CreateModifierOptionDto,
  ) {
    return this.modifiers.addOption(m.restaurantId, groupId, dto);
  }

  @Patch('modifier-options/:optionId')
  @RestaurantRoles(RestaurantRole.MANAGER)
  updateOption(
    @CurrentMembership() m: MembershipInfo,
    @Param('optionId', ParseUUIDPipe) optionId: string,
    @Body() dto: UpdateModifierOptionDto,
  ) {
    return this.modifiers.updateOption(m.restaurantId, optionId, dto);
  }

  @Delete('modifier-options/:optionId')
  @HttpCode(204)
  @RestaurantRoles(RestaurantRole.MANAGER)
  async removeOption(@CurrentMembership() m: MembershipInfo, @Param('optionId', ParseUUIDPipe) optionId: string) {
    await this.modifiers.removeOption(m.restaurantId, optionId);
  }

  @Post('products/:productId/modifier-groups')
  @RestaurantRoles(RestaurantRole.MANAGER)
  attachGroup(
    @CurrentMembership() m: MembershipInfo,
    @Param('productId', ParseUUIDPipe) productId: string,
    @Body() dto: AttachModifierGroupDto,
  ) {
    return this.products.attachModifierGroup(m.restaurantId, productId, dto);
  }

  @Delete('products/:productId/modifier-groups/:groupId')
  @HttpCode(204)
  @RestaurantRoles(RestaurantRole.MANAGER)
  async detachGroup(
    @CurrentMembership() m: MembershipInfo,
    @Param('productId', ParseUUIDPipe) productId: string,
    @Param('groupId', ParseUUIDPipe) groupId: string,
  ) {
    await this.products.detachModifierGroup(m.restaurantId, productId, groupId);
  }

  // ---------- Themes ----------
  @Get('theme-presets')
  @RestaurantRoles(RestaurantRole.CASHIER)
  themePresets() {
    return this.themes.presets();
  }

  @Get('themes')
  @RestaurantRoles(RestaurantRole.CASHIER)
  listThemes(@CurrentMembership() m: MembershipInfo) {
    return this.themes.list(m.restaurantId);
  }

  @Post('themes')
  @RestaurantRoles(RestaurantRole.MANAGER)
  createTheme(@CurrentMembership() m: MembershipInfo, @Body() dto: CreateThemeDto) {
    return this.themes.create(m.restaurantId, dto);
  }

  @Patch('themes/:themeId')
  @RestaurantRoles(RestaurantRole.MANAGER)
  updateTheme(
    @CurrentMembership() m: MembershipInfo,
    @Param('themeId', ParseUUIDPipe) themeId: string,
    @Body() dto: UpdateThemeDto,
  ) {
    return this.themes.update(m.restaurantId, themeId, dto);
  }

  @Delete('themes/:themeId')
  @HttpCode(204)
  @RestaurantRoles(RestaurantRole.MANAGER)
  async removeTheme(@CurrentMembership() m: MembershipInfo, @Param('themeId', ParseUUIDPipe) themeId: string) {
    await this.themes.remove(m.restaurantId, themeId);
  }
}
