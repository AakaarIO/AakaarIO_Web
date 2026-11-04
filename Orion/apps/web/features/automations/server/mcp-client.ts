import { lookup } from 'node:dns/promises';
import type { LookupAddress } from 'node:dns';
import { request as httpRequest } from 'node:http';
import { request as httpsRequest } from 'node:https';
import { BlockList, isIP } from 'node:net';

type McpTool = { name: string; description?: string; inputSchema?: Record<string, unknown> };

const PRIVATE_HOST = /^(localhost|127\.|0\.|10\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.|\[?::1\]?$)/i;

// Only server variables named MCP_CRED_* may be used as an MCP bearer token.
// Before, any variable name was accepted, so a workflow could send
// ORION_JWT_SECRET or the AWS keys as a Bearer token to a URL of its choosing.
const CREDENTIAL_ENV = /^MCP_CRED_[A-Z0-9_]{1,64}$/;

/**
 * Security review F13: an MCP_CRED_* token is the operator's, not the
 * workflow author's, so a workflow must not be able to send it to an endpoint
 * of its own choosing. Each credential is bound to one origin, set by the
 * operator as MCP_CRED_<NAME>_ORIGIN (e.g. https://mcp.notion.com); without
 * that variable the credential is never sent.
 */
export function credentialFor(credentialEnv: string | undefined, endpoint: string): string | undefined {
  if (!credentialEnv) return undefined;
  if (!CREDENTIAL_ENV.test(credentialEnv) || credentialEnv.endsWith('_ORIGIN')) throw new Error('Credential variable must be named MCP_CRED_<NAME>');
  const token = process.env[credentialEnv];
  if (!token) throw new Error(`Credential ${credentialEnv} is not configured on the server`);
  const bound = process.env[`${credentialEnv}_ORIGIN`];
  let boundOrigin = '';
  try {
    boundOrigin = bound ? new URL(bound).origin : '';
  } catch {
    boundOrigin = '';
  }
  if (!boundOrigin) throw new Error(`Credential ${credentialEnv} has no ${credentialEnv}_ORIGIN set, so it can't be used`);
  if (new URL(endpoint).origin !== boundOrigin) throw new Error(`Credential ${credentialEnv} can only be sent to ${boundOrigin}`);
  return token;
}

function privateAllowed() {
  return process.env.MCP_ALLOW_PRIVATE_NETWORK === 'true';
}

// Non-public ranges, checked on parsed addresses rather than with text patterns
// (a regex missed forms such as the IPv4-mapped IPv6 [::ffff:7f00:1] = 127.0.0.1).
const BLOCKED = new BlockList();
for (const [net, bits] of [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16],
  ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['224.0.0.0', 3],
] as const) BLOCKED.addSubnet(net, bits, 'ipv4');
for (const [net, bits] of [
  ['::', 128], ['::1', 128], ['fc00::', 7], ['fe80::', 10], ['ff00::', 8], ['64:ff9b::', 96], ['2002::', 16],
] as const) BLOCKED.addSubnet(net, bits, 'ipv6');

/** The IPv4 address inside an IPv4-mapped/compatible IPv6 address, if any. */
function embeddedIPv4(v6: string): string | null {
  const m = /^::(?:ffff:(?:0:)?)?(.+)$/i.exec(v6);
  if (!m) return null;
  if (isIP(m[1]) === 4) return m[1];
  const hex = /^([0-9a-f]{1,4}):([0-9a-f]{1,4})$/i.exec(m[1]);
  if (!hex) return null;
  const hi = parseInt(hex[1], 16), lo = parseInt(hex[2], 16);
  return `${hi >> 8}.${hi & 255}.${lo >> 8}.${lo & 255}`;
}

export function isPrivateAddress(address: string): boolean {
  const a = address.replace(/^\[|\]$/g, '').split('%')[0];
  const kind = isIP(a);
  if (kind === 4) return BLOCKED.check(a, 'ipv4');
  if (kind === 6) {
    const v4 = embeddedIPv4(a);
    return v4 ? BLOCKED.check(v4, 'ipv4') : BLOCKED.check(a, 'ipv6');
  }
  return true; // not an IP at all: refuse rather than guess
}

async function validateEndpoint(value: string) {
  const endpoint = new URL(value);
  if (!['http:', 'https:'].includes(endpoint.protocol)) throw new Error('MCP endpoint must use HTTP or HTTPS');
  if (endpoint.username || endpoint.password) throw new Error('Credentials are not allowed in the MCP URL');
  if (!privateAllowed()) {
    if (endpoint.protocol !== 'https:' && process.env.NODE_ENV === 'production') throw new Error('MCP endpoint must use HTTPS');
    const host = endpoint.hostname.replace(/^\[|\]$/g, '');
    if (PRIVATE_HOST.test(host) || (isIP(host) && isPrivateAddress(host))) throw new Error('Private MCP endpoints require MCP_ALLOW_PRIVATE_NETWORK=true');
    const addresses = await lookup(host, { all: true, verbatim: true });
    if (addresses.some(({ address }) => isPrivateAddress(address))) throw new Error('MCP endpoint resolves to a private network address');
  }
  return endpoint.toString();
}

/**
 * DNS lookup used for the actual connection. Re-validating here (not only in
 * validateEndpoint) closes the DNS-rebinding gap: the address checked is the
 * address connected to.
 */
function guardedLookup(hostname: string, options: object, callback: (err: NodeJS.ErrnoException | null, address: string | LookupAddress[], family?: number) => void) {
  lookup(hostname, { all: true, verbatim: true })
    .then((addresses) => {
      const allowed = privateAllowed() ? addresses : addresses.filter(({ address }) => !isPrivateAddress(address));
      if (!allowed.length) return callback(Object.assign(new Error('MCP endpoint resolves to a private network address'), { code: 'EBLOCKED' }), '');
      if ((options as { all?: boolean }).all) return callback(null, allowed);
      return callback(null, allowed[0].address, allowed[0].family);
    })
    .catch((error) => callback(error, ''));
}

