// The Code section's workspace, generated from the project context:
//
//   Original prompt → Blueprint answers → Plan → Canvas design → requirements
//
// Produces the file tree (real, readable source for the planned app), the
// environment variables its integrations need, the services to run, and
// the agents' work order. Pure — the page animates and edits the result.

import { FEATURES, PRODUCT_TYPES, featuresFor, stackFor } from '@/app/prompt-entry/_components/blueprint';
import { buildPlan, kebab, pascal, singular } from '@/app/prompt-entry/_components/plan';
import { projectSlug } from '@/lib/project';

export const DEFAULT_PROMPT =
  'Build a modern SaaS CRM dashboard with authentication, analytics, customer management, and a responsive dark UI.';

// A direct visit (no project yet) still opens a complete workspace.
export function defaultPlan() {
  const type = 'SAAS_DASHBOARD';
  const picked = featuresFor(type, []);
  const features = picked.map((f) => ({ id: f.id, label: FEATURES[f.id].label }));
  return buildPlan({ prompt: DEFAULT_PROMPT, mode: 'fullstack', type, template: null, answers: [], features, stack: stackFor('fullstack', picked), ai: null });
}

const camel = (s) => {
  const p = pascal(s);
  return p.charAt(0).toLowerCase() + p.slice(1);
};

const PRISMA_TYPE = (f) =>
  /At$|date|Date/.test(f) ? 'DateTime' : /price|amount|total|value|rating|stock|duration|size/i.test(f) ? 'Float' : /done|active|is[A-Z]/.test(f) ? 'Boolean' : 'String';

function prismaSchema(plan) {
  const models = plan.dev.entities.map((e) => {
    const lines = e.fields
      .filter((f) => f !== 'id' && f !== 'createdAt' && f !== 'updatedAt')
      .map((f) => `  ${f.padEnd(14)} ${PRISMA_TYPE(f)}${/Id$/.test(f) ? '' : f === 'email' ? ' @unique' : ''}`);
    return [`model ${pascal(e.name)} {`, '  id             String   @id @default(uuid())', ...lines, '  createdAt      DateTime @default(now())', '  updatedAt      DateTime @updatedAt', '}'].join('\n');
  });
  return [
    '// prisma/schema.prisma — Database Agent',
    `// ${plan.name}: ${plan.dev.entities.map((e) => e.name).join(', ')}`,
    '',
    'generator client {',
    '  provider = "prisma-client-js"',
    '}',
    '',
    'datasource db {',
    '  provider = "postgresql"',
    '  url      = env("DATABASE_URL")',
    '}',
    '',
    models.join('\n\n'),
    '',
  ].join('\n');
}

function dashboardPage(plan) {
  const entities = plan.dev.entities.filter((e) => e.name !== 'User');
  const main = entities[0] || { name: 'Items' };
  const table = `${pascal(main.name)}Table`;
  const hasAuth = plan.requirements.coreFeatures.some((f) => f.id === 'user_accounts');
  const analytics = plan.requirements.coreFeatures.some((f) => f.id === 'analytics');
  return [
    ...(hasAuth ? ['import { useSession } from "@/lib/auth";'] : []),
    'import { Sidebar, Topbar } from "@/components/shell";',
    ...(analytics ? ['import { KpiCard, RevenueChart } from "@/components/charts";'] : []),
    `import { ${table} } from "@/components/${kebab(main.name)}";`,
    '',
    'export default async function Dashboard() {',
    ...(hasAuth ? ['  const session = await useSession({ role: "admin" });'] : []),
    `  const { kpis, revenue, ${camel(main.name)}s } = await api.${projectSlug(plan.name).replace(/-/g, '')}.overview();`,
    '',
    '  return (',
    `    <Shell theme="${plan.design.theme}">`,
    '      <Sidebar active="dashboard" />',
    hasAuth ? '      <Topbar user={session.user} />' : '      <Topbar />',
    ...(analytics
      ? ['      <Grid cols={4}>', '        {kpis.map((k) => <KpiCard {...k} />)}', '      </Grid>', '      <RevenueChart data={revenue} range="12m" />']
      : []),
    '      <ActivityFeed limit={3} />',
    `      <${table}`,
    `        rows={${camel(main.name)}s}`,
    '        sortable searchable',
    '      />',
    '    </Shell>',
    '  );',
    '}',
    '',
  ].join('\n');
}

