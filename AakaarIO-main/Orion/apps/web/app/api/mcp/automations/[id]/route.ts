import { NextResponse } from "next/server";
import { executeAutomation, getAutomation } from "@/features/automations/server/automation-store";
import { withStore } from "@/features/automations/server/store-context";

type Context = { params: Promise<{ id: string }> };
type JsonRpcRequest = { jsonrpc?: string; id?: string | number | null; method?: string; params?: { name?: string; arguments?: Record<string, unknown> } };

function rpc(id: JsonRpcRequest["id"], result?: unknown, error?: { code: number; message: string }) {
  return NextResponse.json(error ? { jsonrpc: "2.0", id: id ?? null, error } : { jsonrpc: "2.0", id: id ?? null, result }, { headers: { "MCP-Protocol-Version": "2025-11-25" } });
}

/**
 * MCP clients authenticate with their workspace's Orion API key
 * (`Authorization: Bearer orion_...`). The key is forwarded to the CRM API,
 * which scopes the workflow lookup to that workspace (READ to list, WRITE to
 * run). The old single global ORION_MCP_ACCESS_TOKEN — open to anyone when
 * unset outside production — is gone.
 */
export async function POST(request: Request, context: Context) {
  if (!/^Bearer\s+orion_/i.test(request.headers.get("authorization") ?? "")) {
    return rpc(null, undefined, { code: -32001, message: "Unauthorized MCP client: use a workspace API key" });
  }
  return withStore(request, () => handle(request, context));
}

async function handle(request: Request, context: Context) {
  const { id } = await context.params;
  const body = await request.json().catch(() => null) as JsonRpcRequest | null;
  if (!body || body.jsonrpc !== "2.0" || !body.method) return rpc(body?.id, undefined, { code: -32600, message: "Invalid JSON-RPC request" });
  if (body.method === "initialize") return rpc(body.id, { protocolVersion: "2025-11-25", capabilities: { tools: { listChanged: false } }, serverInfo: { name: "Orion CRM Automation", version: "1.0.0" } });
  if (body.method === "notifications/initialized") return new NextResponse(null, { status: 202 });

  const automation = await getAutomation(id);
  const trigger = automation?.nodes.find((node) => node.type === "MCP Server Trigger");
  if (!automation || !trigger) return rpc(body.id, undefined, { code: -32601, message: "MCP workflow not found" });
  let inputSchema: Record<string, unknown> = { type: "object", properties: {} };
  try { inputSchema = JSON.parse(trigger.config.mcpInput || "{}"); } catch { return rpc(body.id, undefined, { code: -32603, message: "Workflow has an invalid MCP input schema" }); }
  const tool = { name: trigger.config.mcpTool || automation.name.toLowerCase().replace(/[^a-z0-9]+/g, "_"), description: trigger.config.description || automation.description, inputSchema };

  if (body.method === "tools/list") return rpc(body.id, { tools: [tool] });
  if (body.method === "tools/call") {
    if (body.params?.name !== tool.name) return rpc(body.id, undefined, { code: -32602, message: `Unknown tool: ${body.params?.name ?? "missing"}` });
    if (automation.status !== "Active") return rpc(body.id, undefined, { code: -32002, message: "Activate this workflow before calling its MCP tool" });
    const record = Object.fromEntries(Object.entries(body.params.arguments ?? {}).map(([key, value]) => [key, typeof value === "object" ? JSON.stringify(value) : String(value)]));
    const execution = await executeAutomation(id, "live", record);
    if (!execution || !("run" in execution) || !execution.run) return rpc(body.id, undefined, { code: -32003, message: "Workflow execution failed validation" });
    const run = execution.run;
    return rpc(body.id, { content: [{ type: "text", text: JSON.stringify({ runId: run.id, status: run.status, steps: run.steps.length }) }], isError: run.status === "Failed" });
  }
  return rpc(body.id, undefined, { code: -32601, message: `Method not found: ${body.method}` });
}

export async function GET() {
  return NextResponse.json({ error: "Use MCP Streamable HTTP POST requests" }, { status: 405, headers: { Allow: "POST" } });
}
