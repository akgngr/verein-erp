-- CreateEnum
CREATE TYPE "MemberDueChargeKind" AS ENUM ('REMINDER_FEE', 'RETURN_FEE');

-- CreateTable
CREATE TABLE "MemberDueCharge" (
    "id" TEXT NOT NULL,
    "dueId" TEXT NOT NULL,
    "kind" "MemberDueChargeKind" NOT NULL,
    "sourceKey" TEXT NOT NULL,
    "amountCents" INTEGER NOT NULL,
    "reason" TEXT NOT NULL,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "voidedAt" TIMESTAMP(3),
    "voidedById" TEXT,
    "voidReason" TEXT,

    CONSTRAINT "MemberDueCharge_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MemberDueChargePayment" (
    "id" TEXT NOT NULL,
    "chargeId" TEXT NOT NULL,
    "sourceKey" TEXT NOT NULL,
    "amountCents" INTEGER NOT NULL,
    "method" "PaymentMethod" NOT NULL,
    "paidAt" DATE NOT NULL,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "voidedAt" TIMESTAMP(3),
    "voidedById" TEXT,
    "voidReason" TEXT,

    CONSTRAINT "MemberDueChargePayment_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "MemberDueCharge_dueId_kind_sourceKey_key" ON "MemberDueCharge"("dueId", "kind", "sourceKey");

-- CreateIndex
CREATE INDEX "MemberDueChargePayment_paidAt_idx" ON "MemberDueChargePayment"("paidAt");

-- CreateIndex
CREATE UNIQUE INDEX "MemberDueChargePayment_chargeId_sourceKey_key" ON "MemberDueChargePayment"("chargeId", "sourceKey");

-- AddForeignKey
ALTER TABLE "MemberDueCharge" ADD CONSTRAINT "MemberDueCharge_dueId_fkey" FOREIGN KEY ("dueId") REFERENCES "MemberDue"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MemberDueChargePayment" ADD CONSTRAINT "MemberDueChargePayment_chargeId_fkey" FOREIGN KEY ("chargeId") REFERENCES "MemberDueCharge"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

