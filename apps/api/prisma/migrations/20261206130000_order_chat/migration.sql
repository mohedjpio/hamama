-- Per-order chat between the customer, the courier and the staff. Text only,
-- never edited or deleted by its sender; staff can hide a message.
CREATE TYPE "ChatSide" AS ENUM ('CUSTOMER', 'COURIER', 'STAFF');

ALTER TABLE "Order"
  ADD COLUMN "chatToken" VARCHAR(64),
  ADD COLUMN "chatCustomerMuted" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "chatCourierMuted" BOOLEAN NOT NULL DEFAULT false;
CREATE UNIQUE INDEX "Order_chatToken_key" ON "Order"("chatToken");

CREATE TABLE "OrderChatMessage" (
  "id" UUID NOT NULL,
  "orderId" UUID NOT NULL,
  "side" "ChatSide" NOT NULL,
  "authorUserId" UUID,
  "body" VARCHAR(500) NOT NULL,
  "at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "hiddenAt" TIMESTAMPTZ,
  "hiddenByUserId" UUID,
  CONSTRAINT "OrderChatMessage_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "OrderChatMessage_orderId_at_idx" ON "OrderChatMessage"("orderId", "at");
ALTER TABLE "OrderChatMessage" ADD CONSTRAINT "OrderChatMessage_orderId_fkey"
  FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "OrderChatMessage" ADD CONSTRAINT "OrderChatMessage_authorUserId_fkey"
  FOREIGN KEY ("authorUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
