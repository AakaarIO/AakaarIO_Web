"use client";

import {
  type KeyboardEvent,
  type ReactNode,
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from "react";
import { AlertTriangle, ArrowDown, ArrowUp, ChevronLeft, ChevronRight, Columns3, Search, X } from "lucide-react";
import { Skeleton } from "@/shared/components/ui/skeleton";
import { friendlyError } from "@/shared/lib/friendly-error";
import { cn } from "@/shared/lib/utils";
import { EmptyState } from "@/shared/components/ui/empty-state";

export interface DataTableColumn<T> {
  id: string;
  header: string;
  cell: (row: T) => ReactNode;
  /** Makes the column sortable. */
  sortValue?: (row: T) => string | number | null | undefined;
  /** Text the search box matches against. */
  searchValue?: (row: T) => string;
  /** Adds a select filter for this column to the toolbar. */
  filter?: { label?: string; value: (row: T) => string; options: Array<{ value: string; label: string }> };
  /** Columns that can be hidden from the "Columns" menu. Defaults to true; set false to pin. */
  hideable?: boolean;
  defaultHidden?: boolean;
  className?: string;
  headerClassName?: string;
}

export type SortState = { id: string; direction: "asc" | "desc" } | null;

export interface DataTableProps<T> {
  /** Accessible name, e.g. "Leads". Also used in the footer ("of 24 leads"). */
  label: string;
  rows: T[];
  columns: Array<DataTableColumn<T>>;
  getRowId: (row: T) => string;
  getRowLabel?: (row: T) => string;
  loading?: boolean;
  error?: unknown;
  onRetry?: () => void;
  /** Click on a row, or Enter on the focused row. */
  onOpen?: (row: T) => void;
  /** Rendered in the floating bar while rows are selected. */
  bulkActions?: (selected: T[], clear: () => void) => ReactNode;
  rowActions?: (row: T) => ReactNode;
  /** Extra controls next to the search box. */
  toolbar?: ReactNode;
  searchPlaceholder?: string;
  /** Hide the built-in search box (when the page has its own filter bar). */
  search?: boolean;
  initialSort?: SortState;
  initialFilters?: Record<string, string>;
  pageSize?: number;
  pageSizeOptions?: number[];
  enableColumnToggle?: boolean;
  empty?: { title: string; body?: string; action?: ReactNode };
  minWidth?: number;
  /** Changing this value clears search, filters and selection (e.g. a new tab). */
  resetKey?: string;
  /** Keep search, filters, sort and page in the page link under this prefix,
   *  so a refresh or a shared link shows the same view (e.g. "leads"). */
  urlState?: string;
}

/** The table's view as link parameters: <prefix>.q, <prefix>.sort, <prefix>.page, <prefix>.f.<column>. */
function readUrlState(prefix: string | undefined) {
  if (!prefix || typeof window === "undefined") return null;
  const params = new URLSearchParams(window.location.search);
  const filters: Record<string, string> = {};
  for (const [key, value] of params) if (key.startsWith(`${prefix}.f.`)) filters[key.slice(prefix.length + 3)] = value;
  const [sortId, sortDir] = (params.get(`${prefix}.sort`) ?? "").split(".");
  const page = Number(params.get(`${prefix}.page`));
  return {
    query: params.get(`${prefix}.q`) ?? "",
    filters,
    sort: sortId ? ({ id: sortId, direction: sortDir === "desc" ? "desc" : "asc" } as SortState) : null,
    page: Number.isInteger(page) && page > 1 ? page : 1,
  };
}

const control =
  "orion-glass-control h-9 rounded-lg px-3 text-sm text-foreground outline-none focus-visible:ring-2 focus-visible:ring-primary/50";

function compare(a: string | number | null | undefined, b: string | number | null | undefined) {
  if (a == null || a === "") return b == null || b === "" ? 0 : 1;
  if (b == null || b === "") return -1;
  if (typeof a === "number" && typeof b === "number") return a - b;
  return String(a).localeCompare(String(b), undefined, { numeric: true, sensitivity: "base" });
}

export function DataTable<T>(props: DataTableProps<T>) {
  // Remount on resetKey so every piece of view state starts fresh together.
  return <DataTableInner key={props.resetKey ?? "table"} {...props} />;
}

function DataTableInner<T>({
  label,
  rows,
  columns,
  getRowId,
  getRowLabel,
  loading = false,
  error,
  onRetry,
  onOpen,
  bulkActions,
  rowActions,
  toolbar,
  searchPlaceholder,
  search = true,
  initialSort = null,
  initialFilters = {},
  pageSize: initialPageSize = 10,
  pageSizeOptions,
  enableColumnToggle = false,
  empty,
  minWidth = 900,
  urlState,
}: DataTableProps<T>) {
  const id = useId();
  const [fromUrl] = useState(() => readUrlState(urlState));
  const [query, setQuery] = useState(fromUrl?.query ?? "");
  const [filters, setFilters] = useState<Record<string, string>>(() => ({ ...initialFilters, ...(fromUrl?.filters ?? {}) }));
  const [sort, setSort] = useState<SortState>(fromUrl?.sort ?? initialSort);
  const [page, setPage] = useState(fromUrl?.page ?? 1);
  // Write the view back into the link (replaced, not pushed: Back still leaves the page).
  useEffect(() => {
    if (!urlState) return;
    const timer = window.setTimeout(() => {
      const params = new URLSearchParams(window.location.search);
      for (const key of [...params.keys()]) if (key.startsWith(`${urlState}.`)) params.delete(key);
      if (query.trim()) params.set(`${urlState}.q`, query.trim());
      for (const [column, value] of Object.entries(filters)) if (value && value !== "all") params.set(`${urlState}.f.${column}`, value);
      if (sort) params.set(`${urlState}.sort`, `${sort.id}.${sort.direction}`);
      if (page > 1) params.set(`${urlState}.page`, String(page));
      const next = params.toString();
      if (next !== window.location.search.replace(/^\?/, "")) {
        window.history.replaceState(window.history.state, "", `${window.location.pathname}${next ? `?${next}` : ""}${window.location.hash}`);
      }
    }, 250);
    return () => window.clearTimeout(timer);
  }, [urlState, query, filters, sort, page]);
  const [pageSize, setPageSize] = useState(initialPageSize);
  const [selected, setSelected] = useState<Set<string>>(() => new Set());
  const [hidden, setHidden] = useState<Set<string>>(
    () => new Set(columns.filter((c) => c.defaultHidden).map((c) => c.id)),
  );
  const [columnsOpen, setColumnsOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const rowRefs = useRef<Array<HTMLTableRowElement | null>>([]);

  const visibleColumns = columns.filter((c) => !hidden.has(c.id));
  const filterColumns = columns.filter((c) => c.filter);

  const processed = useMemo(() => {
    const q = query.trim().toLowerCase();
    const searchable = columns.filter((c) => c.searchValue);
    let out = rows.filter((row) => {
      for (const column of filterColumns) {
        const want = filters[column.id];
        if (want && want !== "all" && column.filter!.value(row) !== want) return false;
      }
      if (!q) return true;
      return searchable.some((c) => c.searchValue!(row).toLowerCase().includes(q));
    });
    const sortColumn = sort ? columns.find((c) => c.id === sort.id) : undefined;
    if (sort && sortColumn?.sortValue) {
      const value = sortColumn.sortValue;
      out = out.toSorted((a, b) => {
        const result = compare(value(a), value(b));
        return sort.direction === "asc" ? result : -result;
      });
    }
    return out;
  }, [columns, filterColumns, filters, query, rows, sort]);

  const pageCount = Math.max(1, Math.ceil(processed.length / pageSize));
  const currentPage = Math.min(page, pageCount);
  const pageRows = processed.slice((currentPage - 1) * pageSize, currentPage * pageSize);
  const rowIds = useMemo(() => new Set(rows.map(getRowId)), [rows, getRowId]);
  // Rows deleted elsewhere drop out of the selection on their own.
  const selectedRows = rows.filter((row) => selected.has(getRowId(row)));
  const selectedCount = selectedRows.length;
  const allPageSelected = pageRows.length > 0 && pageRows.every((row) => selected.has(getRowId(row)));
  const somePageSelected = pageRows.some((row) => selected.has(getRowId(row)));
  const activeFilterCount = Object.values(filters).filter((v) => v && v !== "all").length + (query ? 1 : 0);
  const safeActive = Math.min(activeIndex, Math.max(0, pageRows.length - 1));

  const clearSelection = useCallback(() => setSelected(new Set()), []);

  useEffect(() => {
    // Escape clears the selection when focus is not in a text field.
    if (!selectedCount) return;
    const onKey = (event: globalThis.KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (event.key === "Escape" && !target?.closest("input, textarea, select, [role=dialog]")) clearSelection();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [selectedCount, clearSelection]);

  function goToPage(next: number) {
    setPage(next);
    setActiveIndex(0);
  }

  function toggleSort(column: DataTableColumn<T>) {
    if (!column.sortValue) return;
    setSort((current) =>
      current?.id !== column.id
        ? { id: column.id, direction: "asc" }
        : current.direction === "asc"
          ? { id: column.id, direction: "desc" }
          : null,
    );
  }

  function toggleRow(rowId: string) {
    setSelected((current) => {
      const next = new Set([...current].filter((x) => rowIds.has(x)));
      if (next.has(rowId)) next.delete(rowId);
      else next.add(rowId);
      return next;
    });
  }

  function togglePage() {
    setSelected((current) => {
      const next = new Set([...current].filter((x) => rowIds.has(x)));
      for (const row of pageRows) {
        if (allPageSelected) next.delete(getRowId(row));
        else next.add(getRowId(row));
      }
      return next;
    });
  }

  function focusRow(index: number) {
    const clamped = Math.max(0, Math.min(index, pageRows.length - 1));
    setActiveIndex(clamped);
    rowRefs.current[clamped]?.focus();
  }

  function onRowKeyDown(event: KeyboardEvent<HTMLTableRowElement>, row: T, index: number) {
    if (event.target !== event.currentTarget) return; // keys inside buttons/inputs behave normally
    switch (event.key) {
      case "ArrowDown":
      case "j":
        event.preventDefault();
        if (index === pageRows.length - 1 && currentPage < pageCount) {
          goToPage(currentPage + 1);
          requestAnimationFrame(() => rowRefs.current[0]?.focus());
        } else focusRow(index + 1);
        break;
      case "ArrowUp":
      case "k":
        event.preventDefault();
        if (index === 0 && currentPage > 1) {
          goToPage(currentPage - 1);
          requestAnimationFrame(() => {
            const last = rowRefs.current.filter(Boolean).length - 1;
            setActiveIndex(last);
            rowRefs.current[last]?.focus();
          });
        } else focusRow(index - 1);
        break;
      case "Home":
        event.preventDefault();
        focusRow(0);
        break;
      case "End":
        event.preventDefault();
        focusRow(pageRows.length - 1);
        break;
      case "Enter":
        event.preventDefault();
        onOpen?.(row);
        break;
      case " ":
      case "x":
        if (bulkActions) {
          event.preventDefault();
          toggleRow(getRowId(row));
        }
        break;
    }
  }

  const hasSelection = Boolean(bulkActions);
  const colSpan = visibleColumns.length + (hasSelection ? 1 : 0) + (rowActions ? 1 : 0);
  const noun = label.toLowerCase();

  return (
    <div className="flex flex-col">
      {/* Toolbar */}
      {search || filterColumns.length || toolbar || enableColumnToggle ? (
      <div className="flex flex-wrap items-center gap-2 border-b border-border p-3">
        {search ? (
        <label className={cn(control, "flex min-w-52 flex-1 items-center gap-2 lg:max-w-xs")}>
          <Search className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
          <span className="sr-only">Search {noun}</span>
          <input
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              goToPage(1);
            }}
            placeholder={searchPlaceholder ?? `Search ${noun}…`}
            className="min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-muted-foreground"
          />
          {query ? (
            <button type="button" aria-label="Clear search" onClick={() => setQuery("")} className="text-muted-foreground hover:text-foreground">
              <X className="h-4 w-4" />
            </button>
          ) : null}
        </label>
        ) : null}
        {filterColumns.map((column) => (
          <label key={column.id} className="contents">
            <span className="sr-only">{column.filter!.label ?? column.header}</span>
            <select
              value={filters[column.id] ?? "all"}
              onChange={(event) => {
                setFilters((current) => ({ ...current, [column.id]: event.target.value }));
                goToPage(1);
              }}
              className={cn(control, "pr-8", filters[column.id] && filters[column.id] !== "all" && "border-primary/40 text-primary")}
            >
              <option value="all">All {(column.filter!.label ?? column.header).toLowerCase()}</option>
              {column.filter!.options.map((option) => (
                <option key={option.value} value={option.value}>{option.label}</option>
              ))}
            </select>
          </label>
        ))}
        {toolbar}
        {columns.some((c) => c.sortValue) ? (
          <label className="contents sm:hidden">
            <span className="sr-only">Sort by</span>
            <select
              value={sort ? `${sort.id}:${sort.direction}` : ""}
              onChange={(event) => {
                const [sortId, direction] = event.target.value.split(":");
                setSort(sortId ? { id: sortId, direction: direction as "asc" | "desc" } : null);
              }}
              className={cn(control, "sm:hidden")}
            >
              <option value="">Sort: default</option>
              {columns.filter((c) => c.sortValue).flatMap((c) => [
                <option key={`${c.id}:asc`} value={`${c.id}:asc`}>{c.header} ↑</option>,
                <option key={`${c.id}:desc`} value={`${c.id}:desc`}>{c.header} ↓</option>,
              ])}
            </select>
          </label>
        ) : null}
        {activeFilterCount ? (
          <button
            type="button"
            onClick={() => {
              setQuery("");
              setFilters({});
              goToPage(1);
            }}
            className="h-9 rounded-lg px-2 text-sm text-primary hover:underline"
          >
            Clear filters
          </button>
        ) : null}
        {enableColumnToggle ? (
          <div className="relative ml-auto">
            <button
              type="button"
              aria-expanded={columnsOpen}
              aria-controls={`${id}-columns`}
              onClick={() => setColumnsOpen((open) => !open)}
              className={cn(control, "flex items-center gap-2")}
            >
              <Columns3 className="h-4 w-4" aria-hidden="true" />
              Columns
            </button>
            {columnsOpen ? (
              <div id={`${id}-columns`} className="absolute right-0 top-full z-30 mt-2 w-52 rounded-xl border border-border bg-popover p-2 shadow-floating">
                {columns.filter((c) => c.hideable !== false).map((column) => (
                  <label key={column.id} className="flex cursor-pointer items-center gap-2 rounded-lg px-2 py-2 text-sm text-muted-foreground hover:bg-foreground/[0.04] hover:text-foreground">
                    <input
                      type="checkbox"
                      checked={!hidden.has(column.id)}
                      onChange={() =>
                        setHidden((current) => {
                          const next = new Set(current);
                          if (next.has(column.id)) next.delete(column.id);
                          else next.add(column.id);
                          return next;
                        })
                      }
                      className="accent-primary"
                    />
                    {column.header}
                  </label>
                ))}
              </div>
            ) : null}
          </div>
        ) : null}
      </div>
      ) : null}

      {/* Table */}
      <div className="overflow-x-auto">
        <table className="w-full border-collapse text-left text-sm max-sm:hidden" style={{ minWidth }} aria-label={label} aria-busy={loading || undefined}>
          <thead>
            <tr className="border-b border-border bg-foreground/[0.025] text-xs font-medium text-muted-foreground">
              {hasSelection ? (
                <th scope="col" className="w-11 px-4 py-3">
                  <input
                    type="checkbox"
                    aria-label={`Select all ${noun} on this page`}
                    checked={allPageSelected}
                    ref={(el) => {
                      if (el) el.indeterminate = somePageSelected && !allPageSelected;
                    }}
                    onChange={togglePage}
                    disabled={!pageRows.length}
                    className="h-4 w-4 accent-primary"
                  />
                </th>
              ) : null}
              {visibleColumns.map((column) => {
                const active = sort?.id === column.id;
                const Icon = active ? (sort.direction === "asc" ? ArrowUp : ArrowDown) : null;
                return (
                  <th
                    key={column.id}
                    scope="col"
                    aria-sort={active ? (sort.direction === "asc" ? "ascending" : "descending") : undefined}
                    className={cn("py-3 pr-4 first:pl-4", column.headerClassName)}
                  >
                    {column.sortValue ? (
                      <button type="button" onClick={() => toggleSort(column)} className="inline-flex items-center gap-1 rounded hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50">
                        {column.header}
                        {Icon ? <Icon className="h-3.5 w-3.5 text-primary" aria-hidden="true" /> : null}
                      </button>
                    ) : (
                      column.header
                    )}
                  </th>
                );
              })}
              {rowActions ? <th scope="col" className="w-14 px-4 py-3 text-right"><span className="sr-only">Actions</span></th> : null}
            </tr>
          </thead>
          <tbody>
            {loading
              ? Array.from({ length: Math.min(pageSize, 8) }, (_, i) => (
                  <tr key={i} className="border-b border-border/70">
                    <td colSpan={colSpan} className="px-4 py-3">
                      <div className="flex items-center gap-4">
                        {hasSelection ? <Skeleton className="h-4 w-4" /> : null}
                        <Skeleton className="h-4 w-1/4" />
                        <Skeleton className="h-4 flex-1" />
                        <Skeleton className="h-4 w-24" />
                        <Skeleton className="h-4 w-20" />
                      </div>
                    </td>
                  </tr>
                ))
              : pageRows.map((row, index) => {
                  const rowId = getRowId(row);
                  const isSelected = selected.has(rowId);
                  return (
                    <tr
                      key={rowId}
                      ref={(el) => {
                        rowRefs.current[index] = el;
                      }}
                      tabIndex={index === safeActive ? 0 : -1}
                      aria-selected={hasSelection ? isSelected : undefined}
                      onFocus={() => setActiveIndex(index)}
                      onKeyDown={(event) => onRowKeyDown(event, row, index)}
                      onClick={(event) => {
                        if (!onOpen) return;
                        // Clicks on controls inside the row keep their own meaning.
                        if ((event.target as HTMLElement).closest("button, a, input, select, label, [data-no-open]")) return;
                        onOpen(row);
                      }}
                      className={cn(
                        "border-b border-border/70 outline-none transition-colors hover:bg-foreground/[0.03] focus-visible:bg-primary/[0.06] focus-visible:shadow-[inset_2px_0_0_var(--color-primary)]",
                        onOpen && "cursor-pointer",
                        isSelected && "bg-primary/[0.05]",
                      )}
                    >
                      {hasSelection ? (
                        <td className="px-4 py-3" data-no-open>
                          <input
                            type="checkbox"
                            tabIndex={-1}
                            aria-label={`Select ${getRowLabel?.(row) ?? "row"}`}
                            checked={isSelected}
                            onChange={() => toggleRow(rowId)}
                            className="h-4 w-4 accent-primary"
                          />
                        </td>
                      ) : null}
                      {visibleColumns.map((column) => (
                        <td key={column.id} className={cn("py-3 pr-4 align-middle first:pl-4", column.className)}>
                          {column.cell(row)}
                        </td>
                      ))}
                      {rowActions ? <td className="relative px-4 py-3 text-right" data-no-open>{rowActions(row)}</td> : null}
                    </tr>
                  );
                })}
          </tbody>
        </table>

        {/* Phones: one card per row instead of a wide table. */}
        <ul className="divide-y divide-border sm:hidden" aria-label={label} aria-busy={loading || undefined}>
          {loading
            ? Array.from({ length: 4 }, (_, i) => (
                <li key={i} className="space-y-2 p-4">
                  <Skeleton className="h-4 w-2/3" />
                  <Skeleton className="h-3.5 w-1/2" />
                  <Skeleton className="h-3.5 w-1/3" />
                </li>
              ))
            : pageRows.map((row) => {
                const rowId = getRowId(row);
                const isSelected = selected.has(rowId);
                const [first, ...rest] = visibleColumns;
                return (
                  <li key={rowId} className={cn("relative flex gap-3 p-4", isSelected && "bg-primary/[0.05]")}>
                    {hasSelection ? (
                      <input
                        type="checkbox"
                        aria-label={`Select ${getRowLabel?.(row) ?? "row"}`}
                        checked={isSelected}
                        onChange={() => toggleRow(rowId)}
                        className="mt-1 h-5 w-5 shrink-0 accent-primary"
                      />
                    ) : null}
                    <div
                      className={cn("min-w-0 flex-1", onOpen && "cursor-pointer")}
                      role={onOpen ? "button" : undefined}
                      tabIndex={onOpen ? 0 : undefined}
                      onClick={(event) => {
                        if (!onOpen || (event.target as HTMLElement).closest("button, a, input, select, label")) return;
                        onOpen(row);
                      }}
                      onKeyDown={(event) => {
                        if (onOpen && event.target === event.currentTarget && event.key === "Enter") onOpen(row);
                      }}
                    >
                      {first ? <div className="text-sm">{first.cell(row)}</div> : null}
                      {rest.length ? (
                        <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1.5 text-sm">
                          {rest.map((column) => (
                            <div key={column.id} className="contents">
                              <dt className="text-muted-foreground">{column.header}</dt>
                              <dd className="min-w-0 break-words">{column.cell(row)}</dd>
                            </div>
                          ))}
                        </dl>
                      ) : null}
                    </div>
                    {rowActions ? <div className="relative shrink-0">{rowActions(row)}</div> : null}
                  </li>
                );
              })}
        </ul>

        {!loading && error ? (
          <div role="alert" className="grid min-h-52 place-items-center p-5 text-center">
            <div>
              <AlertTriangle className="mx-auto h-7 w-7 text-destructive" aria-hidden="true" />
              <p className="mt-3 text-sm font-medium text-foreground">We couldn&apos;t load your {noun}</p>
              <p className="mt-1 max-w-sm text-sm text-muted-foreground">{friendlyError(error)}</p>
              {onRetry ? (
                <button type="button" onClick={onRetry} className="mt-4 h-10 rounded-lg border border-border px-4 text-sm font-medium text-foreground transition hover:bg-foreground/[0.05] active:scale-[0.98]">
                  Try again
                </button>
              ) : null}
            </div>
          </div>
        ) : null}

        {!loading && !error && pageRows.length === 0 ? (
          rows.length === 0 ? (
            <EmptyState variant="inline" title={empty?.title ?? `No ${noun} yet`} description={empty?.body} action={empty?.action} />
          ) : (
            <EmptyState
              variant="inline"
              icon={Search}
              title={`No ${noun} match these filters`}
              description="Try a different search, or clear the filters."
              action={{
                label: "Clear filters",
                icon: X,
                onClick: () => {
                  setQuery("");
                  setFilters({});
                  goToPage(1);
                },
              }}
            />
          )
        ) : null}
      </div>

      {/* Footer */}
      <footer className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-sm text-muted-foreground">
        <p aria-live="polite">
          {loading
            ? "Loading…"
            : `Showing ${processed.length ? (currentPage - 1) * pageSize + 1 : 0}–${Math.min(currentPage * pageSize, processed.length)} of ${processed.length} ${noun}`}
        </p>
        <nav aria-label={`${label} pages`} className="flex items-center gap-1">
          <button type="button" aria-label="Previous page" disabled={currentPage === 1} onClick={() => goToPage(currentPage - 1)} className="grid h-9 w-9 place-items-center rounded-lg border border-border hover:text-foreground disabled:opacity-40">
            <ChevronLeft className="h-4 w-4" />
          </button>
          <span className="px-2 tabular-nums">
            Page {currentPage} of {pageCount}
          </span>
          <button type="button" aria-label="Next page" disabled={currentPage === pageCount} onClick={() => goToPage(currentPage + 1)} className="grid h-9 w-9 place-items-center rounded-lg border border-border hover:text-foreground disabled:opacity-40">
            <ChevronRight className="h-4 w-4" />
          </button>
          {pageSizeOptions ? (
            <label className="ml-2 flex items-center gap-2">
              Rows
              <select
                value={pageSize}
                onChange={(event) => {
                  setPageSize(Number(event.target.value));
                  goToPage(1);
                }}
                className="h-9 rounded-lg border border-border bg-transparent px-2 text-foreground"
              >
                {pageSizeOptions.map((size) => (
                  <option key={size} value={size}>{size}</option>
                ))}
              </select>
            </label>
          ) : null}
        </nav>
      </footer>

      {/* Floating bulk-action bar */}
      {bulkActions && selectedCount > 0 ? (
        <div
          role="toolbar"
          aria-label={`Actions for ${selectedCount} selected ${noun}`}
          className="fixed bottom-[calc(1.25rem+env(safe-area-inset-bottom)+var(--keyboard-inset))] left-1/2 z-40 flex max-w-[calc(100vw-24px)] -translate-x-1/2 flex-wrap items-center gap-2 rounded-xl border border-border bg-popover px-3 py-2 shadow-floating"
        >
          <span className="px-1 text-sm font-medium text-foreground">{selectedCount} selected</span>
          <span className="h-5 w-px bg-border" aria-hidden="true" />
          {bulkActions(selectedRows, clearSelection)}
          <button type="button" onClick={clearSelection} aria-label="Clear selection" className="grid h-9 w-9 place-items-center rounded-lg text-muted-foreground hover:bg-foreground/[0.06] hover:text-foreground">
            <X className="h-4 w-4" />
          </button>
        </div>
      ) : null}
    </div>
  );
}

/* Small building blocks for bulk bars, so every list looks the same. */

export function BulkButton({
  children,
  onClick,
  tone = "default",
  disabled,
}: {
  children: ReactNode;
  onClick: () => void;
  tone?: "default" | "danger";
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className={cn(
        "inline-flex h-9 items-center gap-1.5 rounded-lg border px-3 text-sm font-medium transition active:scale-[0.98] disabled:opacity-50",
        tone === "danger"
          ? "border-destructive/30 bg-destructive/10 text-destructive hover:bg-destructive/15"
          : "border-border text-foreground hover:bg-foreground/[0.06]",
      )}
    >
      {children}
    </button>
  );
}

export function BulkSelect({
  label,
  options,
  onChange,
}: {
  label: string;
  options: Array<{ value: string; label: string }>;
  onChange: (value: string) => void;
}) {
  return (
    <select
      aria-label={label}
      value=""
      onChange={(event) => {
        if (event.target.value) onChange(event.target.value);
      }}
      className="h-9 rounded-lg border border-border bg-transparent px-2 text-sm text-foreground"
    >
      <option value="" disabled>{label}</option>
      {options.map((option) => (
        <option key={option.value} value={option.value}>{option.label}</option>
      ))}
    </select>
  );
}
