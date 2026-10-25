import { NextResponse } from "next/server";
import { withStore } from "@/features/automations/server/store-context";
import { listRuns } from "@/features/automations/server/automation-store";

type Context = { params: Promise<{ id: string }> };

export async function GET(request: Request, context: Context) {
  return withStore(request, async () => {
  const { id } = await context.params;
  return NextResponse.json({ runs: await listRuns(id) });
});
}
