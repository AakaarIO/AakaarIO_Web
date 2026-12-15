import { useNovaUsage } from "../api";

const short = (n: number) => (n >= 1_000_000 ? `${(n / 1_000_000).toFixed(1)}M` : n >= 1000 ? `${Math.round(n / 1000)}K` : String(n));

/** What each kind of work used this month, and the model that does it. Admins and Owners. */
export function NovaUsageCard({ className }: { className?: string }) {
  const { data } = useNovaUsage();
  if (!data) return null;
  const most = Math.max(1, ...data.jobs.map((j) => j.tokens));
  return (
    <section aria-label="Models and use" className={className}>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-sm font-semibold text-foreground">Models and use this month</h2>
        <p className="text-xs text-muted-foreground">Each kind of work has its own model. If one is busy, the next takes over.</p>
      </div>
      <div className="mt-3 overflow-x-auto">
        <table className="w-full min-w-[640px] text-left text-sm">
          <thead><tr className="border-b border-border text-xs text-muted-foreground"><th className="py-2 pr-4 font-medium">Kind of work</th><th className="py-2 pr-4 font-medium">Model</th><th className="py-2 pr-4 text-right font-medium">Calls</th><th className="py-2 pr-4 text-right font-medium">Average time</th><th className="w-[30%] py-2 font-medium">Tokens</th></tr></thead>
          <tbody>
            {data.jobs.map((j) => (
              <tr key={j.job} className="border-b border-border/60 last:border-0">
                <th scope="row" className="py-2.5 pr-4 font-normal"><span className="block font-medium text-foreground">{j.name}</span><span className="text-xs text-muted-foreground">{j.about}</span></th>
                <td className="py-2.5 pr-4 font-mono text-xs text-foreground" title={j.models.map((m) => `${m.model}: ${m.calls} calls${m.failed ? `, ${m.failed} gave up` : ""}`).join("\n")}>{j.model}</td>
                <td className="py-2.5 pr-4 text-right tabular-nums text-foreground">{j.calls}{j.failed ? <span className="block text-xs text-muted-foreground">{j.failed} passed on</span> : null}</td>
                <td className="py-2.5 pr-4 text-right tabular-nums text-foreground">{j.seconds === null ? "–" : `${j.seconds} s`}</td>
                <td className="py-2.5"><span className="flex items-center gap-2.5"><span className="h-1.5 flex-1 overflow-hidden rounded-full bg-foreground/[0.07]"><span className="block h-full rounded-full bg-primary" style={{ width: `${(j.tokens / most) * 100}%` }} /></span><span className="w-12 text-right text-xs tabular-nums text-foreground">{short(j.tokens)}</span></span></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
