"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { ArrowLeft, ExternalLink, Github, Lock, Unplug } from "lucide-react";
import { toast } from "sonner";

import { useConfirm } from "@/shared/components/ui/confirm-dialog";
import { EmptyState } from "@/shared/components/ui/empty-state";
import { friendlyError } from "@/shared/lib/friendly-error";
import { finishConnecting, startConnecting, useGithub, useGithubMutations, type Choice, type GithubSettings } from "../api";

const button = "orion-add-widget inline-flex h-9 items-center gap-2 rounded-lg px-4 text-xs font-semibold disabled:opacity-60";
const quiet = "orion-glass-control inline-flex h-9 items-center gap-2 rounded-lg px-4 text-xs text-foreground disabled:opacity-60";
const failed = (error: unknown) => toast.error(friendlyError(error));

function ConnectButton({ label }: { label: string }) {
  const [busy, setBusy] = useState(false);
  return (
    <button type="button" disabled={busy} className={button} onClick={() => { setBusy(true); startConnecting().catch((error: unknown) => { setBusy(false); failed(error); }); }}>
      <Github className="h-4 w-4" />{busy ? "Opening GitHub…" : label}
    </button>
  );
}

/** Which repositories people may report to (and the board each uses), and which Nova may read. */
function Repositories({ data }: { data: GithubSettings }) {
  const { choose } = useGithubMutations();
  const [chosen, setChosen] = useState<Map<number, number | null>>(() => new Map((data.chosen ?? []).map((c) => [c.id, c.board])));
  const [first, setFirst] = useState<number | null>(data.chosen?.[0]?.id ?? null);
  const [readable, setReadable] = useState<Set<number>>(() => new Set(data.readable));
  const repositories = data.repositories ?? [];
  const main = first !== null && chosen.has(first) ? first : ([...chosen.keys()][0] ?? null);
  const set = (change: (map: Map<number, number | null>) => void) => setChosen((current) => { const next = new Map(current); change(next); return next; });

  function save() {
    const rows = [...chosen].map(([id, board]) => ({ id, board })).sort((a, b) => Number(b.id === main) - Number(a.id === main));
    choose.mutate({ repositories: rows, readable: [...readable] }, { onSuccess: () => toast.success("Repositories saved"), onError: failed });
  }

  return (
    <section className="orion-panel p-4">
      <h2 className="text-sm font-semibold text-foreground">Choose repositories</h2>
      <dl className="mt-1 grid max-w-prose gap-1 text-xs text-muted-foreground">
        <div><dt className="inline font-medium text-foreground">Report bugs: </dt><dd className="inline">everyone who can create tasks can send a bug there, even without a GitHub account.</dd></div>
        <div><dt className="inline font-medium text-foreground">Nova can read: </dt><dd className="inline">anyone in your company can ask Nova about its code, issues, pull requests and board, and what Nova reads is sent to Google’s AI to answer. Leave it off for code not everyone should see.</dd></div>
        <div><dt className="inline font-medium text-foreground">Either one: </dt><dd className="inline">its commits, branches, pull requests and issues show on the <Link href="/github" className="text-primary hover:underline">GitHub page</Link> for everyone who can see tasks.</dd></div>
      </dl>
      {data.boards_error ? <p role="status" className="mt-3 rounded-lg border border-amber-500/25 bg-amber-500/10 px-3 py-2 text-xs text-foreground">{data.boards_error}.</p> : null}
      {repositories.length ? (
        <ul className="mt-3 divide-y divide-border">
          {repositories.map((repo) => {
            const on = chosen.has(repo.id);
            return (
              <li key={repo.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 py-2.5 text-sm">
                <span className="flex min-w-0 flex-1 basis-56 items-center gap-2.5 text-foreground">
                  <span className="truncate">{repo.name}</span>
                  {repo.private ? <Lock className="h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-label="Private" /> : <span className="shrink-0 rounded border border-amber-500/25 bg-amber-500/10 px-1.5 text-xs text-amber-500">Public</span>}
                </span>
                <label className="flex min-h-8 items-center gap-2 text-xs text-foreground"><input type="checkbox" aria-label={`Report bugs to ${repo.name}`} checked={on} onChange={() => set((map) => { if (!map.delete(repo.id)) map.set(repo.id, null); })} className="h-4 w-4 accent-primary" />Report bugs</label>
                <label className="flex min-h-8 items-center gap-2 text-xs text-foreground"><input type="checkbox" aria-label={`Nova can read ${repo.name}`} checked={readable.has(repo.id)} onChange={() => setReadable((now) => { const next = new Set(now); if (!next.delete(repo.id)) next.add(repo.id); return next; })} className="h-4 w-4 accent-primary" />Nova can read</label>
                {on && data.boards?.length ? (
                  <select aria-label={`Board for ${repo.name}`} value={chosen.get(repo.id) ?? ""} onChange={(e) => set((map) => map.set(repo.id, Number(e.target.value) || null))} className="orion-glass-control h-8 rounded-lg px-2 text-xs">
                    <option value="">No board</option>{data.boards.map((b) => <option key={b.number} value={b.number}>{b.title}</option>)}
                  </select>
                ) : null}
                {on && chosen.size > 1 ? <label className="flex items-center gap-1.5 text-xs text-muted-foreground"><input type="radio" name="main-repository" checked={main === repo.id} onChange={() => setFirst(repo.id)} className="accent-primary" />Suggest first</label> : null}
              </li>
            );
          })}
        </ul>
      ) : <p className="mt-3 text-sm text-foreground">ORION can&apos;t write to any repository in {data.account}. Give the app access on GitHub, then connect again.</p>}
      <footer className="mt-4 flex flex-wrap items-center gap-2">
        <button type="button" disabled={choose.isPending} onClick={save} className={button}>{choose.isPending ? "Saving…" : "Save repositories"}</button>
        {data.install_url ? <a href={data.install_url} target="_blank" rel="noreferrer" className={quiet}>Change access on GitHub<ExternalLink className="h-3.5 w-3.5" /></a> : null}
      </footer>
    </section>
  );
}

export function GithubSettingsPage() {
  const router = useRouter();
  const params = useSearchParams();
  const returning = Boolean(params.get("code") || params.get("error"));
  const { data, isLoading, isError, error, refetch } = useGithub();
  const { pick, disconnect, refreshSettings } = useGithubMutations();
  const confirm = useConfirm();
  const [choices, setChoices] = useState<Choice[] | null>(null);
  const [busy, setBusy] = useState(returning);
  const ran = useRef(false);

  // Back from GitHub with a one-time code.
  useEffect(() => {
    if (!returning || ran.current) return;
    ran.current = true;
    const code = params.get("code");
    const state = params.get("state");
    router.replace("/connectors/github");
    if (!code || !state) {
      toast.error("GitHub wasn't connected");
      queueMicrotask(() => setBusy(false));
      return;
    }
    finishConnecting(code, state)
      .then(async (done) => {
        if (done.connected) toast.success("GitHub connected");
        else setChoices(done.choices);
        await refreshSettings();
      })
      .catch(failed)
      .finally(() => setBusy(false));
  }, [returning, params, router, refreshSettings]);

  async function onDisconnect() {
    if (!(await confirm({ title: "Disconnect GitHub?", description: "Issues already made stay on GitHub, but stop updating. You can connect again any time.", confirmLabel: "Disconnect" }))) return;
    disconnect.mutate(undefined, { onSuccess: () => toast.success("GitHub disconnected"), onError: failed });
  }

  return (
    <div className="space-y-4">
      <Link href="/connectors" className="flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground"><ArrowLeft className="h-3.5 w-3.5" />Connectors</Link>
      <header><h1 className="text-xl font-semibold tracking-tight text-foreground">GitHub</h1>
        <p className="mt-0.5 max-w-prose text-xs text-muted-foreground">Bugs reported in ORION become GitHub issues, and Nova can answer questions about the repositories you open to it.</p></header>

      {isLoading || busy ? <div className="orion-panel h-40 animate-pulse" aria-busy="true" aria-label="Connecting" />
        : isError || !data ? <div role="alert" className="orion-panel p-6 text-center text-sm text-muted-foreground">{friendlyError(error)} <button type="button" onClick={() => refetch()} className="text-primary">Try again</button></div>
        : !data.configured ? <EmptyState icon={Github} title="GitHub isn't set up on this server yet" description="Whoever runs this server needs to create ORION's GitHub App once and add its keys. The steps are in docs/GITHUB_SETUP.md." />
        : choices ? (
          <section className="orion-panel p-5">
            {choices.length ? (
              <><h2 className="text-sm font-semibold text-foreground">Which account should ORION use?</h2>
                <ul className="mt-3 space-y-2">{choices.map((c) => <li key={c.account}><button type="button" disabled={pick.isPending} onClick={() => pick.mutate(c.choice, { onSuccess: () => { setChoices(null); toast.success("GitHub connected"); }, onError: failed })} className="orion-glass-control flex w-full items-center justify-between rounded-lg px-4 py-3 text-left text-sm text-foreground"><span>{c.account}</span><span className="text-xs text-muted-foreground">{c.repositories} {c.repositories === 1 ? "repository" : "repositories"}</span></button></li>)}</ul></>
            ) : (
              <><h2 className="text-sm font-semibold text-foreground">One more step: install the app</h2>
                <p className="mt-1 max-w-prose text-sm text-muted-foreground">You&apos;re signed in to GitHub, but ORION&apos;s app isn&apos;t installed on any account you can use. Install it, choose the repositories it may use, then connect again.</p>
                <div className="mt-4 flex flex-wrap gap-2"><a href={data.install_url} target="_blank" rel="noreferrer" className={button}>Install on GitHub<ExternalLink className="h-3.5 w-3.5" /></a><ConnectButton label="I've installed it" /></div></>
            )}
          </section>
        ) : !data.connected ? (
          <section className="orion-panel p-5"><h2 className="text-sm font-semibold text-foreground">Connect your GitHub account</h2>
            <p className="mt-1 max-w-prose text-sm text-muted-foreground">You&apos;ll sign in on GitHub. ORION only sees repositories you can already write to, and never stores your GitHub password or personal token.</p>
            <div className="mt-4 flex flex-wrap gap-2"><ConnectButton label="Connect GitHub" /><a href={data.install_url} target="_blank" rel="noreferrer" className={quiet}>Install the app first<ExternalLink className="h-3.5 w-3.5" /></a></div></section>
        ) : (
          <>
            <section className="orion-panel flex flex-wrap items-center justify-between gap-3 p-4">
              <p className="flex items-center gap-2.5 text-sm text-foreground"><Github className="h-5 w-5" aria-hidden="true" /><span>Connected to <b className="font-semibold">{data.account}</b><span className="block text-xs text-muted-foreground">{data.account_type === "Organization" ? "Organization" : "Personal account"}</span></span></p>
              <div className="flex gap-2"><ConnectButton label="Update access" /><button type="button" onClick={onDisconnect} className={quiet}><Unplug className="h-3.5 w-3.5" />Disconnect</button></div>
            </section>
            <Repositories key={JSON.stringify([data.account, data.chosen, data.readable, data.repositories?.length])} data={data} />
          </>
        )}
    </div>
  );
}
