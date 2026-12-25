"use client";

import { SkeletonCard } from "@/shared/components/ui/skeleton";
import { useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  CheckCircle2,
  ChevronRight,
  Database,
  Loader2,
  LogIn,
  Plug,
  Plus,
  RefreshCw,
  Table2,
  Trash2,
  XCircle,
} from "lucide-react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";

import { cn } from "@/shared/lib/utils";
import { dataBeltHref } from "../../constants/sections";
import { createDataSource, deleteDataSource, discoverSchema, testDataSource, uploadCsv } from "../../api";
import { beltKeys, formatDateTime, useBackendSession, useDataSources } from "../../hooks";
import type { ConnectorType, DataSource, SchemaColumn } from "../../types";
import { useConfirm } from "@/shared/components/ui/confirm-dialog";
import { EmptyState, type EmptyStateAction } from "@/shared/components/ui/empty-state";
import { friendlyError } from "@/shared/lib/friendly-error";

/**
 * The registry of systems this workspace reads from — the real one, served
 * by `/api/v1/sources`. Registering, testing and inspecting a source all go
 * through the API, so what is listed here is exactly what the ingestion
 * workers will see.
 */

const connectorMeta: Record<ConnectorType, { label: string; hint: string; tone: string }> = {
  API: { label: "REST API", hint: "A JSON endpoint — paste an API key", tone: "#a78bfa" },
  HTTP: { label: "HTTP CSV", hint: "Any CSV at a public URL — no credentials", tone: "#22c55e" },
  KAGGLE: { label: "Kaggle", hint: "A published dataset, via an API token", tone: "#38bdf8" },
  CSV: { label: "CSV file", hint: "A file already on the server", tone: "#ec4899" },
  POSTGRES: { label: "PostgreSQL", hint: "A table in a live database", tone: "#3b82f6" },
  S3: { label: "S3", hint: "An object in a bucket", tone: "#f97316" },
};

/** The config keys each connector needs, so the form can ask for them. */
const configFields: Record<ConnectorType, { key: string; label: string; placeholder: string }[]> = {
  API: [
    { key: "url", label: "Endpoint URL", placeholder: "https://api.data.gov/…/records" },
    { key: "records_path", label: "Path to the records (optional)", placeholder: "results  ·  response.docs  ·  1" },
    { key: "columns", label: "Fields (optional, comma separated)", placeholder: "country.value,date,value" },
    { key: "page_param", label: "Page parameter (optional)", placeholder: "page" },
    { key: "page_size_param", label: "Page-size parameter (optional)", placeholder: "per_page" },
  ],
  HTTP: [
    { key: "url", label: "CSV URL", placeholder: "https://example.com/sales.csv" },
    { key: "columns", label: "Columns (optional, comma separated)", placeholder: "City,Quantity,Total" },
  ],
  KAGGLE: [
    { key: "dataset", label: "Dataset", placeholder: "owner/dataset-slug" },
    { key: "file", label: "File inside the archive (optional)", placeholder: "data.csv" },
    { key: "columns", label: "Columns (optional, comma separated)", placeholder: "City,Quantity" },
  ],
  // A CSV is uploaded (stored in this workspace); the server never reads a path you type.
  CSV: [],
  POSTGRES: [
    { key: "host", label: "Host", placeholder: "db.internal" },
    { key: "database", label: "Database", placeholder: "crm" },
    { key: "user", label: "User", placeholder: "readonly" },
    { key: "table", label: "Table", placeholder: "public.orders" },
  ],
  S3: [
    { key: "bucket", label: "Bucket", placeholder: "orion-lakehouse" },
    { key: "key", label: "Key", placeholder: "raw/orders.csv" },
    { key: "access_key", label: "Access key", placeholder: "AKIA…" },
  ],
};

const needsCredential: ConnectorType[] = ["KAGGLE", "POSTGRES", "S3", "API"];

