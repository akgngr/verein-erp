-- DropIndex
DROP INDEX "events_public_registrations_eventId_email_key";

-- CreateIndex
CREATE INDEX "events_public_registrations_eventId_email_idx" ON "events_public_registrations"("eventId", "email");
