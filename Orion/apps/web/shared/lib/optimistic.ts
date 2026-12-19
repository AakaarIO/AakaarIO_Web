import type { QueryClient, QueryKey } from "@tanstack/react-query";
import { toast } from "sonner";

import { friendlyError } from "@/shared/lib/friendly-error";
import { duplicateOf } from "@/shared/lib/duplicates";

/**
 * Callbacks for an "optimistic" mutation: the cached list changes the moment
 * the user acts, rolls back with a friendly toast if the save fails, and is
 * refetched from the server either way.
 *
 *   useMutation({ mutationFn, ...optimisticList(client, key, (list, vars) => next, "Couldn't save") })
 *
 * Every cached list whose key starts with `queryKey` is updated.
 * `also` lists extra query keys to refresh once the save settles.
 */
export function optimisticList<T, V>(
  client: QueryClient,
  queryKey: QueryKey,
  apply: (list: T[], vars: V) => T[],
  failMessage: string,
  also: QueryKey[] = [],
) {
  return {
    onMutate: async (vars: V) => {
      await client.cancelQueries({ queryKey });
      // every cached list under this key (e.g. several date ranges of one room)
      const previous = client.getQueriesData<T[]>({ queryKey });
      for (const [key, list] of previous) if (Array.isArray(list)) client.setQueryData<T[]>(key, apply(list, vars));
      return { previous };
    },
    onError: (error: unknown, _vars: V, context: { previous: [QueryKey, T[] | undefined][] } | undefined) => {
      for (const [key, list] of context?.previous ?? []) client.setQueryData(key, list);
      if (!duplicateOf(error)) toast.error(friendlyError(error, failMessage));
    },
    onSettled: () =>
      Promise.all([queryKey, ...also].map((key) => client.invalidateQueries({ queryKey: key }))),
  };
}

/** A temporary id for a row that exists only until the server answers. */
export const tempId = () => `temp-${Math.random().toString(36).slice(2)}`;

/** Fields shared by server rows' timestamps, for placeholder rows. */
export const nowIso = () => new Date().toISOString();
