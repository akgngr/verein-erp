-- CreateEnum
CREATE TYPE "MemberDuePurpose" AS ENUM ('ANNUAL', 'ADMISSION');

-- DropIndex
DROP INDEX "MemberDue_memberId_year_key";

-- AlterTable
ALTER TABLE "MemberDue" ADD COLUMN     "purpose" "MemberDuePurpose" NOT NULL DEFAULT 'ANNUAL';

-- AlterTable
ALTER TABLE "MemberPayment" ADD COLUMN     "duePurpose" "MemberDuePurpose" NOT NULL DEFAULT 'ANNUAL';

-- AlterTable
ALTER TABLE "MembershipTypeConfig" ADD COLUMN     "admissionFeeCents" INTEGER,
ADD COLUMN     "proRata" BOOLEAN NOT NULL DEFAULT false;

-- CreateIndex
CREATE UNIQUE INDEX "MemberDue_memberId_year_purpose_key" ON "MemberDue"("memberId", "year", "purpose");
