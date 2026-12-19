"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeft, ArrowRight, Sparkles } from "lucide-react";
import { toast } from "sonner";

import { friendlyError } from "@/shared/lib/friendly-error";
import { createAutomation, fetchRecipes, type Recipe } from "../api";

/** Ready-made automations. Each is built only from steps that really run. */
export function TemplatesWorkspace() {
  const router = useRouter();
  const { data, error, refetch } = useQuery({ queryKey: ["orion", "automation-recipes"], queryFn: fetchRecipes, staleTime: Infinity });
  const [using, setUsing] = useState<string | null>(null);
  async function use(recipe: Recipe) {
    setUsing(recipe.id);
    try {
      const { automation } = await createAutomation({ name: recipe.name, description: recipe.description, category: "Ready-made", nodes: recipe.nodes, edges: recipe.edges });
      router.push(`/automations/${automation.id}`);
    } catch (problem) {
      toast.error(friendlyError(problem));
      setUsing(null);
    }
  }
  return (
    <div className="space-y-4 pb-5">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <Link href="/automations" className="inline-flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground"><ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />Automations</Link>
          <h1 className="mt-1 text-xl font-semibold text-foreground">Ready-made automations</h1>
          <p className="mt-0.5 text-sm text-muted-foreground">Each opens as a draft. Change what you like, then activate it.</p>
        </div>
        <Link href="/automations/new?nova" className="orion-add-widget inline-flex h-9 items-center gap-2 rounded-lg px-4 text-xs font-semibold"><Sparkles className="h-4 w-4" aria-hidden="true" />Build with Nova</Link>
      </header>
      {error ? <p role="alert" className="orion-panel p-6 text-center text-sm text-muted-foreground">{friendlyError(error)} <button type="button" onClick={() => void refetch()} className="text-primary">Try again</button></p> : null}
      <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {(data ?? []).map((recipe) => (
          <li key={recipe.id} className="orion-panel flex flex-col p-4">
            <h2 className="text-sm font-semibold text-foreground">{recipe.name}</h2>
            <p className="mt-1 flex-1 text-sm text-muted-foreground">{recipe.description}</p>
            <p className="mt-3 flex flex-wrap items-center gap-1 text-xs text-muted-foreground">{recipe.nodes.map((node, i) => <span key={node.id} className="inline-flex items-center gap-1">{i ? <ArrowRight className="h-3 w-3" aria-hidden="true" /> : null}{node.type}</span>)}</p>
            {recipe.needs?.filter((need) => need.note).map((need) => (
              <p key={need.what} className={need.ready ? "mt-2 text-xs text-muted-foreground" : "mt-2 text-xs text-warning"}>{need.ready ? `${need.what}: ` : "Not available: "}{need.note}</p>
            ))}
            <button type="button" disabled={using !== null || recipe.ready === false} title={recipe.ready === false ? "Something this template needs isn't set up on this server yet" : undefined} onClick={() => void use(recipe)} className="orion-glass-control mt-4 h-9 rounded-lg px-4 text-xs font-medium text-foreground disabled:opacity-60">{using === recipe.id ? "Opening…" : recipe.ready === false ? "Not available yet" : "Use this"}</button>
          </li>
        ))}
        {!data && !error ? [0, 1, 2, 3, 4, 5].map((i) => <li key={i} className="orion-panel h-40 animate-pulse" aria-hidden="true" />) : null}
      </ul>
    </div>
  );
}
