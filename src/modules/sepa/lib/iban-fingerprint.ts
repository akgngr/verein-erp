import "server-only";

import { keyedFingerprint } from "@/shared/security/secret-box";

/**
 * IBAN değişikliği tespiti için anahtarlı parmak izi (#668). Düz IBAN veya tuzsuz hash saklanmaz.
 * Sunucu anahtarı yoksa null döner; karşılaştırma maskeli IBAN'a düşer.
 */
export function ibanFingerprint(rawIban: string): string | null {
  return keyedFingerprint("sepa-iban", rawIban.replace(/\s/g, "").toUpperCase());
}