function entityPage(entity) {
  const P = pascal(entity.name);
  return [
    `// app/(dashboard)/${kebab(entity.name)}/page.tsx — Frontend Agent`,
    `import { ${P}Table, New${P}Form } from "@/components/${kebab(entity.name)}";`,
    '',
    `export default async function ${P}Page({ searchParams }) {`,
    `  const rows = await api.${camel(entity.name)}.list({ q: searchParams.q });`,
    '  return (',
    `    <Page title="${entity.name}" action={<New${P}Form />}>`,
    `      <${P}Table rows={rows} columns={${JSON.stringify(entity.fields.filter((f) => !/Hash$/.test(f)).slice(0, 5))}} />`,
    '    </Page>',
    '  );',
    '}',
    '',
  ].join('\n');
}

function tableComponent(entity) {
  const P = pascal(entity.name);
  return [
    `// components/${kebab(entity.name)}/${P}Table.tsx — Frontend Agent`,
    'import { DataTable } from "@/components/ui/data-table";',
    '',
    `export function ${P}Table({ rows, columns }) {`,
    '  return (',
    '    <DataTable',
    '      rows={rows}',
    '      columns={columns}',
    `      empty="No ${entity.name.toLowerCase()} yet"`,
    '      sortable',
    '      searchable',
    '    />',
    '  );',
    '}',
    '',
  ].join('\n');
}

function routeModule(mod, endpoints, hasAuth) {
  const mine = endpoints.filter((ep) => ep.path.split('/')[2] === mod || (mod === 'billing' && /billing|stripe/.test(ep.path)));
  const lines = [`// server/routes/${mod}.ts — Backend Agent`, 'import { route } from "../http";', 'import { db } from "../db";', ''];
  for (const ep of mine) {
    const verb = ep.method.toLowerCase();
    const model = camel(singular(mod.replace(/-/g, ' ')));
    const body =
      verb === 'get' && !ep.path.includes(':id')
        ? `  return db.${model}.findMany({ take: 50, orderBy: { createdAt: "desc" } });`
        : verb === 'post' && !mod.startsWith('auth')
          ? `  return db.${model}.create({ data: ctx.body });`
          : verb === 'patch'
            ? `  return db.${model}.update({ where: { id: ctx.params.id }, data: ctx.body });`
            : verb === 'delete'
              ? `  await db.${model}.delete({ where: { id: ctx.params.id } });\n  return { ok: true };`
              : `  // ${ep.description}\n  return ctx.handle();`;
    lines.push(
      `// ${ep.description}`,
      `export const ${verb}${pascal(ep.path.split('/').filter((x) => x && x !== 'api' && !x.startsWith(':')).join(' ')) || 'Root'} = route.${verb}("${ep.path}", async (ctx) => {`,
      ...(hasAuth && !/auth\/(login|register)|webhooks/.test(ep.path) ? ['  await ctx.auth.require();'] : []),
      body,
      '});',
      ''
    );
  }
  return lines.join('\n');
}

