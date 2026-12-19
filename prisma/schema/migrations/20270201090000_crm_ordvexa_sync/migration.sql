-- AlterTable
ALTER TABLE "AccountingContact" ADD COLUMN     "externalRef" TEXT;

-- CreateTable
CREATE TABLE "crm_inbound_events" (
    "id" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "eventId" TEXT NOT NULL,
    "eventType" TEXT NOT NULL,
    "partyId" TEXT,
    "receivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "crm_inbound_events_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "crm_inbound_events_receivedAt_idx" ON "crm_inbound_events"("receivedAt");

-- CreateIndex
CREATE UNIQUE INDEX "crm_inbound_events_source_eventId_key" ON "crm_inbound_events"("source", "eventId");

-- CreateIndex
CREATE UNIQUE INDEX "AccountingContact_externalRef_key" ON "AccountingContact"("externalRef");

