-- CreateEnum
CREATE TYPE "DuesBillingCycle" AS ENUM ('YEARLY', 'HALF_YEARLY', 'QUARTERLY', 'MONTHLY');

-- DropIndex
DROP INDEX "MemberDue_memberId_year_purpose_key";

-- AlterTable
ALTER TABLE "MembershipTypeConfig" ADD COLUMN     "billingCycle" "DuesBillingCycle" NOT NULL DEFAULT 'YEARLY';

-- AlterTable
ALTER TABLE "Member" ADD COLUMN     "billingCycle" "DuesBillingCycle";

-- AlterTable
ALTER TABLE "MemberDue" ADD COLUMN     "periodKey" VARCHAR(4) NOT NULL DEFAULT 'YEAR';

-- AlterTable
ALTER TABLE "MemberPayment" ADD COLUMN     "duePeriodKey" VARCHAR(4) NOT NULL DEFAULT 'YEAR';

-- CreateIndex
CREATE UNIQUE INDEX "MemberDue_memberId_year_purpose_periodKey_key" ON "MemberDue"("memberId", "year", "purpose", "periodKey");

