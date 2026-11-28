import Link from "next/link";
import { getLocale, getTranslations } from "next-intl/server";
import { PageHeader } from "@/shared/components/ui/page-header";
import { AccessDenied } from "@/shared/components/ui/access-denied";
import { ForbiddenError, requirePermission } from "@/modules/auth/server";
import { CategoryEditor } from "../components/category-editor";
import { inventoryPermissions } from "../permissions";
import { listInventoryCategories } from "../queries/categories";
import {
  buildCategoryFilterHref,
  formatNumber,
  sumCategorySummaries,
} from "../helpers/inventory-helpers";
import { getInventoryCategorySummary } from "../queries/list-inventory";
import { getInventoryAbilities } from "../services/inventory-service";

export async function InventoryCategoriesView() {
  const abilities = await getInventoryAbilities();

  if (!abilities.canView) {
    return <AccessDenied />;
  }

  const [t, locale, categories, canManage] = await Promise.all([
    getTranslations("inventory"),
    getLocale(),
    listInventoryCategories(),
    requirePermission(inventoryPermissions, "approve").then(() => true).catch((error) => {
      if (error instanceof ForbiddenError) return false;
      throw error;
    }),
  ]);

  const summary = await getInventoryCategorySummary(categories.map(({ key }) => key));
  const byKey = new Map(categories.map((category) => [category.key, category]));
  const totals = sumCategorySummaries(summary);

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={t("categoriesPage.title")}
        description={t("categoriesPage.description")}
      />

      {canManage && <CategoryEditor />}
      <div className="overflow-x-auto rounded-xl border border-ink-200/80 bg-surface shadow-xs">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-ink-200/80 bg-ink-100/70 text-left text-xs font-semibold uppercase tracking-wider text-ink-600">
              <th scope="col" className="px-4 py-3">
                {t("categoriesPage.columns.category")}
              </th>
              <th scope="col" className="px-4 py-3 text-right">
                {t("categoriesPage.columns.itemCount")}
              </th>
              <th scope="col" className="px-4 py-3 text-right">
                {t("categoriesPage.columns.totalQuantity")}
              </th>
              <th scope="col" className="px-4 py-3">
                <span className="sr-only">{t("categoriesPage.viewItems")}</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {summary.map((row) => {
              const category = byKey.get(row.category);
              return (
              <tr
                key={row.category}
                className="border-b border-ink-100 transition-colors hover:bg-ink-50/70"
              >
                <td className="px-4 py-3 font-medium text-foreground">
                  {(locale === "tr" ? category?.nameTr : category?.nameDe) ?? row.category}
                  {category && !category.isActive && <span className="ms-2 text-ink-500">{t("categoryEditor.inactive")}</span>}
                  {canManage && category && <details className="mt-2">
                    <summary className="cursor-pointer">{t("categoryEditor.edit")}</summary>
                    <CategoryEditor category={category} />
                  </details>}
                </td>
                <td className="px-4 py-3 text-right tabular-nums">
                  {formatNumber(row.itemCount, locale)}
                </td>
                <td className="px-4 py-3 text-right tabular-nums">
                  {formatNumber(row.totalQuantity, locale)}
                </td>
                <td className="px-4 py-3 text-right">
                  <Link
                    href={buildCategoryFilterHref(row.category)}
                    className="text-sm font-medium text-accent hover:underline"
                  >
                    {t("categoriesPage.viewItems")}
                  </Link>
                </td>
              </tr>
            );
            })}
          </tbody>
          <tfoot>
            <tr className="bg-ink-50/50 font-semibold text-foreground">
              <td className="px-4 py-3">{t("categoriesPage.total")}</td>
              <td className="px-4 py-3 text-right tabular-nums">
                {formatNumber(totals.itemCount, locale)}
              </td>
              <td className="px-4 py-3 text-right tabular-nums">
                {formatNumber(totals.totalQuantity, locale)}
              </td>
              <td className="px-4 py-3" />
            </tr>
          </tfoot>
        </table>
      </div>
    </div>
  );
}
