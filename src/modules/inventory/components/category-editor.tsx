"use client";

import { useActionState } from "react";
import { useTranslations } from "next-intl";
import { saveInventoryCategoryAction } from "../actions/category-actions";
import type { InventoryCategoryOption } from "../types";

export function CategoryEditor({ category }: { category?: InventoryCategoryOption }) {
  const t = useTranslations("inventory.categoryEditor");
  const translate = useTranslations();
  const [status, save, pending] = useActionState(async (_: string, form: FormData) => {
    const result = await saveInventoryCategoryAction({
      key: category?.key,
      nameTr: form.get("nameTr"),
      nameDe: form.get("nameDe"),
      isActive: form.get("isActive") === "on",
    });
    return result.ok ? "inventory.categoryEditor.saved" : result.error;
  }, "");

  return (
    <form action={save} className="flex flex-wrap items-end gap-2">
      <label>{t("nameTr")}<input name="nameTr" className="block rounded border p-2" maxLength={100} defaultValue={category?.nameTr ?? ""} required /></label>
      <label>{t("nameDe")}<input name="nameDe" className="block rounded border p-2" maxLength={100} defaultValue={category?.nameDe ?? ""} required /></label>
      <label className="self-center"><input type="checkbox" name="isActive" defaultChecked={category?.isActive ?? true} /> {t("active")}</label>
      <button className="rounded border px-3 py-2" type="submit" disabled={pending}>{t(category ? "save" : "add")}</button>
      {status && <p role="status">{translate(status)}</p>}
    </form>
  );
}
