import { notFound } from "next/navigation";
import { connection } from "next/server";

import { isFirstRunAvailable } from "@/modules/system/server";
import { FirstRunView } from "@/modules/system/ui";

export default async function FirstRunPage() {
  await connection();
  if (!(await isFirstRunAvailable())) notFound();
  return <FirstRunView />;
}
