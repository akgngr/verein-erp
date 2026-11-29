ALTER TABLE "events_items"
  ADD COLUMN "publicRegistrationEnabled" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "publicRegistrationQuestionTr" TEXT,
  ADD COLUMN "publicRegistrationQuestionDe" TEXT;

CREATE TYPE "EventPublicRegistrationStatus" AS ENUM ('PENDING', 'WAITLISTED', 'CONFIRMED');

CREATE TABLE "events_public_registrations" (
  "id" TEXT NOT NULL,
  "eventId" TEXT NOT NULL,
  "attendeeId" TEXT,
  "firstName" TEXT NOT NULL,
  "lastName" TEXT NOT NULL,
  "email" TEXT NOT NULL,
  "answer" TEXT,
  "locale" TEXT NOT NULL,
  "status" "EventPublicRegistrationStatus" NOT NULL DEFAULT 'PENDING',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "confirmedAt" TIMESTAMP(3),
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "mailPending" BOOLEAN NOT NULL DEFAULT true,
  "mailLeaseUntil" TIMESTAMP(3),
  CONSTRAINT "events_public_registrations_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "events_public_registrations_eventId_fkey" FOREIGN KEY ("eventId") REFERENCES "events_items"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "events_public_registrations_attendeeId_fkey" FOREIGN KEY ("attendeeId") REFERENCES "events_attendees"("id") ON DELETE SET NULL ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "events_public_registrations_attendeeId_key" ON "events_public_registrations"("attendeeId");
CREATE UNIQUE INDEX "events_public_registrations_eventId_email_key" ON "events_public_registrations"("eventId", "email");
CREATE INDEX "events_public_registrations_eventId_status_confirmedAt_id_idx" ON "events_public_registrations"("eventId", "status", "confirmedAt", "id");
CREATE INDEX "events_public_registrations_expiresAt_idx" ON "events_public_registrations"("expiresAt");
CREATE INDEX "events_public_registrations_mailPending_mailLeaseUntil_idx" ON "events_public_registrations"("mailPending", "mailLeaseUntil");
