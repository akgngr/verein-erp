import "server-only";

import { timingSafeEqual } from "node:crypto";
import type { Prisma } from "@prisma/client";
import { z } from "zod";

import { createFirstOrganizationProfile, hasOrganizationProfile } from "@/modules/organization/server";
import { createFirstAdmin, hasAnyUser } from "@/modules/users/server";
import { allModules } from "@/registry";
import { getDb } from "@/shared/db";
import { createDefaultDocumentCategories } from "@/modules/documents/server";
import { createDefaultMembershipTypes } from "@/modules/members/server";
import { FIRST_RUN_COMPLETED_KEY, lockFirstRun } from "@/shared/first-run-initialization";
import { withRequirements } from "@/shared/modules/dependencies";
import { isAccessApproved } from "@/shared/modules/module-access";
import { hashPassword, passwordSchema } from "@/shared/security/password";

import { getAccessRecords } from "./module-access-store";
import { MODULE_PRESETS, ORGANIZATION_TYPES, PRESET_MANAGED_MODULES, SETUP_KEYS, type OrganizationType } from "./setup";

const tokenPattern = /^[a-f0-9]{64}$/;
const optionalText = z.string().trim().max(200).optional().transform((value) => value || null);
const setupSchema = z.object({
  type: z.enum(ORGANIZATION_TYPES as [OrganizationType, ...OrganizationType[]]),
  adminName: z.string().trim().min(1).max(120),
  adminEmail: z.string().trim().toLowerCase().max(254).pipe(z.email()),
  password: passwordSchema.refine((value) => Buffer.byteLength(value, "utf8") <= 72),
  passwordConfirmation: z.string().max(72),
  locale: z.enum(["tr", "de"]),
  name: z.string().trim().min(1).max(200),
  street: optionalText,
  city: optionalText,
  postalCode: optionalText,
  country: z.string().trim().min(1).max(100),
  email: z.union([z.literal(""), z.email().max(254)]).transform((value) => value || null),
  phone: optionalText,
  registerCourt: optionalText,
  registerNumber: optionalText,
  taxNumber: optionalText,
  taxOffice: optionalText,
}).refine((value) => value.password === value.passwordConfirmation, { path: ["passwordConfirmation"] });

function configuredToken() {
  const value = process.env.FIRST_RUN_SETUP_TOKEN;
  return value && tokenPattern.test(value) ? value : null;
}

async function databaseIsUninitialized(db: Prisma.TransactionClient) {
  const [user, profile, setting] = await Promise.all([
    hasAnyUser(db),
    hasOrganizationProfile(db),
    db.systemSetting.findFirst({
      where: { key: { in: [FIRST_RUN_COMPLETED_KEY, SETUP_KEYS.completedAt] } },
      select: { key: true },
    }),
  ]);
  return !user && !profile && !setting;
}

export async function isFirstRunAvailable() {
  return Boolean(configuredToken()) && databaseIsUninitialized(getDb());
}

export async function installFirstRun(input: unknown, suppliedToken: unknown) {
  const token = configuredToken();
  if (!token || !(await databaseIsUninitialized(getDb()))) return "closed";
  if (typeof suppliedToken !== "string" || !tokenPattern.test(suppliedToken)
    || !timingSafeEqual(Buffer.from(token, "hex"), Buffer.from(suppliedToken, "hex"))) return "tokenError";

  const parsed = setupSchema.safeParse(input);
  if (!parsed.success) return parsed.error.issues[0]?.path[0] === "passwordConfirmation" ? "passwordMismatch" : "invalid";
  const { type, adminName, adminEmail, password, locale, passwordConfirmation, ...profile } = parsed.data;
  void passwordConfirmation;
  const passwordHash = await hashPassword(password);
  const desired = new Set(withRequirements(MODULE_PRESETS[type], allModules));
  const managed = new Set([...PRESET_MANAGED_MODULES, ...desired]);
  const approvals = await getAccessRecords();
  const modules = allModules.filter((module) => managed.has(module.key)
    && module.category !== "CORE" && !module.isProtected);

  return getDb().$transaction(async (tx) => {
    await lockFirstRun(tx);
    if (!(await databaseIsUninitialized(tx))) return "closed";

    const admin = await createFirstAdmin(tx, { name: adminName, email: adminEmail, passwordHash, locale });
    await createFirstOrganizationProfile(tx, profile, admin);
    await createDefaultDocumentCategories(tx);
    await createDefaultMembershipTypes(tx);
    for (const entry of modules) {
      const isEnabled = desired.has(entry.key) && isAccessApproved(entry, approvals[entry.key]);
      await tx.systemModuleState.upsert({
        where: { moduleKey: entry.key },
        create: { moduleKey: entry.key, isEnabled },
        update: { isEnabled },
      });
    }
    await tx.systemSetting.upsert({
      where: { key: SETUP_KEYS.type },
      create: { key: SETUP_KEYS.type, value: type },
      update: { value: type },
    });
    await tx.systemSetting.create({
      data: { key: FIRST_RUN_COMPLETED_KEY, value: new Date().toISOString() },
    });
    return "installed";
  }, { isolationLevel: "ReadCommitted", timeout: 15_000 });
}
