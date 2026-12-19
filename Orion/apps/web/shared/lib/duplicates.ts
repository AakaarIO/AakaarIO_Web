import { toast } from "sonner";
import { ApiError } from "@/shared/lib/api-client";

/** The server's answer when a lead or contact with the same email or phone exists (409). */
export interface Duplicate {
  detail: string;
  kind: "lead" | "contact";
  field: "email" | "phone";
  existing_id: string;
  existing_name: string;
}

export function duplicateOf(error: unknown): Duplicate | null {
  if (!(error instanceof ApiError) || error.status !== 409) return null;
  const body = error.detail as Partial<Duplicate> & { code?: string } | undefined;
  return body?.code === "duplicate" && body.existing_id ? (body as Duplicate) : null;
}

/** "This email already exists": open that record, or add the new one anyway. */
export function showDuplicate(dup: Duplicate, actions: { onOpen: () => void; onAddAnyway: () => void }) {
  const what = dup.field === "email" ? "email" : "phone number";
  toast.warning(`A ${dup.kind} with this ${what} already exists`, {
    description: `${dup.existing_name}. Open it, or add this one anyway.`,
    duration: 15_000,
    action: { label: "Add anyway", onClick: actions.onAddAnyway },
    cancel: { label: `Open ${dup.kind}`, onClick: actions.onOpen },
  });
}
