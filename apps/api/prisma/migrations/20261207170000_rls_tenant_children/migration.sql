-- Close the RLS gaps that test/e2e/rls-coverage.e2e-spec.ts flags.
--
-- 1. "Shift" carries its own restaurantId (added with the cashier shifts
--    feature) and was never added to the RLS table list.
ALTER TABLE "Shift" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "Shift" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "Shift"
  USING ("restaurantId" = app_tenant_id())
  WITH CHECK ("restaurantId" = app_tenant_id());

-- 2. Order children with no restaurantId of their own: they reach tenant data
--    through the order, so they are isolated the same way "OrderItem" is.
ALTER TABLE "OrderEditLog" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "OrderEditLog" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "OrderEditLog"
  USING (EXISTS (SELECT 1 FROM "Order" o WHERE o.id = "OrderEditLog"."orderId" AND o."restaurantId" = app_tenant_id()))
  WITH CHECK (EXISTS (SELECT 1 FROM "Order" o WHERE o.id = "OrderEditLog"."orderId" AND o."restaurantId" = app_tenant_id()));

ALTER TABLE "OrderStatusLog" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "OrderStatusLog" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "OrderStatusLog"
  USING (EXISTS (SELECT 1 FROM "Order" o WHERE o.id = "OrderStatusLog"."orderId" AND o."restaurantId" = app_tenant_id()))
  WITH CHECK (EXISTS (SELECT 1 FROM "Order" o WHERE o.id = "OrderStatusLog"."orderId" AND o."restaurantId" = app_tenant_id()));

ALTER TABLE "OrderChatMessage" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "OrderChatMessage" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "OrderChatMessage"
  USING (EXISTS (SELECT 1 FROM "Order" o WHERE o.id = "OrderChatMessage"."orderId" AND o."restaurantId" = app_tenant_id()))
  WITH CHECK (EXISTS (SELECT 1 FROM "Order" o WHERE o.id = "OrderChatMessage"."orderId" AND o."restaurantId" = app_tenant_id()));
