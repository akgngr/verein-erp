import { createHmac, timingSafeEqual } from "node:crypto";

export type EventRegistrationTokenPurpose = "confirm" | "manage" | "check-in";

function signature(secret: string, value: string): Buffer {
  return createHmac("sha256", secret).update(`events:public-registration:${value}`).digest();
}

export function createEventRegistrationToken(
  secret: string,
  purpose: EventRegistrationTokenPurpose,
  id: string,
  expiresAt: Date,
): string {
  const payload = `${purpose}.${id}.${Math.floor(expiresAt.getTime() / 1000)}`;
  return `${payload}.${signature(secret, payload).toString("base64url")}`;
}

export function readEventRegistrationToken(
  secret: string,
  token: string,
  purpose: EventRegistrationTokenPurpose,
  now = new Date(),
): string | null {
  const match = /^(confirm|manage|check-in)\.([0-9a-f-]{36})\.(\d{1,12})\.([A-Za-z0-9_-]{43})$/.exec(token);
  if (!match || match[1] !== purpose || Number(match[3]) * 1000 <= now.getTime()) return null;
  const actual = Buffer.from(match[4], "base64url");
  const expected = signature(secret, `${match[1]}.${match[2]}.${match[3]}`);
  return actual.length === expected.length && timingSafeEqual(actual, expected) ? match[2] : null;
}
