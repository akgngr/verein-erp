-- AlterEnum
ALTER TYPE "EventPublicRegistrationStatus" ADD VALUE 'AWAITING_PAYMENT';

-- AlterTable
ALTER TABLE "events_public_registrations" ADD COLUMN     "billingAddress" TEXT,
ADD COLUMN     "invoiceId" TEXT,
ADD COLUMN     "ticketTypeId" TEXT;

-- CreateTable
CREATE TABLE "events_ticket_types" (
    "id" TEXT NOT NULL,
    "eventId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "netPriceCents" INTEGER NOT NULL,
    "taxRate" INTEGER NOT NULL DEFAULT 0,
    "capacity" INTEGER,
    "incomeCategoryId" TEXT NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "events_ticket_types_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "events_ticket_types_eventId_enabled_idx" ON "events_ticket_types"("eventId", "enabled");

-- CreateIndex
CREATE UNIQUE INDEX "events_public_registrations_invoiceId_key" ON "events_public_registrations"("invoiceId");

-- AddForeignKey
ALTER TABLE "events_ticket_types" ADD CONSTRAINT "events_ticket_types_eventId_fkey" FOREIGN KEY ("eventId") REFERENCES "events_items"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "events_public_registrations" ADD CONSTRAINT "events_public_registrations_ticketTypeId_fkey" FOREIGN KEY ("ticketTypeId") REFERENCES "events_ticket_types"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