/** Where an API expects its key. Every publisher picked differently. */
const AUTH_TYPES = [
  { id: "none", label: "No key needed", hint: "Open endpoint" },
  { id: "query", label: "Query parameter", hint: "?api_key=… — data.gov, NASA" },
  { id: "header", label: "Custom header", hint: "X-API-Key: … — many SaaS APIs" },
  { id: "bearer", label: "Bearer token", hint: "Authorization: Bearer …" },
];

/** One-click starting points against real, open endpoints. */
const API_PRESETS = [
  {
    label: "World Bank — GDP by country",
    config: {
      url: "https://api.worldbank.org/v2/country/all/indicator/NY.GDP.MKTP.CD",
      records_path: "1",
      columns: "country.value,countryiso3code,date,value",
      page_param: "page",
      page_size_param: "per_page",
    },
    params: { format: "json", date: "2022" },
    auth: "none",
  },
  {
    label: "data.gov — needs your api.data.gov key",
    config: { url: "https://api.nasa.gov/planetary/apod", records_path: "" },
    params: { start_date: "2024-01-01", end_date: "2024-01-07" },
    auth: "query",
    authName: "api_key",
  },
];

export function DataSourcesWorkspace() {
  const confirm = useConfirm();
  const { hydrated, signedIn } = useBackendSession();
  const sources = useDataSources();
  const client = useQueryClient();

  const [formOpen, setFormOpen] = useState(false);
  const [schemaFor, setSchemaFor] = useState<{ id: string; columns: SchemaColumn[] } | null>(null);

  const test = useMutation({
    mutationFn: testDataSource,
    onSuccess: (result) => {
      if (result.ok) toast.success("Connection ok", { description: result.message });
      else toast.error("Connection failed", { description: result.message });
      void client.invalidateQueries({ queryKey: beltKeys.sources });
    },
    onError: (error: Error) => toast.error("Could not test", { description: error.message }),
  });

  const schema = useMutation({
    mutationFn: discoverSchema,
    onError: (error: Error) => toast.error("Could not read the schema", { description: error.message }),
  });

  const remove = useMutation({
    mutationFn: deleteDataSource,
    onSuccess: () => {
      toast.success("Data source removed");
      void client.invalidateQueries({ queryKey: beltKeys.sources });
    },
    onError: (error: Error) => toast.error("Could not remove", { description: error.message }),
  });

  if (!hydrated) return <Shell><SkeletonCard className="min-h-[300px] flex-1" lines={6} /></Shell>;

  if (!signedIn) {
    return (
      <Shell>
        <Centered
          icon={LogIn}
          title="Sign in to manage data sources"
          body="Sources are stored in your workspace on the Data Belt API."
          action={
            <Link
              href="/login"
              className="orion-add-widget flex h-9 items-center gap-2 rounded-lg px-3.5 text-sm font-semibold"
            >
              Sign in
            </Link>
          }
        />
      </Shell>
    );
  }

  if (sources.isError) {
    return (
      <Shell>
        <Centered icon={AlertTriangle} title="Could not load data sources" body={friendlyError(sources.error)} />
      </Shell>
    );
  }

  const items = sources.data?.items ?? [];

  return (
    <Shell
      action={
        <button
          type="button"
          onClick={() => setFormOpen((open) => !open)}
          className="orion-add-widget flex h-9 items-center gap-2 rounded-lg px-3.5 text-sm font-semibold"
        >
          <Plus className="h-4 w-4" />
          {formOpen ? "Close" : "New source"}
        </button>
      }
    >
      {formOpen ? (
        <NewSourceForm
          onDone={() => {
            setFormOpen(false);
            void client.invalidateQueries({ queryKey: beltKeys.sources });
          }}
        />
      ) : null}

      {sources.isPending ? (
        <SkeletonCard className="min-h-[300px] flex-1" lines={6} />
      ) : items.length === 0 ? (
        <Centered
          icon={Database}
          title="No data sources yet"
          body="Register one to start. An HTTP source needs nothing but a public CSV URL, which is the fastest way to see the belt working."
          action={formOpen ? undefined : { label: "New source", onClick: () => setFormOpen(true) }}
        />
      ) : (
        <div className="orion-panel overflow-x-auto">
          <table className="w-full min-w-[720px] text-left">
            <thead>
              <tr className="text-xs uppercase tracking-wider text-muted-foreground">
                <th className="px-3 py-2 font-medium">Name</th>
                <th className="px-3 py-2 font-medium">Type</th>
                <th className="px-3 py-2 font-medium">Last test</th>
                <th className="px-3 py-2 font-medium">Detail</th>
                <th className="px-3 py-2 text-right font-medium">Actions</th>
              </tr>
            </thead>
            <tbody>
              {items.map((source) => (
                <SourceRow
                  key={source.id}
                  source={source}
                  busy={
                    (test.isPending && test.variables === source.id) ||
                    (schema.isPending && schema.variables === source.id) ||
                    (remove.isPending && remove.variables === source.id)
                  }
                  onTest={() => test.mutate(source.id)}
                  onSchema={() =>
                    schema.mutate(source.id, {
                      onSuccess: (result) =>
                        setSchemaFor({ id: source.id, columns: result.columns }),
                    })
                  }
                  onDelete={async () => {
                    if (await confirm({ title: `Remove ${source.name}?`, description: "Pipelines that read from it stop getting new data.", confirmLabel: "Remove source" })) remove.mutate(source.id);
                  }}
                />
              ))}
            </tbody>
          </table>
        </div>
      )}

      {schemaFor ? (
        <SchemaSheet
          columns={schemaFor.columns}
          name={items.find((item) => item.id === schemaFor.id)?.name ?? "Source"}
          onClose={() => setSchemaFor(null)}
        />
      ) : null}
    </Shell>
  );
}

