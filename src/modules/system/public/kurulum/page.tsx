import { notFound } from "next/navigation";

import { isFirstRunAvailable } from "../../services/first-run";
import { FirstRunView } from "../../views/first-run-view";

export const dynamic = "force-dynamic";
export const metadata = { robots: { index: false, follow: false } };

export default async function FirstRunPage() {
  if (!(await isFirstRunAvailable())) notFound();
  return <FirstRunView />;
}
