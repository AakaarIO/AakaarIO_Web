"use client";

import { useState } from "react";
import { Check, Copy, Loader2, Rocket, X } from "lucide-react";

import { cn } from "@/shared/lib/utils";
import { dataBeltHref } from "../../constants/sections";

function ModalShell({
  onClose,
  children,
  labelledBy,
}: {
  onClose: () => void;
  children: React.ReactNode;
  labelledBy: string;
}) {
  return (
    <div
      className="fixed inset-0 z-50 grid place-items-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby={labelledBy}
    >
      <button
        type="button"
        aria-label="Close dialog"
        onClick={onClose}
        className="absolute inset-0 bg-black/70 backdrop-blur-sm"
      />
      <div className="neon-panel relative z-10 w-full max-w-sm rounded-2xl p-5">
        {children}
      </div>
    </div>
  );
}

/* ─────────────────────────────── share dialog ──────────────────────────── */

export function ShareDialog({
  pipelineId,
  pipelineName,
  onClose,
}: {
  pipelineId: string;
  pipelineName: string;
  onClose: () => void;
}) {
  const [copied, setCopied] = useState(false);
  // This pipeline's real address in this app. Access follows the viewer's own
  // workspace permissions — there is no separate per-link access to grant.
  const base = (process.env.NEXT_PUBLIC_BASE_PATH ?? "").replace(/\/$/, "");
  const link = `${typeof window === "undefined" ? "" : window.location.origin}${base}${dataBeltHref("pipelines")}/${pipelineId}`;

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard permission denied or unavailable — the link is still
      // selectable in the input, so the user can copy it by hand.
    }
  }

  return (
    <ModalShell onClose={onClose} labelledBy="share-dialog-title">
      <header className="flex items-start justify-between">
        <div>
          <h2 id="share-dialog-title" className="text-[14px] font-semibold text-foreground">
            Share pipeline
          </h2>
          <p className="mt-0.5 text-xs text-muted-foreground">{pipelineName}</p>
        </div>
        <button
          type="button"
          aria-label="Close"
          onClick={onClose}
          className="grid h-7 w-7 place-items-center rounded-md text-muted-foreground transition hover:bg-foreground/[0.08] hover:text-foreground"
        >
          <X className="h-4 w-4" />
        </button>
      </header>

      <div className="orion-glass-control mt-3 flex items-center gap-2 rounded-lg px-2.5 py-2">
        <input
          readOnly
          value={link}
          onFocus={(event) => event.currentTarget.select()}
          className="min-w-0 flex-1 truncate bg-transparent text-xs text-foreground outline-none"
        />
        <button
          type="button"
          onClick={copyLink}
          className={cn(
            "flex shrink-0 items-center gap-1 rounded-md px-2 py-1 text-xs font-semibold transition",
            copied
              ? "bg-success/15 text-success"
              : "bg-primary text-primary-foreground hover:brightness-110",
          )}
        >
          {copied ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
          {copied ? "Copied" : "Copy"}
        </button>
      </div>

      <p className="mt-3 text-xs text-muted-foreground">
        Opens this pipeline for people in your workspace. What they can do follows their own
        Data Belt permissions.
      </p>
    </ModalShell>
  );
}

/* ─────────────────────────────── deploy dialog ─────────────────────────── */

type DeployStep = "confirm" | "deploying" | "done";

export function DeployDialog({
  pipelineName,
  version,
  onClose,
  onDeployed,
}: {
  pipelineName: string;
  version: string;
  onClose: () => void;
  onDeployed: () => void;
}) {
  const [step, setStep] = useState<DeployStep>("confirm");

  function deploy() {
    setStep("deploying");
    window.setTimeout(() => {
      setStep("done");
      onDeployed();
    }, 1400);
  }

  return (
    <ModalShell onClose={onClose} labelledBy="deploy-dialog-title">
      {step === "confirm" ? (
        <>
          <header className="flex items-start justify-between">
            <div>
              <h2 id="deploy-dialog-title" className="text-[14px] font-semibold text-foreground">
                Deploy pipeline
              </h2>
              <p className="mt-0.5 text-xs text-muted-foreground">
                {pipelineName} · {version}
              </p>
            </div>
            <button
              type="button"
              aria-label="Close"
              onClick={onClose}
              className="grid h-7 w-7 place-items-center rounded-md text-muted-foreground transition hover:bg-foreground/[0.08] hover:text-foreground"
            >
              <X className="h-4 w-4" />
            </button>
          </header>
          <p className="mt-3 text-sm leading-relaxed text-muted-foreground">
            This marks the pipeline as live, runs it once now and shows you the output.
            It doesn’t repeat by itself yet: press <span className="text-foreground">Run</span> whenever you want fresh data.
          </p>
          <div className="mt-4 flex gap-2">
            <button
              type="button"
              onClick={onClose}
              className="h-9 flex-1 rounded-lg border border-border text-sm font-medium text-foreground transition hover:bg-foreground/[0.06]"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={deploy}
              className="flex h-9 flex-[1.3] items-center justify-center gap-1.5 rounded-lg bg-primary text-sm font-semibold text-primary-foreground transition hover:brightness-110"
            >
              <Rocket className="h-3.5 w-3.5" />
              Deploy
            </button>
          </div>
        </>
      ) : null}

      {step === "deploying" ? (
        <div className="flex flex-col items-center gap-3 py-6 text-center">
          <Loader2 className="h-8 w-8 animate-spin text-primary" />
          <p className="text-sm text-muted-foreground">Deploying {version}…</p>
        </div>
      ) : null}

      {step === "done" ? (
        <div className="flex flex-col items-center gap-3 py-4 text-center">
          <span className="grid h-11 w-11 place-items-center rounded-full bg-success/15 text-success">
            <Check className="h-5 w-5" />
          </span>
          <div>
            <p className="text-sm font-semibold text-foreground">Deployed successfully</p>
            <p className="mt-0.5 text-xs text-muted-foreground">
              {version} is now live for {pipelineName}.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="mt-1 h-9 w-full rounded-lg bg-primary text-sm font-semibold text-primary-foreground transition hover:brightness-110"
          >
            Done
          </button>
        </div>
      ) : null}
    </ModalShell>
  );
}
