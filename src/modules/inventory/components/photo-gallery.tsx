"use client";

import Image from "next/image";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useState, useTransition } from "react";

export function InventoryPhotoGallery({ itemId, photoIds, limit, canUpdate }: { itemId: string; photoIds: string[]; limit: number; canUpdate: boolean }) {
  const t = useTranslations("inventory.photos");
  const router = useRouter();
  const [message, setMessage] = useState("");
  const [pending, transition] = useTransition();

  function update(request: () => Promise<Response>, reset?: () => void) {
    setMessage("");
    transition(async () => {
      try {
        const response = await request();
        if (!response.ok) {
          setMessage(t(response.status === 409 ? "limit" : response.status === 400 || response.status === 413 ? "invalid" : "failed"));
          return;
        }
        reset?.();
        setMessage(t("saved"));
        router.refresh();
      } catch {
        setMessage(t("failed"));
      }
    });
  }

  return (
    <section className="space-y-3">
      <h2 className="text-lg font-semibold">{t("title", { count: photoIds.length, limit })}</h2>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        {photoIds.map((id, index) => {
          const href = `/api/inventory/photos/${id}`;
          return <figure key={id} className="space-y-2 rounded border p-2">
            <a href={href} target="_blank" rel="noreferrer">
              <Image unoptimized src={href} width={320} height={240} className="aspect-[4/3] w-full rounded object-cover" alt={t("alt", { number: index + 1 })} />
            </a>
            {canUpdate && <button type="button" className="rounded border px-3 py-1" disabled={pending} onClick={() => update(() => fetch(`/api/inventory/photos/${id}`, { method: "DELETE" }))}>{t("remove")}</button>}
          </figure>;
        })}
      </div>
      {canUpdate && photoIds.length < limit && <form className="flex flex-wrap gap-2" onSubmit={(event) => {
        event.preventDefault();
        const form = event.currentTarget;
        const body = new FormData(form);
        update(() => fetch(`/api/inventory/items/${itemId}/photos`, { method: "POST", body }), () => form.reset());
      }}>
        <input aria-label={t("upload")} type="file" name="file" accept="image/jpeg,image/png,image/webp" required />
        <button className="rounded border px-3 py-1" type="submit" disabled={pending}>{t("upload")}</button>
      </form>}
      {message && <p role="status">{message}</p>}
    </section>
  );
}
