"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { ActionError, createAction, unlinkAuthIdentity, prepareAuthIdentityLink, reauthenticateIdentityRemoval, signIn } from "../server";

const PROVIDER_IDS = ["google", "microsoft-entra-id", "twitter", "facebook"] as const;

const unlink = createAction({
  schema: z.object({ provider: z.enum(PROVIDER_IDS), password: z.string().min(1).max(200), otp: z.string().max(32).optional() }).strict(),
  async handler({ input, user }) {
    // Bağlantı kaldırma, sosyal giriş modülü kapalı olsa da çalışır: kullanıcı kendi
    // kimliğini her zaman kaldırabilmelidir (sağlayıcı listesi boşsa kart yalnızca bu durumu gösterir).
    await reauthenticateIdentityRemoval(input.password, input.otp);
    await unlinkAuthIdentity({ provider: input.provider, userId: user.id, actorId: user.id });
    revalidatePath("/profil");
    return null;
  },
});

export async function unlinkSocialAccountAction(input: unknown) {
  return unlink(input);
}

const prepare = createAction({
  schema: z.object({ provider: z.enum(PROVIDER_IDS), password: z.string().min(1).max(200) }).strict(),
  async handler({ input }) {
    // prepareAuthIdentityLink, sağlayıcının etkin olduğunu (modül kapısı dahil) kendisi doğrular.
    await prepareAuthIdentityLink({ provider: input.provider, password: input.password, returnPath: "/profil" });
    return input.provider;
  },
});

export async function linkSocialAccountAction(input: unknown) {
  const result = await prepare(input);
  if (!result.ok) return result;
  await signIn(result.data, { redirectTo: "/profil" });
  return { ok: true as const, data: null };
}
