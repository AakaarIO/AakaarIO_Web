export type LeadStatus = "new" | "contacted" | "qualified" | "converted" | "lost";

export type LeadSource = "AakaarIO" | "Website" | "LinkedIn" | "Referral" | "Cold Call" | "Event" | (string & {});

export interface Lead {
  id: string;
  name: string;
  email: string;
  company: string;
  status: LeadStatus;
  score: number;
  source: LeadSource;
  owner: string;
  ownerId: string | null;
  createdAt: string;
}

export type LeadSortKey = "name" | "company" | "status" | "score" | "source" | "createdAt";

export type LeadColumn = "company" | "status" | "score" | "source" | "owner" | "createdAt";

export interface LeadDraft {
  name: string;
  email: string;
  company: string;
  status: LeadStatus;
  score: number;
  source: LeadSource;
  ownerId: string | null;
}