function postJson(url: string, headers: Record<string, string>, body: string, timeoutMs: number): Promise<{ status: number; headers: Record<string, string>; text: string }> {
  const target = new URL(url);
  const literal = target.hostname.replace(/^\[|\]$/g, '');
  if (isIP(literal) && !privateAllowed() && isPrivateAddress(literal)) {
    return Promise.reject(new Error('MCP endpoint resolves to a private network address'));
  }
  const send = target.protocol === 'https:' ? httpsRequest : httpRequest;
  return new Promise((resolve, reject) => {
    const req = send(
      target,
      {
        method: 'POST',
        headers: { ...headers, 'Content-Length': Buffer.byteLength(body).toString() },
        lookup: isIP(target.hostname) ? undefined : (guardedLookup as never),
        timeout: timeoutMs,
      },
      (res) => {
        const status = res.statusCode ?? 0;
        if (status >= 300 && status < 400) {
          res.resume();
          return reject(new Error('MCP server redirects are not followed'));
        }
        const chunks: Buffer[] = [];
        let size = 0;
        res.on('data', (chunk: Buffer) => {
          size += chunk.length;
          if (size > 5_000_000) {
            req.destroy(new Error('MCP response too large'));
            return;
          }
          chunks.push(chunk);
        });
        res.on('end', () => {
          const flat: Record<string, string> = {};
          for (const [k, v] of Object.entries(res.headers)) if (typeof v === 'string') flat[k.toLowerCase()] = v;
          resolve({ status, headers: flat, text: Buffer.concat(chunks).toString('utf8') });
        });
      },
    );
    req.on('timeout', () => req.destroy(new Error('MCP server timed out')));
    req.on('error', reject);
    req.end(body);
  });
}

function parseMcpResponse(contentType: string, body: string) {
  if (contentType.includes('application/json')) return JSON.parse(body);
  const messages = body.split(/\r?\n/).filter((line) => line.startsWith('data:')).map((line) => line.slice(5).trim()).filter(Boolean).map((line) => JSON.parse(line));
  if (!messages.length) throw new Error('The MCP server returned an unsupported response');
  return messages.at(-1);
}

async function mcpPost(endpoint: string, payload: Record<string, unknown>, protocolVersion: string, credentialEnv?: string, sessionId?: string, timeoutMs = 15_000) {
  const token = credentialFor(credentialEnv, endpoint);
  const method = String(payload.method ?? '');
  const params = payload.params as { name?: string } | undefined;
  const response = await postJson(
    endpoint,
    {
      'Content-Type': 'application/json',
      Accept: 'application/json, text/event-stream',
      'MCP-Protocol-Version': protocolVersion,
      'Mcp-Method': method,
      ...(params?.name ? { 'Mcp-Name': params.name } : {}),
      ...(sessionId ? { 'Mcp-Session-Id': sessionId } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    JSON.stringify(payload),
    Math.min(120_000, Math.max(1_000, timeoutMs)),
  );
  const text = response.text;
  if (response.status < 200 || response.status >= 300) throw new Error(`MCP server returned ${response.status}${text ? `: ${text.slice(0, 180)}` : ''}`);
  return { message: text ? parseMcpResponse(response.headers['content-type'] ?? '', text) : null, sessionId: response.headers['mcp-session-id'] ?? sessionId };
}

async function openMcpSession(endpointValue: string, credentialEnv?: string, timeoutMs?: number) {
  const endpoint = await validateEndpoint(endpointValue);
  const versions = ['2026-07-28', '2025-11-25', '2025-06-18'];
  let lastError: unknown;
  for (const protocolVersion of versions) {
    try {
      const initialized = await mcpPost(endpoint, { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion, capabilities: {}, clientInfo: { name: 'Orion CRM', version: '1.0.0' } } }, protocolVersion, credentialEnv, undefined, timeoutMs);
      const negotiated = initialized.message?.result?.protocolVersion ?? protocolVersion;
      await mcpPost(endpoint, { jsonrpc: '2.0', method: 'notifications/initialized' }, negotiated, credentialEnv, initialized.sessionId, timeoutMs);
      return { endpoint, protocolVersion: negotiated, sessionId: initialized.sessionId, server: initialized.message?.result?.serverInfo ?? null };
    } catch (error) { lastError = error; }
  }
  throw lastError instanceof Error ? lastError : new Error('Could not connect to the MCP server');
}

export async function discoverMcpTools(input: { endpoint: string; credentialEnv?: string }) {
  const session = await openMcpSession(input.endpoint, input.credentialEnv);
  const listed = await mcpPost(session.endpoint, { jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} }, session.protocolVersion, input.credentialEnv, session.sessionId);
  const tools = (listed.message?.result?.tools ?? []) as McpTool[];
  return { ...session, tools: tools.map(({ name, description, inputSchema }) => ({ name, description, inputSchema })) };
}

export async function callMcpTool(input: { endpoint: string; credentialEnv?: string; tool: string; arguments?: Record<string, unknown>; timeoutMs?: number }) {
  if (!input.tool.trim()) throw new Error('Choose an MCP tool before running this node');
  const session = await openMcpSession(input.endpoint, input.credentialEnv, input.timeoutMs);
  const called = await mcpPost(session.endpoint, { jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: input.tool, arguments: input.arguments ?? {} } }, session.protocolVersion, input.credentialEnv, session.sessionId, input.timeoutMs);
  if (called.message?.error) throw new Error(called.message.error.message ?? 'MCP tool call failed');
  return called.message?.result ?? null;
}
