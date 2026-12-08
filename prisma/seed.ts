/**
 * İlk yöneticiyi oluşturur (idempotent). `pnpm db:seed` ile tsx üzerinden çalışır.
 *
 * KARAR: Seed; env.ts veya "server-only" içeren dosyaları import ETMEZ — ortam
 * değişkenlerini kendi zod şemasıyla doğrular, kendi PrismaClient'ını oluşturur
 * ve yalnızca src/shared/security/password.ts dosyasını göreli yolla kullanır.
 *
 * KARAR: tsx, .env dosyasını otomatik yüklemez; Node'un process.loadEnvFile()
 * API'si (ek bağımlılık gerektirmeden) kullanılır.
 */
try {
  process.loadEnvFile();
} catch {
  // .env dosyası yoksa ortam değişkenleri dışarıdan verilmiş olmalıdır.
}

import { z } from "zod";

import { hashPassword } from "../src/shared/security/password";
import { createPrismaClient } from "../src/shared/db-client";
import { createDefaultDocumentCategories } from "../src/modules/documents/services/seed-default-categories";
import { createDefaultMembershipTypes } from "../src/modules/members/services/seed-default-membership-types";
import { FIRST_RUN_COMPLETED_KEY, lockFirstRun } from "../src/shared/first-run-initialization";
import { maskEmail } from "../src/shared/automation/trace";

const seedEnvSchema = z.object({
  DATABASE_URL: z.string().min(1, "DATABASE_URL gerekli (.env dosyasını hazırlayın)."),
  ADMIN_EMAIL: z.email("ADMIN_EMAIL geçerli bir e-posta olmalıdır."),
  ADMIN_PASSWORD: z.string().min(10, "ADMIN_PASSWORD en az 10 karakter olmalıdır."),
  ADMIN_NAME: z.string().min(1, "ADMIN_NAME gerekli."),
});

function loadSeedEnv() {
  const parsed = seedEnvSchema.safeParse(process.env);
  if (!parsed.success) {
    console.error(
      "Seed ortam değişkenleri geçersiz:\n" +
        parsed.error.issues
          .map((issue) => `  - ${issue.path.join(".")}: ${issue.message}`)
          .join("\n"),
    );
    process.exit(1);
  }
  return parsed.data;
}

const seedEnv = loadSeedEnv();

const prisma = createPrismaClient();

async function main() {
  const { ADMIN_EMAIL, ADMIN_PASSWORD, ADMIN_NAME } = seedEnv;
  const email = ADMIN_EMAIL.toLowerCase();
  const created = await prisma.$transaction(async (tx) => {
    await lockFirstRun(tx);
    const completed = await tx.systemSetting.findUnique({ where: { key: FIRST_RUN_COMPLETED_KEY } });
    const existing = await tx.user.findUnique({ where: { email } });
    if (!completed && !existing) {
      await tx.user.create({
        data: {
          name: ADMIN_NAME,
          email,
          passwordHash: await hashPassword(ADMIN_PASSWORD),
          role: "ADMIN",
          mustChangePassword: true,
        },
      });
    }
    await createDefaultDocumentCategories(tx);
    await createDefaultMembershipTypes(tx);
    return !completed && !existing;
  });

  console.log(created ? `İlk yönetici oluşturuldu: ${maskEmail(email)}` : "Yönetici oluşturma adımı atlandı.");
  console.log("Evrak kategorileri ve üyelik türleri hazır.");
}

main()
  .catch((error) => {
    console.error("Seed başarısız:", error);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
