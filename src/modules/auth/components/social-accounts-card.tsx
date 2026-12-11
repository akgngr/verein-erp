"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { ActionButton } from "@/shared/components/ui/action-button";
import { SurfaceCard } from "@/shared/components/ui/surface-card";
import { linkSocialAccountAction, unlinkSocialAccountAction } from "../actions/social-identities";

/** Sağlayıcı etiketleri özel addır (social-login modülündeki İngilizce etiketlerle aynı). */
const PROVIDER_LABELS: Record<string, string> = {
  google: "Google",
  "microsoft-entra-id": "Microsoft Entra ID",
  twitter: "X",
  facebook: "Facebook",
};

/**
 * /profil — kullanıcının kendi sosyal hesaplarını bağlayıp kaldırdığı kart.
 * Bağlama yalnız etkin sağlayıcılar için; kaldırma (yeniden kimlik doğrulamayla) her zaman açık.
 */
export function SocialAccountsCard({ linked, available }: { linked: string[]; available: string[] }) {
  const t = useTranslations("auth.profile.socialAccounts");
  const [password, setPassword] = useState("");
  const [unlinkPassword, setUnlinkPassword] = useState("");
  const [otp, setOtp] = useState("");
  const [selected, setSelected] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState("");
  const [confirming, setConfirming] = useState<string | null>(null);

  async function unlink(provider: string) {
    setPending(true);
    setMessage("");
    try {
      const result = await unlinkSocialAccountAction({ provider, password: unlinkPassword, otp: otp || undefined });
      setMessage(result.ok ? t("unlinked") : result.error);
      if (result.ok) { setConfirming(null); window.location.assign("/giris?pasif=1"); }
    } catch { setMessage(t("invalid")); }
    finally { setUnlinkPassword(""); setOtp(""); setPending(false); }
  }

  async function link() {
    if (!selected || !password) return;
    setPending(true);
    setMessage("");
    try {
      const result = await linkSocialAccountAction({ provider: selected, password });
      if (!result.ok) setMessage(result.error);
    } finally { setPassword(""); setPending(false); }
  }

  const label = (id: string) => PROVIDER_LABELS[id] ?? id;

  return (
    <SurfaceCard
      header={<h2 className="text-base font-medium">{t("title")}</h2>}
      contentClassName="flex flex-col gap-3 p-5"
    >
      {linked.length === 0 && available.length === 0 && <p className="text-sm text-ink-500">{t("none")}</p>}
      {linked.map((id) => (
        <div key={id} className="flex flex-wrap items-center justify-between gap-2">
          <span>{label(id)}</span>
          {confirming === id ? (
            <div className="flex items-center gap-2">
              <span className="text-sm">{t("confirmUnlink")}</span>
              <label className="text-sm">{t("password")}
                <input type="password" autoComplete="current-password" value={unlinkPassword} onChange={(e) => setUnlinkPassword(e.target.value)} className="block rounded border p-2" />
              </label>
              <label className="text-sm">{t("otp")}
                <input autoComplete="one-time-code" value={otp} onChange={(e) => setOtp(e.target.value)} className="block rounded border p-2" />
              </label>
              <ActionButton tone="danger" disabled={pending || !unlinkPassword} pending={pending} onClick={() => void unlink(id)}>{t("unlink")}</ActionButton>
              <ActionButton tone="neutral" disabled={pending} onClick={() => { setConfirming(null); setUnlinkPassword(""); setOtp(""); }}>{t("cancel")}</ActionButton>
            </div>
          ) : <ActionButton tone="neutral" disabled={pending} onClick={() => setConfirming(id)}>{t("unlink")}</ActionButton>}
        </div>
      ))}
      {available.filter((id) => !linked.includes(id)).map((id) => (
        <ActionButton key={id} tone="neutral" disabled={pending} onClick={() => { setSelected(id); setPassword(""); }}>{t("link", { provider: label(id) })}</ActionButton>
      ))}
      {selected && <div className="flex flex-col gap-2">
        <label className="text-sm">{t("password")}
          <input type="password" autoComplete="current-password" className="block w-full rounded-lg border border-ink-200 bg-surface p-2" value={password} onChange={(e) => setPassword(e.target.value)} />
        </label>
        <p className="text-xs text-ink-500">{t("linkHint")}</p>
        <ActionButton disabled={pending || !password} pending={pending} onClick={() => void link()}>{t("continue")}</ActionButton>
        <ActionButton tone="neutral" disabled={pending} onClick={() => { setSelected(null); setPassword(""); }}>{t("cancel")}</ActionButton>
      </div>}
      <p role="status" className="text-sm">{message}</p>
    </SurfaceCard>
  );
}
