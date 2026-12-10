import { getTranslations } from "next-intl/server";

import { getProfileView, listAuthIdentities, loadEnabledAuthProviders, requireUser, saveProfileAction } from "../server";
import { PageHeader } from "@/shared/components/ui/page-header";

import { ProfileContent } from "../components/profile-content";
import { SocialAccountsCard } from "../components/social-accounts-card";

/** /profil — sunucu tarafı: oturum verisini tazeleyip client içeriğe aktarır. */
export async function ProfileView({ oauthLink }: { oauthLink?: string }) {
  const user = await requireUser({ allowPasswordChangePending: true });
  const profile = await getProfileView(user.id);
  const t = await getTranslations("auth.profile");
  // Bağlı hesaplar kartı: bağlanabilir sağlayıcı veya bağlı kimlik varsa gösterilir.
  const [identities, enabled] = await Promise.all([listAuthIdentities(user.id), loadEnabledAuthProviders()]);
  const linked = identities.map((identity) => identity.provider);
  const showSocial = linked.length > 0 || enabled.ids.length > 0;

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title={t("title")} description={t("description")} />
      {oauthLink === "success" && <p role="status" className="rounded-xl border border-success/40 bg-success/10 px-4 py-3 text-sm">{t("socialAccounts.linkSuccess")}</p>}
      {oauthLink === "denied" && <p role="alert" className="rounded-xl border border-danger/40 bg-danger/10 px-4 py-3 text-sm">{t("socialAccounts.linkDenied")}</p>}
      {showSocial && <SocialAccountsCard linked={linked} available={enabled.ids} />}
      <ProfileContent user={user} profile={profile} saveProfileAction={saveProfileAction} />
    </div>
  );
}
