-- AlterEnum
ALTER TYPE "EventPublicRegistrationStatus" ADD VALUE 'CANCELLED';

-- AlterTable
ALTER TABLE "events_items" ADD COLUMN     "ticketRefundHoursBeforeStart" INTEGER;

-- AlterTable
ALTER TABLE "events_public_registrations" ADD COLUMN     "refundHoursBeforeStart" INTEGER;

