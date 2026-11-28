import { FormDrawerButton } from "@/shared/components/forms/form-drawer";
import { getLocale, getTranslations } from "next-intl/server";
import { Plus } from "lucide-react";
import { PageHeader } from "@/shared/components/ui/page-header";
import { EmptyState } from "@/shared/components/ui/empty-state";
import { AccessDenied } from "@/shared/components/ui/access-denied";
import {
  formatNumber,
  hasActiveInventoryFilters,
  isCreateModalRequested,
  parseInventoryFilters,
} from "../helpers/inventory-helpers";
import {
  getInventoryStats,
  listInventoryItems,
} from "../queries/list-inventory";
import { listInventoryCategories } from "../queries/categories";
import { getInventoryAbilities } from "../services/inventory-service";
import { InventoryCreateModal } from "../components/inventory-create-modal";
import { InventoryTable } from "../components/inventory-table";
import type { InventorySearchParams } from "../types";

interface InventoryListViewProps {
  searchParams: Promise<InventorySearchParams>;
}

export async function InventoryListView({
  searchParams,
}: InventoryListViewProps) {
  const params = await searchParams;
  const abilities = await getInventoryAbilities();

  if (!abilities.canView) {
    return <AccessDenied />;
  }

  const categories = await listInventoryCategories();
  const filters = parseInventoryFilters(params, categories.map(({ key }) => key));
  const [t, locale, result, stats] = await Promise.all([
    getTranslations("inventory"),
    getLocale(),
    listInventoryItems(filters),
    getInventoryStats(),
  ]);

  const isInventoryEmpty =
    stats.itemCount === 0 && !hasActiveInventoryFilters(filters);
  const isCreateOpen = abilities.canCreate && isCreateModalRequested(params);

  const statCards = [
    {
      key: "total",
      label: t("stats.totalQuantity"),
      value: formatNumber(stats.totalQuantity, locale),
      hint: t("stats.itemCount", { count: stats.itemCount }),
      accent: "text-foreground",
    },
    {
      key: "inUse",
      label: t("stats.inUse"),
      value: formatNumber(stats.inUseQuantity, locale),
      hint: t("statuses.IN_USE"),
      accent: "text-success",
    },
    {
      key: "broken",
      label: t("stats.broken"),
      value: formatNumber(stats.brokenQuantity, locale),
      hint: t("statuses.BROKEN"),
      accent: "text-danger",
    },
  ];

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={t("title")}
        description={t("description")}
        actions={
          abilities.canCreate ? (
            <FormDrawerButton
              param="yeni"
              startIcon={<Plus className="h-4 w-4" aria-hidden="true" />}
            >
              {t("newItem")}
            </FormDrawerButton>
          ) : undefined
        }
      />

      <section
        className="grid grid-cols-1 gap-4 sm:grid-cols-3"
        aria-label={t("stats.title")}
      >
        {statCards.map((card) => (
          <div
            key={card.key}
            className="rounded-xl border border-ink-200 bg-surface p-4 shadow-sm"
          >
            <p className="text-sm text-ink-500">{card.label}</p>
            <p
              className={`mt-1 text-2xl font-semibold tabular-nums ${card.accent}`}
            >
              {card.value}
            </p>
            <p className="mt-1 text-xs text-ink-400">{card.hint}</p>
          </div>
        ))}
      </section>

      {isInventoryEmpty ? (
        <EmptyState
          title={t("emptyTitle")}
          description={t("emptyDescription")}
        />
      ) : (
        <InventoryTable
          result={result}
          filters={filters}
          abilities={abilities}
          locale={locale}
          categories={categories}
        />
      )}

      {abilities.canCreate ? (
        <InventoryCreateModal isOpen={isCreateOpen} categories={categories} />
      ) : null}
    </div>
  );
}