/* ── pieces ──────────────────────────────────────────────────────────── */

function Shell({ children, action }: { children: React.ReactNode; action?: React.ReactNode }) {
  return (
    <div className="flex min-h-full flex-col gap-3">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <nav className="flex items-center gap-1 text-xs text-muted-foreground">
            <Link href={dataBeltHref("overview")} className="hover:text-foreground">
              Data Belt
            </Link>
            <ChevronRight className="h-3 w-3" />
            <span className="text-foreground">Data Sources</span>
          </nav>
          <h1 className="mt-0.5 text-[22px] font-semibold leading-tight tracking-tight text-foreground">
            Data Sources
          </h1>
          <p className="mt-0.5 max-w-2xl text-xs text-muted-foreground">
            Systems this workspace reads from. Test a connection or read its schema without leaving
            the page.
          </p>
        </div>
        {action}
      </header>
      {children}
    </div>
  );
}

function Centered({
  icon: Icon,
  title,
  body,
  action,
}: {
  icon: typeof Database;
  title: string;
  body: string;
  action?: EmptyStateAction | React.ReactNode;
}) {
  return <EmptyState icon={Icon} title={title} description={body} action={action} />;
}

function SourceRow({
  source,
  busy,
  onTest,
  onSchema,
  onDelete,
}: {
  source: DataSource;
  busy: boolean;
  onTest: () => void;
  onSchema: () => void;
  onDelete: () => void;
}) {
  const meta = connectorMeta[source.connector_type];
  const target =
    (source.config.url as string) ??
    (source.config.dataset as string) ??
    (source.config.file_path as string) ??
    (source.config.table as string) ??
    (source.config.key as string) ??
    "";

  return (
    <tr className="border-t border-border text-xs">
      <td className="px-3 py-2">
        <span className="font-medium text-foreground">{source.name}</span>
        {target ? (
          <span className="block max-w-[280px] truncate font-mono text-xs text-muted-foreground">
            {target}
          </span>
        ) : null}
      </td>
      <td className="px-3 py-2">
        <span
          className="tone-text inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium"
          style={{ backgroundColor: `${meta.tone}1f`, ["--tone" as string]: meta.tone }}
        >
          <Plug className="h-2.5 w-2.5" />
          {meta.label}
        </span>
      </td>
      <td className="px-3 py-2 text-muted-foreground">
        {source.last_test_at ? (
          <span className="inline-flex items-center gap-1">
            {source.last_test_ok ? (
              <CheckCircle2 className="h-3 w-3 text-success" />
            ) : (
              <XCircle className="h-3 w-3 text-destructive" />
            )}
            {formatDateTime(source.last_test_at)}
          </span>
        ) : (
          "Never tested"
        )}
      </td>
      <td
        className="max-w-[240px] truncate px-3 py-2 text-muted-foreground"
        title={source.last_test_message ?? ""}
      >
        {source.last_test_message ?? "—"}
      </td>
      <td className="px-3 py-2">
        <div className="flex items-center justify-end gap-1">
          {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin text-muted-foreground" /> : null}
          <button
            type="button"
            onClick={onTest}
            title="Test connection"
            className="grid h-7 w-7 place-items-center rounded-md text-muted-foreground transition hover:bg-foreground/[0.08] hover:text-foreground"
          >
            <RefreshCw className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={onSchema}
            title="Discover schema"
            className="grid h-7 w-7 place-items-center rounded-md text-muted-foreground transition hover:bg-foreground/[0.08] hover:text-foreground"
          >
            <Table2 className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={onDelete}
            title="Remove source"
            className="grid h-7 w-7 place-items-center rounded-md text-muted-foreground transition hover:bg-destructive/10 hover:text-destructive"
          >
            <Trash2 className="h-3.5 w-3.5" />
          </button>
        </div>
      </td>
    </tr>
  );
}

function NewSourceForm({ onDone }: { onDone: () => void }) {
  const [type, setType] = useState<ConnectorType>("API");
  const [name, setName] = useState("");
  const [values, setValues] = useState<Record<string, string>>({});
  const [credential, setCredential] = useState("");
  const [authType, setAuthType] = useState("none");
  const [authName, setAuthName] = useState("api_key");
  /** Extra query parameters, as `key=value` lines. */
  const [paramText, setParamText] = useState("");

  const create = useMutation({
    mutationFn: createDataSource,
    onSuccess: () => {
      toast.success("Data source registered");
      onDone();
    },
    onError: (error: Error) => toast.error("Could not register", { description: error.message }),
  });

  const fields = configFields[type];

  function applyPreset(preset: (typeof API_PRESETS)[number]) {
    setValues(preset.config as Record<string, string>);
    setAuthType(preset.auth);
    if (preset.authName) setAuthName(preset.authName);
    setParamText(
      Object.entries(preset.params ?? {})
        .map(([key, value]) => `${key}=${value}`)
        .join("\n"),
    );
    if (!name.trim()) setName(preset.label.split("—")[0].trim());
  }

  function submit(event: React.FormEvent) {
    event.preventDefault();
    const config: Record<string, unknown> = {};
    for (const field of fields) {
      const value = values[field.key]?.trim();
      if (!value) continue;
      // `columns` is the one list-valued key the connectors take.
      config[field.key] = field.key === "columns" ? value.split(",").map((c) => c.trim()) : value;
    }

    // A typo like "ttps://" used to be saved and only fail later (BUG-003).
    const url = typeof config.url === "string" ? config.url : null;
    if (url !== null && !/^https?:\/\/[^\s/]+/i.test(url)) {
      toast.error("Check the URL", { description: "It must start with http:// or https://, followed by a host name." });
      return;
    }

    if (type === "CSV") {
      // The upload stores the file and returns its path; the connector needs it in config.
      const filePath = values.file_path?.trim();
      if (!filePath) {
        toast.error("Choose a CSV file first");
        return;
      }
      config.file_path = filePath;
    }

    if (type === "API") {
      config.auth_type = authType;
      if (authType === "header" || authType === "query") config.auth_name = authName.trim();
      const params: Record<string, string> = {};
      for (const line of paramText.split("\n")) {
        const [key, ...rest] = line.split("=");
        if (key.trim() && rest.length > 0) params[key.trim()] = rest.join("=").trim();
      }
      if (Object.keys(params).length > 0) config.params = params;
    }

    create.mutate({
      name: name.trim(),
      connector_type: type,
      config,
      credential: credential.trim() || null,
    });
  }

  return (
    <form onSubmit={submit} className="orion-panel flex flex-col gap-3 p-3">
      <div className="flex flex-wrap gap-1.5">
        {(Object.keys(connectorMeta) as ConnectorType[]).map((option) => (
          <button
            key={option}
            type="button"
            onClick={() => {
              setType(option);
              setValues({});
            }}
            className={cn(
              "rounded-lg border px-2.5 py-1.5 text-left text-xs transition",
              option === type
                ? "border-primary/60 bg-primary/10 text-foreground"
                : "border-border text-muted-foreground hover:text-foreground",
            )}
          >
            <span className="block font-medium">{connectorMeta[option].label}</span>
            <span className="block text-xs text-muted-foreground">
              {connectorMeta[option].hint}
            </span>
          </button>
        ))}
      </div>

      {type === "API" ? (
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-xs font-semibold uppercase tracking-[.12em] text-muted-foreground">
            Start from
          </span>
          {API_PRESETS.map((preset) => (
            <button
              key={preset.label}
              type="button"
              onClick={() => applyPreset(preset)}
              className="rounded-md border border-dashed border-border px-2 py-1 text-xs text-muted-foreground transition hover:border-primary hover:text-primary"
            >
              {preset.label}
            </button>
          ))}
        </div>
      ) : null}

      <label className="flex flex-col gap-1">
        <span className="text-xs font-semibold uppercase tracking-[.12em] text-muted-foreground">
          Name
        </span>
        <input
          required
          value={name}
          onChange={(event) => setName(event.target.value)}
          placeholder="Supermarket sales"
          className="orion-glass-control h-8 rounded-lg px-2.5 text-sm text-foreground outline-none"
        />
      </label>

      <div className="grid gap-3 sm:grid-cols-2">
        {fields.map((field) => (
          <label key={field.key} className="flex flex-col gap-1">
            <span className="text-xs font-semibold uppercase tracking-[.12em] text-muted-foreground">
              {field.label}
            </span>
            <input
              value={values[field.key] ?? ""}
              onChange={(event) =>
                setValues((current) => ({ ...current, [field.key]: event.target.value }))
              }
              placeholder={field.placeholder}
              className="orion-glass-control h-8 rounded-lg px-2.5 text-sm text-foreground outline-none"
            />
          </label>
        ))}

        {type === "CSV" ? (
          <label className="flex flex-col gap-1 sm:col-span-2">
            <span className="text-xs font-semibold uppercase tracking-[.12em] text-muted-foreground">CSV file (up to 50 MB)</span>
            <input
              type="file"
              accept=".csv,text/csv"
              aria-label="CSV file"
              onChange={async (event) => {
                const file = event.target.files?.[0];
                if (!file) return;
                try {
                  const up = await uploadCsv(file);
                  setValues((current) => ({ ...current, file_path: up.file_path }));
                  toast.success(`Uploaded ${file.name}`);
                } catch (error) {
                  toast.error("Upload failed", { description: (error as Error).message });
                }
              }}
              className="text-sm text-foreground file:mr-2 file:rounded-md file:border-0 file:bg-primary/15 file:px-2 file:py-1 file:text-primary"
            />
            {values.file_path ? <span className="text-xs text-muted-foreground">Stored as {values.file_path}</span> : null}
          </label>
        ) : null}

        {type === "API" ? (
          <>
            <label className="flex flex-col gap-1">
              <span className="text-xs font-semibold uppercase tracking-[.12em] text-muted-foreground">
                Where does the key go?
              </span>
              <select
                value={authType}
                onChange={(event) => setAuthType(event.target.value)}
                className="orion-glass-control h-8 rounded-lg px-2.5 text-sm text-foreground outline-none"
              >
                {AUTH_TYPES.map((option) => (
                  <option key={option.id} value={option.id}>
                    {option.label} — {option.hint}
                  </option>
                ))}
              </select>
            </label>

            {authType === "header" || authType === "query" ? (
              <label className="flex flex-col gap-1">
                <span className="text-xs font-semibold uppercase tracking-[.12em] text-muted-foreground">
                  {authType === "header" ? "Header name" : "Parameter name"}
                </span>
                <input
                  value={authName}
                  onChange={(event) => setAuthName(event.target.value)}
                  placeholder={authType === "header" ? "X-API-Key" : "api_key"}
                  className="orion-glass-control h-8 rounded-lg px-2.5 text-sm text-foreground outline-none"
                />
              </label>
            ) : null}

            <label className="flex flex-col gap-1 sm:col-span-2">
              <span className="text-xs font-semibold uppercase tracking-[.12em] text-muted-foreground">
                Extra query parameters — one `key=value` per line
              </span>
              <textarea
                rows={3}
                value={paramText}
                onChange={(event) => setParamText(event.target.value)}
                placeholder={"format=json\ndate=2022"}
                className="orion-glass-control rounded-lg px-2.5 py-2 font-mono text-xs text-foreground outline-none"
              />
            </label>
          </>
        ) : null}

        {needsCredential.includes(type) && !(type === "API" && authType === "none") ? (
          <label className="flex flex-col gap-1">
            <span className="text-xs font-semibold uppercase tracking-[.12em] text-muted-foreground">
              {type === "KAGGLE"
                ? "Kaggle API key"
                : type === "API"
                  ? "API key"
                  : "Password / secret key"}
            </span>
            <input
              type="password"
              value={credential}
              onChange={(event) => setCredential(event.target.value)}
              placeholder="Stored encrypted; never returned by the API"
              className="orion-glass-control h-8 rounded-lg px-2.5 text-sm text-foreground outline-none"
            />
          </label>
        ) : null}
      </div>

      <div className="flex items-center gap-2">
        <button
          type="submit"
          disabled={create.isPending || !name.trim()}
          className="orion-add-widget flex h-8 items-center gap-2 rounded-lg px-3 text-sm font-semibold disabled:opacity-60"
        >
          {create.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
          Register source
        </button>
        <span className="text-xs text-muted-foreground">
          Credentials are encrypted at rest and never echoed back.
        </span>
      </div>
    </form>
  );
}

function SchemaSheet({
  columns,
  name,
  onClose,
}: {
  columns: SchemaColumn[];
  name: string;
  onClose: () => void;
}) {
  return (
    <div className="fixed inset-0 z-50 grid place-items-center p-4" role="dialog" aria-modal="true">
      <button
        type="button"
        aria-label="Close"
        onClick={onClose}
        className="absolute inset-0 bg-black/70 backdrop-blur-sm"
      />
      <div className="neon-panel relative z-10 w-full max-w-md rounded-2xl p-4">
        <p className="text-sm font-semibold text-foreground">{name}</p>
        <p className="mt-0.5 text-xs text-muted-foreground">
          {columns.length} column{columns.length === 1 ? "" : "s"}, read live from the source.
        </p>
        <ul className="mt-3 max-h-[50dvh] overflow-y-auto">
          {columns.map((column) => (
            <li
              key={column.name}
              className="flex items-center justify-between gap-3 border-b border-border py-1.5 text-xs last:border-0"
            >
              <span className="truncate font-mono text-foreground">{column.name}</span>
              <span className="shrink-0 text-muted-foreground">
                {column.data_type}
                {column.nullable ? " · nullable" : ""}
              </span>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
