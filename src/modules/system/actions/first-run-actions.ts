"use server";

import { redirect } from "next/navigation";

import { installFirstRun } from "../services/first-run";

export async function completeFirstRun(form: FormData) {
  let result;
  try {
    result = await installFirstRun(Object.fromEntries(form), form.get("token"));
  } catch {
    // The form contains credentials. Never write submitted values or raw database errors to logs.
    console.error("[first-run] Installation transaction failed");
    return "failed";
  }
  if (result === "installed") redirect("/giris?kurulum=tamam");
  if (result === "closed") redirect("/kurulum");
  return result;
}
