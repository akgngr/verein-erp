import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import test from "node:test";

import { getDb } from "@/shared/db";
import { createEventRegistrationToken, readEventRegistrationToken } from "@/modules/events/services/public-registration-token";
import {
  checkInPublicRegistration, confirmPublicRegistration, erasePublicRegistration, loadPublicRegistrationEvent, reconcilePublicRegistrationDates, requestPublicRegistration,
} from "@/modules/events/services/public-registration";

test("event capability tokens are signed, purpose-bound and expire", () => {
  const id = randomUUID();
  const now = new Date("2027-01-01T10:00:00Z");
  const expiry = new Date(now.getTime() + 900_000);
  const token = createEventRegistrationToken("test-secret", "check-in", id, expiry);
  assert.equal(readEventRegistrationToken("test-secret", token, "check-in", now), id);
  assert.equal(readEventRegistrationToken("test-secret", token, "manage", now), null);
  assert.equal(readEventRegistrationToken("other-secret", token, "check-in", now), null);
  assert.equal(readEventRegistrationToken("test-secret", token, "check-in", expiry), null);
  assert.match(readFileSync("src/proxy.ts", "utf8"), /\|veranstaltung\//);
  const actions = readFileSync("src/modules/events/actions/public-registration-actions.ts", "utf8");
  assert.match(actions, /limitPublicAction\("register"\)/);
  assert.match(actions, /limitPublicAction\("manage"\)/);
  assert.match(actions, /data.get\("website"\)/);
  assert.match(actions, /readEventRegistrationToken\(getEnv\(\).AUTH_SECRET, token, purpose.data === "refresh-payment" \? "manage" : purpose.data\)/);
});

test("concurrent confirmation and cancellation preserve capacity, queue order and idempotent check-in", {
  skip: !process.env.DATABASE_URL || !process.env.AUTH_SECRET,
}, async () => {
  const db = getDb();
  const startDate = new Date("2096-05-01T13:00:00Z");
  const now = new Date("2096-05-01T12:00:00Z");
  const event = await db.event.create({
    data: { title: "Test", startDate, status: "PUBLISHED", capacity: 1, publicRegistrationEnabled: true, onlineUrl: "https://private.example.test/" },
  });
  try {
    const ids = await Promise.all(["a", "b", "c"].map((name) => requestPublicRegistration({
      eventId: event.id, firstName: name, lastName: "Test", email: `${name}@example.test`, locale: "de",
    }, now)));
    assert.ok(ids.every((id) => id !== null));
    const visible = await loadPublicRegistrationEvent(event.id, now);
    assert.equal(visible?.title, "Test");
    assert.equal("onlineUrl" in (visible ?? {}), false);
    assert.equal("attendees" in (visible ?? {}), false);
    const statuses = await Promise.all(ids.map((id) => confirmPublicRegistration(id!, now)));
    assert.equal(statuses.filter((status) => status === "CONFIRMED").length, 1);
    assert.equal(statuses.filter((status) => status === "WAITLISTED").length, 2);
    const queue = await db.eventPublicRegistration.findMany({ where: { eventId: event.id, status: "WAITLISTED" }, orderBy: [{ confirmedAt: "asc" }, { id: "asc" }] });
    const confirmed = ids[statuses.indexOf("CONFIRMED")]!;
    assert.deepEqual(await Promise.all([erasePublicRegistration(confirmed, now), erasePublicRegistration(confirmed, now)]).then((values) => values.sort()), [false, true]);
    const promoted = await db.eventPublicRegistration.findUniqueOrThrow({ where: { id: queue[0].id } });
    assert.equal(promoted.status, "CONFIRMED");
    assert.equal(promoted.mailPending, true);
    assert.equal(await db.eventAttendee.count({ where: { eventId: event.id } }), 1);
    assert.equal(await checkInPublicRegistration(event.id, promoted.id, now), "checkedIn");
    assert.equal(await checkInPublicRegistration(event.id, promoted.id, now), "already");
    const postponed = await db.event.update({ where: { id: event.id }, data: { startDate: new Date("2096-12-01T13:00:00Z") } });
    await db.$transaction((tx) => reconcilePublicRegistrationDates(tx, postponed));
    const oldExpiry = new Date("2096-08-01T13:00:00Z");
    assert.equal(await erasePublicRegistration(promoted.id, oldExpiry, true), false);
    const renewed = await db.eventPublicRegistration.findUniqueOrThrow({ where: { id: promoted.id } });
    assert.ok(renewed.expiresAt > postponed.startDate);
    assert.equal(renewed.mailPending, true);
  } finally {
    await db.event.delete({ where: { id: event.id } });
    await db.$disconnect();
  }
});
