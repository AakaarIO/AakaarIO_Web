import { NextResponse } from "next/server";
import { withStore } from "@/features/automations/server/store-context";
import { restoreVersion } from "@/features/automations/server/automation-store";

type Context = { params: Promise<{ id: string; versionId: string }> };

export async function POST(request: Request, context: Context) {
  return withStore(request, async () => {
  const { id, versionId } = await context.params;
  const automation = await restoreVersion(id, versionId);
  if (!automation) return NextResponse.json({ error: "Version not found" }, { status: 404 });
  return NextResponse.json({ automation });
});
}
