import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { errors } from '../common/errors';
import { CreateOrderDto } from './dto/orders.dto';

/**
 * What a new order costs before it is written: the items priced from the
 * published menu, and the delivery fee resolved from the restaurant's zones.
 * Both are read-only and both are refused loudly when the menu or the zone says
 * no, so a caller either gets a priced order or an error - never a half price.
 * The totals themselves are summed by order-pricing.ts.
 */
@Injectable()
export class MenuPricingService {
  constructor(private readonly prisma: PrismaService) {}

  /** Prices items from the database only: published menu, available products, variants, modifiers. */
  async priceItems(restaurantId: string, items: CreateOrderDto['items']) {
    const itemCreates: Prisma.OrderItemCreateWithoutOrderInput[] = [];
    let total = new Prisma.Decimal(0);
    // Load every referenced product that is actually on the published menu,
    // with its variants and attached modifier groups, in one query.
    const productIds = [...new Set(items.map((i) => i.productId))];
    const products = await this.prisma.client.product.findMany({
      where: {
        id: { in: productIds },
        restaurantId: restaurantId,
        isAvailable: true,
        category: { isActive: true, menu: { status: 'PUBLISHED' } },
      },
      include: {
        variants: { where: { isAvailable: true } },
        modifierGroups: { include: { group: { include: { options: { where: { isAvailable: true } } } } } },
      },
  });
    const byId = new Map(products.map((p) => [p.id, p]));


    for (const item of items) {
      const product = byId.get(item.productId);
      if (!product) {
        throw errors.badRequest('ORDER_ITEM_UNAVAILABLE', 'An item is not available on this menu');
      }

      let unit = product.basePrice;
      let variantName: string | null = null;
      if (product.variants.length > 0) {
        // A product with variants must be ordered through one of them.
        const variant = product.variants.find((v) => v.id === item.variantId);
        if (!variant) {
          throw errors.badRequest('ORDER_VARIANT_REQUIRED', 'Choose a size/variant for each item that has them');
        }
        unit = variant.price;
        variantName = variant.name;
      } else if (item.variantId) {
        throw errors.badRequest('ORDER_VARIANT_INVALID', 'This item has no variants');
      }

      const modifiers: { group: string; option: string; priceAdjustment: string }[] = [];
      const requested = item.modifierOptionIds ?? [];
      const optionIds = new Set(requested);
      for (const link of product.modifierGroups) {
        const group = link.group;
        const chosen = group.options.filter((o) => optionIds.has(o.id));
        if (chosen.length < group.minSelections || chosen.length > group.maxSelections) {
          throw errors.badRequest(
            'ORDER_MODIFIER_SELECTION_INVALID',
            `Modifier group "${group.name}" needs between ${group.minSelections} and ${group.maxSelections} choices`,
          );
        }
        for (const o of chosen) {
          unit = unit.add(o.priceAdjustment);
          modifiers.push({ group: group.name, option: o.name, priceAdjustment: o.priceAdjustment.toString() });
        }
      }
      // Reject option ids that belong to no group attached to this product.
      const knownOptionIds = new Set(product.modifierGroups.flatMap((l) => l.group.options.map((o) => o.id)));
      if (requested.some((id) => !knownOptionIds.has(id))) {
        throw errors.badRequest('ORDER_MODIFIER_INVALID', 'An option does not belong to this item');
      }

      const lineTotal = unit.mul(item.quantity);
      total = total.add(lineTotal);
      itemCreates.push({
        productId: product.id,
        productName: product.name,
        variantName,
        unitPrice: unit,
        quantity: item.quantity,
        modifiers,
        lineTotal,
      });
  }


    return { itemCreates, total };
  }

  /** Delivery fee and zone snapshot, same rules for customer and counter orders. */
  async resolveDelivery(restaurantId: string, type: string, deliveryZoneId: string | undefined, total: Prisma.Decimal) {
    // Delivery zones: when the restaurant defines active zones, a DELIVERY
    // order must name one. The fee is added to the total and the zone's
    // minimum order applies to the items subtotal. The zone name and fee are
    // snapshotted on the order so later zone edits never rewrite history.
    let deliveryFee = new Prisma.Decimal(0);
    let deliveryZoneName: string | null = null;
    if (type === 'DELIVERY') {
      const zones = await this.prisma.client.deliveryZone.findMany({
        where: { restaurantId: restaurantId, isActive: true },
      });
      if (zones.length > 0) {
        if (!deliveryZoneId) throw errors.deliveryZoneRequired();
        const zone = zones.find((z) => z.id === deliveryZoneId);
        if (!zone) throw errors.deliveryZoneInvalid();
        if (total.lessThan(zone.minOrder)) throw errors.minOrderNotMet(zone.minOrder.toString());
        deliveryFee = zone.fee;
        deliveryZoneName = zone.name;
      }
  }

    return { deliveryFee, deliveryZoneName };
  }
}
