export type ContactStatus = "customer" | "prospect" | "partner";

export interface ContactRecord {
  id: string;
  name: string;
  title: string;
  email: string;
  phone: string;
  companyId: string;
  owner: string;
  /** The owning teammate's id; "" for none. The name above is what shows. */
  ownerId: string;
  status: ContactStatus;
  tags: string[];
  lastContacted: string;
  createdAt: string;
  notes: string[];
}

export interface CompanyRecord {
  id: string;
  name: string;
  industry: string;
  size: string;
  revenue: string;
  website: string;
  phone: string;
  headquarters: string;
  owner: string;
  /** The owning teammate's id; "" for none. The name above is what shows. */
  ownerId: string;
  status: ContactStatus;
  tags: string[];
  score: number;
  deals: number;
  dealValue: number;
  createdAt: string;
  notes: string[];
}

export interface ContactDraft {
  name: string;
  title: string;
  email: string;
  phone: string;
  /** The linked company, or "" for none (or a new name not saved yet). */
  companyId: string;
  /** What is typed in the Company box; a new name is added as a company on save. */
  companyName: string;
  owner: string;
  /** Picked teammate, "" for none, or null to keep an owner typed in before owners were teammates. */
  ownerId: string | null;
  status: ContactStatus;
}

export interface CompanyDraft {
  name: string;
  industry: string;
  size: string;
  website: string;
  phone: string;
  headquarters: string;
  owner: string;
  /** Picked teammate, "" for none, or null to keep an owner typed in before owners were teammates. */
  ownerId: string | null;
  status: ContactStatus;
}

export type RelationshipView = "contacts" | "companies";
