import { getTranslations } from "next-intl/server";
import { ProfileView } from "./ui";

export async function generateMetadata() {
  const t = await getTranslations("auth.meta");
  return { title: t("profile") };
}

export default async function ProfilPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const params = await searchParams;
  const oauthLink = typeof params.oauthLink === "string" ? params.oauthLink : undefined;
  return <ProfileView oauthLink={oauthLink} />;
}
