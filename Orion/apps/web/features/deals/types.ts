/** A pipeline stage id from the CRM API (workspaces define their own stages). */
export type DealStage = string;

export interface Deal {
  id: string;
  name: string;
  /** Empty when none was entered. */
  description: string;
  companyId: string | null;
  /** The linked company's name, or "" when the deal has no company. */
  company: string;
  contactId: string | null;
  stage: DealStage;
  value: number;
  /** Expected close date (YYYY-MM-DD), or "" when not set. */
  closeDate: string;
  /** When the deal was actually won or lost, or null while open. */
  closedAt: string | null;
  ownerId: string | null;
  owner: string;
  lastActivity: string;
  createdAt?: string;
  /** Won, lost or still open, from the deal's status and its stage's flags. */
  outcome?: "open" | "won" | "lost";
}

export interface DealDraft {
  name: string;
  description: string;
  /** Typed or picked company name; an unknown name is added as a new company on save. */
  company: string;
  contactId: string | null;
  stage: DealStage;
  /** 0 means not entered yet. */
  value: number;
  closeDate: string;
  ownerId: string | null;
}

export type DealSortKey = "name" | "company" | "stage" | "value" | "closeDate" | "owner";
