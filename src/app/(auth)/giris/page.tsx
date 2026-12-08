import Link from "next/link";
import { getTranslations } from "next-intl/server";

import type { RawSearchParams } from "@/shared/list-params";

import { isFirstRunAvailable } from "@/modules/system/server";
import { LoginView } from "@/modules/auth/ui";

import { LoginLocaleSwitcher } from "./locale-switcher";

export async function generateMetadata() {
  const t = await getTranslations("common");
  return { title: t("loginTitle") };
}

export default async function GirisPage({
  searchParams,
}: {
  searchParams: Promise<RawSearchParams>;
}) {
  const [params, available, tSetup] = await Promise.all([searchParams, isFirstRunAvailable(), getTranslations("system.firstRun")]);
  return (
    <>
      <div className="fixed right-4 top-4 z-10">
        <LoginLocaleSwitcher />
      </div>
      <div className="w-full max-w-md space-y-4">
        {params.kurulum === "tamam" && <p role="status" className="rounded-lg border border-success p-3 text-sm">{tSetup("done")}</p>}
        <LoginView passive={params.pasif === "1"} oauthDenied={params.oauth === "denied"} />
        {available && <Link href="/kurulum" prefetch={false} className="block text-center text-sm underline">{tSetup("title")}</Link>}
      </div>
    </>
  );
}
