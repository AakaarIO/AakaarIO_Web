import { create } from "zustand";

import type { PlanState, PlanStep } from "./api";

/** The plan Nova is carrying out in this tab. The runner (nova-runner.tsx) lives in
 *  the dashboard shell, so it keeps going while it opens one page after another. */
export interface NovaRun {
  /** Nova's answer that holds the plan. */
  message: string;
  chat: string | null;
  steps: PlanStep[];
  state: PlanState;
  /** The step being done now. */
  current: number | null;
  /** Asked to stop: the step under way finishes, the rest don't run. */
  stopping: boolean;
}

interface RunState {
  run: NovaRun | null;
  start: (run: Pick<NovaRun, "message" | "chat" | "steps">) => void;
  patch: (change: Partial<NovaRun>) => void;
  setStep: (index: number, step: Partial<PlanStep>) => void;
  stop: () => void;
  close: () => void;
}

export const useNovaRun = create<RunState>((set) => ({
  run: null,
  start: ({ message, chat, steps }) => set({ run: { message, chat, steps, state: "running", current: null, stopping: false } }),
  patch: (change) => set((s) => (s.run ? { run: { ...s.run, ...change } } : s)),
  setStep: (index, step) =>
    set((s) => (s.run ? { run: { ...s.run, steps: s.run.steps.map((x, i) => (i === index ? { ...x, ...step } : x)) } } : s)),
  stop: () => set((s) => (s.run ? { run: { ...s.run, stopping: true } } : s)),
  close: () => set({ run: null }),
}));
