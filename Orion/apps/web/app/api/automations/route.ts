import { NextResponse } from "next/server";
import { withStore } from "@/features/automations/server/store-context";
import { createAutomation, listAutomations } from "@/features/automations/server/automation-store";

export async function GET(request: Request) {
  return withStore(request, async () => {
  return NextResponse.json({ automations: await listAutomations() });
});
}
export async function POST(request: Request) {
  return withStore(request, async () => {
  const body = await request.json().catch(() => ({}));
  return NextResponse.json({ automation: await createAutomation(body) }, { status: 201 });
});
}
