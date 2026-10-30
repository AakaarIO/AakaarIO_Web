import { NextResponse } from 'next/server';
import { discoverMcpTools } from '@/features/automations/server/mcp-client';
import { listAutomations } from '@/features/automations/server/automation-store';
import { withStore } from '@/features/automations/server/store-context';

export async function POST(request: Request) {
  // Discovery makes outbound requests from our servers: signed-in users only,
  // and only for those allowed to edit automations (checked by the CRM API).
  return withStore(request, async () => {
  await listAutomations(); // verifies the credential with the CRM API (401/403 otherwise)
  try {
    const body = await request.json();
    if (!body.endpoint || typeof body.endpoint !== 'string') return NextResponse.json({ error: 'MCP endpoint is required' }, { status: 400 });
    return NextResponse.json(await discoverMcpTools({ endpoint: body.endpoint, credentialEnv: typeof body.credentialEnv === 'string' ? body.credentialEnv : undefined }));
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : 'MCP connection failed' }, { status: 400 });
  }
  });
}
