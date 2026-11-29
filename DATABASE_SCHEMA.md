# DATABASE SCHEMA v1

Source of truth: apps/api/prisma/schema.prisma (30 models). This document
explains intent; the schema file and migrations are authoritative.

## Isolation model (D-003)
Shared database, shared schema. Every tenant-owned row carries
restaurant_id UUID NOT NULL -> restaurants.id. Child tables of child tables
(products under categories, images/variants under products, options under
modifier groups, product<->modifier-group links) carry BOTH their parent id
and restaurant_id, with:
- a UNIQUE(parent.id, parent.restaurant_id) on the parent, and
- a composite FOREIGN KEY (parentId, restaurant_id) on the child.
A product therefore cannot reference a category from another restaurant even
if application code has a bug.

## Entity groups
- Identity: users (email CITEXT unique), sessions, refresh_tokens
  (token_hash unique, session family, replaced_by), email_verifications,
  password_resets (token_hash, expiry, single use).
- Tenancy: restaurants (slug unique), restaurant_members
  (PK restaurant_id+user_id, role OWNER/MANAGER/STAFF),
  restaurant_settings (1:1), restaurant_domains (domain unique), branches.
- Menu: menus (status DRAFT/PUBLISHED/UNPUBLISHED), categories (sort_order),
  products (base_price NUMERIC(12,2), availability), product_images,
  product_variants, modifier_groups (min/max selections), modifier_options
  (price_adjustment), product_modifier_groups (M:N), menu_themes (JSON
  settings), menu_design_settings (key/value per menu).
- Billing: plans (limits as columns), subscriptions (status machine
  TRIAL/ACTIVE/PAST_DUE/SUSPENDED/CANCELLED/EXPIRED, period bounds),
  invoices (number unique), payment_transactions
  (provider+provider_ref unique for idempotency), payment_webhook_events
  (provider+event_key unique), coupons, coupon_redemptions, refunds.
- Platform admin: platform_admins (separate table, not a user flag),
  platform_roles, platform_permissions, admin_audit_logs.
- Analytics: menu_events (append-only), daily_analytics (PK
  restaurant_id+date).

## Indexing rules
Index every tenant FK; composite indexes match query shapes
((menu_id, sort_order), (category_id, sort_order),
(restaurant_id, occurred_at)). Money is NUMERIC(12,2); currency CHAR(3).

## ERD (core slice)

```mermaid
erDiagram
  users ||--o{ sessions : has
  sessions ||--o{ refresh_tokens : rotates
  users ||--o{ restaurant_members : joins
  restaurants ||--o{ restaurant_members : has
  restaurants ||--o{ menus : owns
  menus ||--o{ categories : groups
  categories ||--o{ products : lists
  products ||--o{ product_images : shows
  products ||--o{ product_variants : prices
  products ||--o{ product_modifier_groups : offers
  modifier_groups ||--o{ product_modifier_groups : attaches
  modifier_groups ||--o{ modifier_options : contains
  restaurants ||--o{ subscriptions : billed
  plans ||--o{ subscriptions : defines
  subscriptions ||--o{ invoices : bills
  invoices ||--o{ payment_transactions : settles
```
