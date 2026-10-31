/** A pipeline stage id from the CRM API (workspaces define their own stages). */
export type DealStage = string;

export interface Deal {
  id: string;
  name: string;
  description: string;
  company: string;
  stage: DealStage;
  value: number;
  closeDate: string;
  owner: string;
  lastActivity: string;
  createdAt?: string;
}

export interface DealDraft {
  name: string;
  description: string;
  company: string;
  stage: DealStage;
  value: number;
  closeDate: string;
  owner: string;
}

export type DealSortKey = "name" | "company" | "stage" | "value" | "closeDate" | "owner";
