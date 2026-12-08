import { getLocale } from "next-intl/server";

import { FirstRunWizard } from "../components/first-run-wizard";
import { ORGANIZATION_TYPES } from "../services/setup";

export async function FirstRunView() {
  const locale = await getLocale();
  return <FirstRunWizard types={ORGANIZATION_TYPES} locale={locale === "de" ? "de" : "tr"} />;
}
