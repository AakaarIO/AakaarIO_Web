"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, Bell, CalendarClock, CheckSquare, Eye, Handshake, Mail, RefreshCw, Sparkles, Trophy, UserPlus, Workflow, X } from "lucide-react";
import { toast } from "sonner";
import { createAutomation } from "../api";
import { createSeedAutomation } from "../constants";

const templates = [
  { name: "Welcome New Lead", description: "Welcome new leads instantly and notify their owner.", icon: UserPlus, category: "Lead Management", uses: "2.4k uses" },
  { name: "Lead Follow-up", description: "Create a follow-up task after meaningful lead activity.", icon: CheckSquare, category: "Sales Productivity", uses: "1.9k uses" },
  { name: "Deal Won Notification", description: "Celebrate wins and alert delivery stakeholders.", icon: Trophy, category: "Deal Management", uses: "1.6k uses" },
  { name: "Deal Stage Alert", description: "Keep stakeholders informed when a deal moves.", icon: Bell, category: "Deal Management", uses: "1.3k uses" },
  { name: "Inactive Lead Reminder", description: "Re-engage leads after seven days without activity.", icon: RefreshCw, category: "Lead Management", uses: "1.1k uses" },
  { name: "Meeting Follow-up", description: "Send a summary and create next steps after meetings.", icon: CalendarClock, category: "Communication", uses: "980 uses" },
  { name: "Task Escalation", description: "Escalate high-priority overdue tasks to managers.", icon: CheckSquare, category: "Task Management", uses: "842 uses" },
  { name: "Customer Onboarding", description: "Coordinate welcome, kickoff, and onboarding tasks.", icon: Handshake, category: "Customer Success", uses: "790 uses" },
  { name: "Monthly Sales Report", description: "Prepare and distribute monthly CRM performance.", icon: Mail, category: "Reports", uses: "680 uses" },
  { name: "Renewal Reminder", description: "Notify account teams ahead of customer renewals.", icon: CalendarClock, category: "Customer Success", uses: "612 uses" },
];

export function TemplatesWorkspace() {
  const router = useRouter();
  const [preview, setPreview] = useState<(typeof templates)[number] | null>(null);
  const [creating, setCreating] = useState<string | null>(null);
  const handleUseTemplate = async (template: (typeof templates)[number]) => {
    setCreating(template.name);
    try {
      const seed = createSeedAutomation();
      const result = await createAutomation({ name: template.name, description: template.description, category: template.category, nodes: seed.nodes, edges: seed.edges, status: "Draft" });
      toast.success("Template created as a draft");
      router.push(`/automations/${result.automation.id}`);
    } catch (error) { toast.error(error instanceof Error ? error.message : "Could not use template"); }
    finally { setCreating(null); }
  };
  return <div className="space-y-4 pb-5"><header className="flex flex-wrap items-end justify-between gap-3"><div className="flex items-start gap-3"><Link href="/automations" className="grid h-9 w-9 place-items-center rounded-lg border border-border text-muted-foreground"><ArrowLeft className="h-4 w-4" /></Link><div><h1 className="text-xl font-semibold">Automation Templates</h1><p className="mt-1 text-[11px] text-muted-foreground">Start with proven CRM workflows. Templates always open as drafts.</p></div></div><Link href="/automations/new" className="flex h-9 items-center gap-2 rounded-lg bg-primary px-4 text-[10px] font-semibold text-primary-foreground"><Sparkles className="h-4 w-4" />Build with Nova</Link></header><section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">{templates.map((template) => <article key={template.name} className="orion-panel orion-panel-hover flex min-h-48 flex-col p-4"><div className="flex items-start justify-between"><span className="grid h-10 w-10 place-items-center rounded-xl bg-primary/10 text-primary"><template.icon className="h-5 w-5" /></span><span className="rounded-full border border-border px-2 py-1 text-[8px] text-muted-foreground">{template.category}</span></div><h2 className="mt-4 text-sm font-semibold">{template.name}</h2><p className="mt-2 flex-1 text-[10px] leading-relaxed text-muted-foreground">{template.description}</p><div className="mt-4 flex items-center justify-between border-t border-border pt-3"><span className="text-[8px] text-muted-foreground">{template.uses}</span><div className="flex gap-2"><button onClick={() => setPreview(template)} className="grid h-8 w-8 place-items-center rounded-lg border border-border text-muted-foreground hover:text-foreground" aria-label={`Preview ${template.name}`}><Eye className="h-3.5 w-3.5" /></button><button disabled={creating === template.name} onClick={() => void handleUseTemplate(template)} className="h-8 rounded-lg bg-primary px-3 text-[9px] font-semibold text-primary-foreground disabled:opacity-50">{creating === template.name ? "Creating…" : "Use Template"}</button></div></div></article>)}</section>{preview ? <div className="fixed inset-0 z-[100] grid place-items-center bg-black/70 p-4 backdrop-blur-sm"><section className="orion-panel w-full max-w-lg p-5"><div className="flex items-start justify-between"><div><span className="text-[9px] uppercase tracking-[.16em] text-primary">Template preview</span><h2 className="mt-1 text-base font-semibold">{preview.name}</h2></div><button onClick={() => setPreview(null)}><X className="h-4 w-4 text-muted-foreground" /></button></div><div className="mt-5 space-y-2">{["CRM trigger detected", "Conditions evaluated", "Owner or team assigned", "Customer communication prepared", "Follow-up task scheduled"].map((step, index) => <div key={step} className="flex items-center gap-3 rounded-xl border border-border p-3"><span className="grid h-7 w-7 place-items-center rounded-full bg-primary/10 text-[10px] text-primary">{index + 1}</span><Workflow className="h-4 w-4 text-muted-foreground" /><span className="text-[10px]">{step}</span></div>)}</div><div className="mt-5 flex justify-end gap-2"><button onClick={() => setPreview(null)} className="rounded-lg border border-border px-4 py-2 text-[10px]">Close</button><button onClick={() => void handleUseTemplate(preview)} className="rounded-lg bg-primary px-4 py-2 text-[10px] font-semibold text-primary-foreground">Use Template</button></div></section></div> : null}</div>;
}
