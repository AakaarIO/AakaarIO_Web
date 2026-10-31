"use client";

import { useState } from "react";
import { Check, Copy, Loader2, Rocket, X } from "lucide-react";

import { cn } from "@/shared/lib/utils";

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
  pipelineName,
  onClose,
}: {
  pipelineName: string;
  onClose: () => void;
}) {
  const [access, setAccess] = useState<"view" | "edit">("view");
  const [copied, setCopied] = useState(false);
  const link = `https://app.orion.dev/data-belt/pipelines/customer-360?access=${access}`;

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
          <p className="mt-0.5 text-[11px] text-muted-foreground">{pipelineName}</p>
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

      <div className="mt-4 flex gap-1.5">
        {(["view", "edit"] as const).map((option) => (
          <button
            key={option}
            type="button"
            onClick={() => setAccess(option)}
            className={cn(
              "flex-1 rounded-lg border px-2.5 py-1.5 text-[11px] font-medium capitalize transition",
              access === option
                ? "border-primary/50 bg-primary/10 text-primary"
                : "border-border text-muted-foreground hover:text-foreground",
            )}
          >
            Can {option}
          </button>
        ))}
      </div>

      <div className="orion-glass-control mt-3 flex items-center gap-2 rounded-lg px-2.5 py-2">
        <input
          readOnly
          value={link}
          onFocus={(event) => event.currentTarget.select()}
          className="min-w-0 flex-1 truncate bg-transparent text-[11px] text-foreground outline-none"
        />
        <button
          type="button"
          onClick={copyLink}
          className={cn(
            "flex shrink-0 items-center gap-1 rounded-md px-2 py-1 text-[10px] font-semibold transition",
            copied
              ? "bg-success/15 text-success"
              : "bg-primary text-primary-foreground hover:brightness-110",
          )}
        >
          {copied ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
          {copied ? "Copied" : "Copy"}
        </button>
      </div>

      <p className="mt-3 text-[10px] text-muted-foreground">
        Anyone in your workspace with this link can {access === "edit" ? "edit" : "view"} the
        pipeline.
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
              <p className="mt-0.5 text-[11px] text-muted-foreground">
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
          <p className="mt-3 text-[12px] leading-relaxed text-muted-foreground">
            This replaces the currently active version with{" "}
            <span className="text-foreground">{version}</span> and applies to the next
            scheduled run. This cannot be undone from here.
          </p>
          <div className="mt-4 flex gap-2">
            <button
              type="button"
              onClick={onClose}
              className="h-9 flex-1 rounded-lg border border-border text-[12px] font-medium text-foreground transition hover:bg-foreground/[0.06]"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={deploy}
              className="flex h-9 flex-[1.3] items-center justify-center gap-1.5 rounded-lg bg-primary text-[12px] font-semibold text-primary-foreground transition hover:brightness-110"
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
          <p className="text-[12px] text-muted-foreground">Deploying {version}…</p>
        </div>
      ) : null}

      {step === "done" ? (
        <div className="flex flex-col items-center gap-3 py-4 text-center">
          <span className="grid h-11 w-11 place-items-center rounded-full bg-success/15 text-success">
            <Check className="h-5 w-5" />
          </span>
          <div>
            <p className="text-[13px] font-semibold text-foreground">Deployed successfully</p>
            <p className="mt-0.5 text-[11px] text-muted-foreground">
              {version} is now live for {pipelineName}.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="mt-1 h-9 w-full rounded-lg bg-primary text-[12px] font-semibold text-primary-foreground transition hover:brightness-110"
          >
            Done
          </button>
        </div>
      ) : null}
    </ModalShell>
  );
}
