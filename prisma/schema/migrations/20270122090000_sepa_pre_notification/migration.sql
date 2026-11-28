-- AlterTable
ALTER TABLE "sepa_debit_items" ADD COLUMN     "debtorId" TEXT,
ADD COLUMN     "debtorKind" TEXT;

-- AlterTable
ALTER TABLE "sepa_debit_runs" ADD COLUMN     "preNotificationCampaignId" TEXT,
ADD COLUMN     "preNotifiedAt" TIMESTAMP(3),
ADD COLUMN     "preNotifiedCount" INTEGER,
ADD COLUMN     "preNotifiedMissing" INTEGER;