function packageJson(plan) {
  const deps = {
    next: '^15.0.0',
    react: '^19.0.0',
    'react-dom': '^19.0.0',
    express: '^4.21.0',
    '@prisma/client': '^6.0.0',
    zod: '^3.23.0',
  };
  const names = plan.dev.dependencies.map((d) => d.toLowerCase());
  if (names.some((n) => n.includes('stripe'))) deps.stripe = '^17.0.0';
  if (names.some((n) => n.includes('resend'))) deps.resend = '^4.0.0';
  if (names.some((n) => n.includes('chart'))) deps['chart.js'] = '^4.4.0';
  if (names.some((n) => n.includes('socket'))) deps['socket.io'] = '^4.8.0';
  if (names.some((n) => n.includes('jwt'))) deps.jose = '^5.9.0';
  return JSON.stringify(
    {
      name: projectSlug(plan.name),
      private: true,
      scripts: { dev: 'next dev -p 3000 & tsx server/index.ts', build: 'next build', test: 'vitest run', 'db:migrate': 'prisma migrate dev' },
      dependencies: deps,
      devDependencies: { typescript: '^5.6.0', prisma: '^6.0.0', vitest: '^2.1.0', tsx: '^4.19.0', tailwindcss: '^4.0.0' },
    },
    null,
    2
  );
}

export function envFor(plan) {
  const names = plan.dev.dependencies.map((d) => d.toLowerCase()).join(' ');
  const env = [
    { key: 'DATABASE_URL', value: `postgresql://app:app@localhost:5432/${projectSlug(plan.name)}`, secret: true },
    { key: 'NEXT_PUBLIC_APP_URL', value: 'http://localhost:3000', secret: false },
    { key: 'API_PORT', value: '4000', secret: false },
  ];
  if (/jwt|auth/.test(names) || plan.requirements.coreFeatures.some((f) => f.id === 'user_accounts')) env.push({ key: 'JWT_SECRET', value: 'change-me-32-characters-minimum!!', secret: true });
  if (/stripe/.test(names)) env.push({ key: 'STRIPE_SECRET_KEY', value: 'sk_test_…', secret: true }, { key: 'STRIPE_WEBHOOK_SECRET', value: 'whsec_…', secret: true });
  if (/resend/.test(names)) env.push({ key: 'RESEND_API_KEY', value: 're_…', secret: true });
  if (/auth0/.test(names)) env.push({ key: 'AUTH0_CLIENT_ID', value: '', secret: false }, { key: 'AUTH0_CLIENT_SECRET', value: '', secret: true });
  if (/redis|socket/.test(names)) env.push({ key: 'REDIS_URL', value: 'redis://localhost:6379', secret: true });
  return env;
}

export function servicesFor(plan, mode) {
  return [
    ...(mode !== 'backend' ? [{ id: 'web', name: 'Frontend', detail: 'Next.js', port: 3000, running: true }] : []),
    ...(mode !== 'frontend' ? [{ id: 'api', name: 'Backend', detail: 'Express API', port: 4000, running: true }] : []),
    { id: 'db', name: 'Database', detail: 'PostgreSQL', port: 5432, running: true },
    ...(plan.system.services.some((s) => s.name === 'Worker') ? [{ id: 'worker', name: 'Worker', detail: 'Background jobs', port: null, running: true }] : []),
  ];
}

// The app's navigation: the Canvas.io screens when there is a design
// (renamed, added or removed frames included), otherwise the plan's pages.
function navScreens(plan, canvas) {
  const list = canvas?.screens?.length
    ? canvas.screens.map((s) => plan.pages.find((p) => p.name === s.name) || { name: s.name, path: `/${kebab(s.name)}` })
    : plan.pages;
  return list.filter((p) => p.path !== '/login');
}

/**
 * buildWorkspace(project) → { plan, prompt, mode, canvas, files: [{ path, content, agent }], env, services, agents, slug }
 * Files come in the order the agents write them.
 */
