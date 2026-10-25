import { NextResponse } from "next/server";
import { withStore } from "@/features/automations/server/store-context";
import { executeAutomation } from "@/features/automations/server/automation-store";

type Context = { params: Promise<{ id: string }> };

export async function POST(request: Request, context: Context) {
  return withStore(request, async () => {
  const { id } = await context.params;
  const body = await request.json().catch(() => ({}));
  const result = await executeAutomation(id, body.mode === "live" ? "live" : "test", body.record ?? { name: "John Smith — Acme Corporation", "Lead Score": 85, "Email Reply": "No", "Lead Source": "Website", Country: "India" });
  if (!result) return NextResponse.json({ error: "Automation not found" }, { status: 404 });
  if (!("run" in result)) return NextResponse.json(result, { status: 422 });
  return NextResponse.json(result, { status: 201 });
});
}
