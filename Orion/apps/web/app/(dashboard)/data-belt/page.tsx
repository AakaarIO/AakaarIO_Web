import { redirect } from "next/navigation";

/** The belt has no landing page of its own; Overview is its front door. */
export default function Page() {
  redirect("/data-belt/overview");
}
