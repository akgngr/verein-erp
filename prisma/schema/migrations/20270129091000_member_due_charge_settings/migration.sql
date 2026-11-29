-- AlterTable
ALTER TABLE "MembershipTypeConfig" ADD COLUMN     "passOnReturnFees" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "reminderFeeCents" INTEGER[] DEFAULT ARRAY[0, 0, 0]::INTEGER[];