export function buildWorkspace(project) {
  const plan = project?.plan || defaultPlan();
  const prompt = project?.prompt || plan.overview.prompt || DEFAULT_PROMPT;
  const mode = project?.mode || plan.mode || 'fullstack';
  const canvas = project?.canvas || null;
  const hasAuth = plan.requirements.coreFeatures.some((f) => f.id === 'user_accounts');
  const analytics = plan.requirements.coreFeatures.some((f) => f.id === 'analytics');
  const entities = plan.dev.entities.filter((e) => e.name !== 'User');
  const slug = projectSlug(plan.name);

  const files = [];
  const add = (path, content, agent) => files.push({ path, content, agent });

  add(
    'aakaar.context.json',
    JSON.stringify(
      {
        prompt,
        blueprint: { answers: plan.answers, type: plan.typeLabel, source: plan.source },
        plan: { name: plan.name, features: plan.requirements.coreFeatures.map((f) => f.label), pages: plan.pages.map((p) => p.path), roadmap: plan.roadmap.map((r) => r.phase) },
        canvas: canvas ? { screens: canvas.screens?.map((s) => s.name) || [], updatedAt: canvas.updatedAt } : null,
        requirements: plan.requirements.functional,
      },
      null,
      2
    ),
    'blueprint'
  );
  add(
    'README.md',
    [
      `# ${plan.name}`,
      '',
      `> ${prompt}`,
      '',
      '## How this was built',
      '1. **Prompt** — the description above.',
      `2. **Blueprint.io** — ${plan.answers.length} discovery answers, ${plan.source === 'agent' ? 'Blueprint AI' : 'built-in'} analysis.`,
      `3. **Plan** — ${plan.pages.length} screens, ${plan.dev.entities.length} tables, ${plan.dev.endpoints.length} API routes.`,
      `4. **Canvas.io** — ${canvas?.screens?.length ? `${canvas.screens.length} screens designed: ${canvas.screens.map((s) => s.name).join(', ')}` : 'design taken from the plan'}.`,
      '5. **Code** — generated by the Frontend, Backend and Database agents.',
      '',
      '## Run it',
      '```bash',
      'npm install',
      'npm run db:migrate',
      'npm run dev',
      '```',
      '',
    ].join('\n'),
    'blueprint'
  );
  add('package.json', packageJson(plan), 'blueprint');
  add('.env.example', envFor(plan).map((e) => `${e.key}=${e.secret ? '' : e.value}`).join('\n') + '\n', 'blueprint');
  add('prisma/schema.prisma', prismaSchema(plan), 'database');

  if (mode !== 'backend') {
    add('app/(dashboard)/page.tsx', dashboardPage(plan), 'frontend');
    add(
      'app/layout.tsx',
      ['import "./globals.css";', '', `export const metadata = { title: "${plan.name}" };`, '', 'export default function RootLayout({ children }) {', `  return <html lang="en" data-theme="${plan.design.theme}"><body>{children}</body></html>;`, '}', ''].join('\n'),
      'frontend'
    );
    add(
      'components/shell/Sidebar.tsx',
      [
        `// components/shell/Sidebar.tsx — Frontend Agent${canvas?.screens?.length ? ' (screens from Canvas.io)' : ''}`,
        'const NAV = [',
        ...navScreens(plan, canvas).map((p) => `  { label: "${p.name}", href: "${p.path}" },`),
        '];',
        '',
        'export function Sidebar({ active }) {',
        '  return (',
        '    <nav className="sidebar">',
        '      {NAV.map((item) => (',
        '        <a key={item.href} href={item.href} aria-current={active === item.label.toLowerCase() ? "page" : undefined}>',
        '          {item.label}',
        '        </a>',
        '      ))}',
        '    </nav>',
        '  );',
        '}',
        '',
      ].join('\n'),
      'frontend'
    );
    if (analytics) {
      add(
        'components/charts/RevenueChart.tsx',
        ['// components/charts/RevenueChart.tsx — Frontend Agent', 'import { Line } from "react-chartjs-2";', '', 'export function RevenueChart({ data, range }) {', '  return <Line data={toSeries(data, range)} options={{ plugins: { legend: { display: false } } }} />;', '}', ''].join('\n'),
        'frontend'
      );
    }
    for (const e of entities) {
      add(`app/(dashboard)/${kebab(e.name)}/page.tsx`, entityPage(e), 'frontend');
      add(`components/${kebab(e.name)}/${pascal(e.name)}Table.tsx`, tableComponent(e), 'frontend');
    }
    if (hasAuth) {
      add(
        'app/login/page.tsx',
        ['// app/login/page.tsx — Frontend Agent', 'import { SignInForm } from "@/components/auth";', '', 'export default function Login() {', `  return <SignInForm title="Sign in to ${plan.name}" providers={${JSON.stringify(plan.requirements.coreFeatures.some((f) => f.id === 'social_login') ? ['email', 'google'] : ['email'])}} />;`, '}', ''].join('\n'),
        'frontend'
      );
    }
  }

  if (mode !== 'frontend') {
    add(
      'server/index.ts',
      [
        '// server/index.ts — Backend Agent',
        'import express from "express";',
        ...plan.dev.modules.filter((m) => m !== 'jobs' && m !== 'notifications').map((m) => `import * as ${camel(m)} from "./routes/${m}";`),
        '',
        'const app = express();',
        'app.use(express.json());',
        ...plan.dev.modules.filter((m) => m !== 'jobs' && m !== 'notifications').map((m) => `app.use(${camel(m)}.router);`),
        '',
        'app.listen(process.env.API_PORT ?? 4000);',
        '',
      ].join('\n'),
      'backend'
    );
    if (hasAuth) {
      add(
        'lib/auth.ts',
        [
          '// lib/auth.ts — Backend Agent',
          'import { SignJWT, jwtVerify } from "jose";',
          '',
          'const secret = new TextEncoder().encode(process.env.JWT_SECRET);',
          '',
          'export async function issue(user) {',
          '  return new SignJWT({ sub: user.id, role: user.role }).setExpirationTime("7d").sign(secret);',
          '}',
          '',
          'export async function verify(token) {',
          '  const { payload } = await jwtVerify(token, secret);',
          '  return payload;',
          '}',
          '',
        ].join('\n'),
        'backend'
      );
    }
    for (const m of plan.dev.modules.filter((x) => x !== 'jobs' && x !== 'notifications' && x !== 'user')) {
      add(`server/routes/${m}.ts`, routeModule(m, plan.dev.endpoints, hasAuth), 'backend');
    }
  }

  for (const e of entities.slice(0, 3)) {
    add(
      `tests/${kebab(e.name)}.test.ts`,
      [
        `// tests/${kebab(e.name)}.test.ts — Validation`,
        'import { describe, expect, it } from "vitest";',
        'import { request } from "./helpers";',
        '',
        `describe("${e.name}", () => {`,
        `  it("lists ${e.name.toLowerCase()}", async () => {`,
        `    const res = await request.get("/api/${kebab(e.name)}");`,
        '    expect(res.status).toBe(200);',
        '  });',
        '',
        `  it("creates a ${singular(e.name).toLowerCase()}", async () => {`,
        `    const res = await request.post("/api/${kebab(e.name)}").send({ name: "Test" });`,
        '    expect(res.status).toBe(201);',
        '  });',
        '});',
        '',
      ].join('\n'),
      'validation'
    );
  }

  const agents = [
    { id: 'frontend', title: 'Frontend Agent', sub: 'Generating interface…', done: 'Interface generated' },
    { id: 'backend', title: 'Backend Agent', sub: 'Building API…', done: 'API built' },
    { id: 'database', title: 'Database', sub: 'Creating schema…', done: 'Schema migrated' },
    { id: 'validation', title: 'Validation', sub: 'Tests · types · a11y', done: 'Tests · types · a11y' },
  ].filter((a) => files.some((f) => f.agent === a.id));

  return {
    plan,
    prompt,
    mode,
    canvas,
    slug,
    typeLabel: (PRODUCT_TYPES[plan.type] || PRODUCT_TYPES.OTHER).label,
    files,
    env: envFor(plan),
    services: servicesFor(plan, mode),
    agents,
  };
}
