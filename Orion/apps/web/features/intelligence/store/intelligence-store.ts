import { create } from "zustand";

import { sessionScope } from "@/shared/lib/session-scope";
import { useAuthStore } from "@/store/auth-store";
import type { DocChunk, IntelDocument } from "../types";

interface IntelligenceState {
  documents: IntelDocument[];
  chunks: Record<string, DocChunk[]>;
  addDocument: (doc: IntelDocument) => void;
  updateDocument: (id: string, patch: Partial<IntelDocument>) => void;
  setChunks: (documentId: string, chunks: DocChunk[]) => void;
}

// A new workspace starts with no documents (no samples), and documents added
// in this tab are dropped when a different person signs in.
const empty = { documents: [] as IntelDocument[], chunks: {} as Record<string, DocChunk[]> };

export const useIntelligenceStore = create<IntelligenceState>((set) => ({
  ...empty,
  addDocument: (doc) =>
    set((s) => ({ documents: [doc, ...s.documents] })),
  updateDocument: (id, patch) =>
    set((s) => ({
      documents: s.documents.map((d) => (d.id === id ? { ...d, ...patch } : d)),
    })),
  setChunks: (documentId, chunks) =>
    set((s) => ({ chunks: { ...s.chunks, [documentId]: chunks } })),
}));

let scope = sessionScope();
useAuthStore.subscribe(() => {
  const next = sessionScope();
  if (next !== scope) {
    scope = next;
    useIntelligenceStore.setState(empty);
  }
});
