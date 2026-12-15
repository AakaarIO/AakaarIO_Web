import { NextResponse } from "next/server";
import { withStore } from "@/features/automations/server/store-context";
import { deleteAutomation, duplicateAutomation, getAutomation, updateAutomation } from "@/features/automations/server/automation-store";

type Context = { params: Promise<{ id: string }> };

export async function GET(request: Request, context: Context) {
  return withStore(request, async () => {
  const { id } = await context.params;
  const automation = await getAutomation(id);
  if (!automation) return NextResponse.json({ error: "Automation not found" }, { status: 404 });
  return NextResponse.json({ automation });
});
}
export async function PATCH(request: Request, context: Context) {
  return withStore(request, async () => {
  const { id } = await context.params;
  const body = await request.json();
  if (body.operation === "duplicate") {
    const automation = await duplicateAutomation(id);
    if (!automation) return NextResponse.json({ error: "Automation not found" }, { status: 404 });
    return NextResponse.json({ automation }, { status: 201 });
  }
  const current = await getAutomation(id);
  if (!current) return NextResponse.json({ error: "Automation not found" }, { status: 404 });
  const automation = await updateAutomation(id, body, body.status === "Active" ? "Automation activated" : body.status === "Paused" ? "Automation paused" : "Automation edited");
  return NextResponse.json({ automation });
});
}

export async function DELETE(request: Request, context: Context) {
  return withStore(request, async () => {
  const { id } = await context.params;
  if (!(await deleteAutomation(id))) return NextResponse.json({ error: "Automation not found" }, { status: 404 });
  return new NextResponse(null, { status: 204 });
});
}
