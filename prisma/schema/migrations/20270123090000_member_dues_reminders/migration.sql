-- CreateTable
CREATE TABLE "MemberDueReminder" (
    "id" TEXT NOT NULL,
    "dueId" TEXT NOT NULL,
    "memberId" TEXT NOT NULL,
    "year" INTEGER NOT NULL,
    "level" INTEGER NOT NULL,
    "sentAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "campaignId" TEXT,
    "createdById" TEXT NOT NULL,
    "createdByLabel" TEXT NOT NULL,

    CONSTRAINT "MemberDueReminder_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "MemberDueReminder_memberId_year_idx" ON "MemberDueReminder"("memberId", "year");

-- CreateIndex
CREATE UNIQUE INDEX "MemberDueReminder_dueId_level_key" ON "MemberDueReminder"("dueId", "level");

-- AddForeignKey
ALTER TABLE "MemberDueReminder" ADD CONSTRAINT "MemberDueReminder_dueId_fkey" FOREIGN KEY ("dueId") REFERENCES "MemberDue"("id") ON DELETE CASCADE ON UPDATE CASCADE;
