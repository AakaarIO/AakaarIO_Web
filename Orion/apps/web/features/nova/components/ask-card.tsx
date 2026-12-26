"use client";

import { useState } from "react";
import { Send, Sparkles } from "lucide-react";

import { cn } from "@/shared/lib/utils";

/** "When is it due? (default: no due date)" as its question and its default. */
function parts(question: string) {
  const found = /^(.*?)\s*\(default:\s*(.*?)\)\s*$/.exec(question);
  return found ? { ask: found[1], fallback: found[2] } : { ask: question, fallback: "" };
}

/**
 * The questions Nova needs answered before it plans something, with ready
 * answers to press. Pressed answers go back as one reply, each next to its
 * question; anything left alone is Nova's to choose.
 */
export function AskCard({ questions, choices, disabled, onSend }: {
  questions: string[];
  /** Ready answers for each question, in the same order. */
  choices: string[][];
  disabled?: boolean;
  onSend: (reply: string) => void;
}) {
  const [picked, setPicked] = useState<Record<number, string>>({});
  const some = Object.keys(picked).length > 0;
  const reply = () =>
    questions.map((question, i) => `${parts(question).ask} ${picked[i] ?? "You choose"}`).join("\n");

  return (
    <div className="space-y-3 rounded-xl border border-primary/25 bg-primary/[0.04] p-3">
      {questions.map((question, i) => {
        const { ask, fallback } = parts(question);
        return (
          <fieldset key={question} className="min-w-0">
            <legend className="text-xs font-medium text-foreground">
              {ask}
              {fallback ? <span className="font-normal text-muted-foreground"> · left alone: {fallback}</span> : null}
            </legend>
            <div className="mt-1.5 flex flex-wrap gap-1.5">
              {(choices[i] ?? []).map((choice) => {
                const on = picked[i] === choice;
                return (
                  <button
                    key={choice}
                    type="button"
                    disabled={disabled}
                    aria-pressed={on}
                    onClick={() =>
                      setPicked((all) => {
                        const next = { ...all };
                        if (on) delete next[i];
                        else next[i] = choice;
                        return next;
                      })
                    }
                    className={cn(
                      "min-h-8 rounded-full border px-3 text-xs transition disabled:opacity-60",
                      on ? "border-primary bg-primary/15 font-semibold text-foreground" : "border-border text-foreground hover:border-primary/50",
                    )}
                  >
                    {choice}
                  </button>
                );
              })}
            </div>
          </fieldset>
        );
      })}
      <div className="flex flex-wrap items-center gap-2 border-t border-border pt-3">
        <button type="button" disabled={disabled || !some} onClick={() => onSend(reply())} className="orion-add-widget inline-flex h-9 items-center gap-1.5 rounded-lg px-4 text-xs font-semibold disabled:opacity-60">
          <Send className="h-3.5 w-3.5" aria-hidden="true" /> Send answers
        </button>
        <button type="button" disabled={disabled} onClick={() => onSend("You choose")} className="orion-glass-control inline-flex h-9 items-center gap-1.5 rounded-lg px-3 text-xs text-foreground disabled:opacity-60">
          <Sparkles className="h-3.5 w-3.5" aria-hidden="true" /> You choose for me
        </button>
        <span className="text-xs text-muted-foreground">Or type your own answer below.</span>
        {questions.length > 1 ? <span className="ml-auto text-xs tabular-nums text-muted-foreground">{Object.keys(picked).length} of {questions.length} answered</span> : null}
      </div>
    </div>
  );
}
