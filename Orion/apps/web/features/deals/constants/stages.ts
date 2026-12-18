import type { DealStage } from "../types";

export const dealStageOrder: DealStage[] = ["lead", "qualification", "proposal", "negotiation", "closed-won"];

export const dealStageMeta: Record<DealStage, { label: string; probability: number; color: string; className: string }> = {
  lead: { label: "Lead", probability: 0.1, color: "#2b8cff", className: "border-info/25 bg-info/10 text-info" },
  qualification: { label: "Qualification", probability: 0.3, color: "#f4a51c", className: "border-warning/25 bg-warning/10 text-warning" },
  proposal: { label: "Proposal", probability: 0.55, color: "#9b6cff", className: "border-[#9b6cff]/25 bg-[#9b6cff]/10 text-[#bca4ff]" },
  negotiation: { label: "Negotiation", probability: 0.75, color: "#ff8a1f", className: "border-[#ff8a1f]/25 bg-[#ff8a1f]/10 text-[#ffad5c]" },
  "closed-won": { label: "Closed Won", probability: 1, color: "#22c55e", className: "border-success/25 bg-success/10 text-success" },
};
