"use client";

import { ReactNode, useEffect, useMemo, useRef, useState } from "react";

export type SelectableColumn<Row> = {
  key: string;
  label: string;
  value: (row: Row) => string | number | null;
  render: (row: Row) => ReactNode;
};

type Props<Row> = {
  rows: Row[];
  columns: SelectableColumn<Row>[];
  rowKey: (row: Row) => string;
  tableKey: "audit" | "self_account" | "backups" | "organizations";
  csrfToken: string;
  actions?: (row: Row) => ReactNode;
  actionLabel?: string;
  emptyMessage?: string;
  minWidth?: number;
  tableClassName?: string;
};

function compareValues(left: string | number | null, right: string | number | null): number {
  if (left === null) return right === null ? 0 : 1;
  if (right === null) return -1;
  if (typeof left === "number" && typeof right === "number") return left - right;
  return String(left).localeCompare(String(right), undefined, { numeric: true, sensitivity: "base" });
}

export function SelectableSortableTable<Row>({
  rows,
  columns,
  rowKey,
  tableKey,
  csrfToken,
  actions,
  actionLabel = "Action",
  emptyMessage = "No rows to show.",
  minWidth = 700,
  tableClassName = ""
}: Props<Row>) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [visibleKeys, setVisibleKeys] = useState<string[]>(columns.map((column) => column.key));
  const [sortKey, setSortKey] = useState(columns[0]?.key ?? "");
  const [sortOrder, setSortOrder] = useState<"asc" | "desc">("asc");
  const [hydrated, setHydrated] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let active = true;
    try {
      void fetch(`/api/v1/auth/account/table-preferences/${tableKey}`, { cache: "no-store" })
        .then(async (response) => {
          if (!response.ok) return null;
          return await response.json() as { visible_columns: string[]; sort_by: string; sort_order: "asc" | "desc" };
        })
        .then((preference) => {
          if (!active) return;
          if (preference) {
            const visible = preference.visible_columns.filter((key) => columns.some((column) => column.key === key));
            if (visible.length) setVisibleKeys(visible);
            if (columns.some((column) => column.key === preference.sort_by)) setSortKey(preference.sort_by);
            setSortOrder(preference.sort_order);
          }
        })
        .catch(() => undefined)
        .finally(() => { if (active) setHydrated(true); });
    } catch {
      setHydrated(true);
    }
    return () => { active = false; };
  }, [tableKey]);

  useEffect(() => {
    if (!hydrated || !csrfToken) return;
    void fetch("/api/v1/auth/account/table-preferences", {
      method: "PATCH",
      headers: { "Content-Type": "application/json", "X-CSRF-Token": csrfToken },
      body: JSON.stringify({ table_key: tableKey, visible_columns: visibleKeys, sort_by: sortKey, sort_order: sortOrder })
    }).catch(() => undefined);
  }, [csrfToken, hydrated, sortKey, sortOrder, tableKey, visibleKeys]);

  useEffect(() => {
    if (!menuOpen) return;
    function dismiss(event: PointerEvent) {
      if (event.target instanceof Node && !menuRef.current?.contains(event.target)) setMenuOpen(false);
    }
    function escape(event: KeyboardEvent) {
      if (event.key === "Escape") setMenuOpen(false);
    }
    document.addEventListener("pointerdown", dismiss);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", dismiss);
      document.removeEventListener("keydown", escape);
    };
  }, [menuOpen]);

  const visibleColumns = columns.filter((column) => visibleKeys.includes(column.key));
  const sortedRows = useMemo(() => {
    const column = columns.find((item) => item.key === sortKey);
    if (!column) return rows;
    return [...rows].sort((left, right) => {
      const result = compareValues(column.value(left), column.value(right));
      return sortOrder === "asc" ? result : -result;
    });
  }, [columns, rows, sortKey, sortOrder]);

  function toggleColumn(key: string) {
    setVisibleKeys((current) => {
      if (current.includes(key)) return current.length === 1 ? current : current.filter((item) => item !== key);
      return [...current, key];
    });
  }

  function sortColumn(key: string) {
    if (sortKey === key) setSortOrder((current) => current === "asc" ? "desc" : "asc");
    else {
      setSortKey(key);
      setSortOrder("asc");
    }
  }

  return <>
    <div className="table-scroll"><table className={`data-table ${tableClassName}`} style={{ minWidth }}>
      <thead><tr>{visibleColumns.map((column) => <th key={column.key} aria-sort={sortKey === column.key ? sortOrder === "asc" ? "ascending" : "descending" : "none"}><button type="button" className="sort-header" aria-label={`Sort by ${column.label}`} onClick={() => sortColumn(column.key)}>{column.label}<span aria-hidden="true">{sortKey === column.key ? sortOrder === "asc" ? "↑" : "↓" : "↕"}</span></button></th>)}<th><div className="action-header column-menu-wrap" ref={menuRef}>{actions ? actionLabel : null}<button type="button" className="table-icon-link column-menu-trigger" aria-label="Choose visible table columns" title="Choose visible columns" aria-expanded={menuOpen} onClick={() => setMenuOpen((open) => !open)}><svg aria-hidden="true" viewBox="0 0 20 20" fill="none"><circle cx="10" cy="10" r="2.4" stroke="currentColor" strokeWidth="1.5" /><path d="M10 2.6v2M10 15.4v2M17.4 10h-2M4.6 10h-2m12.6-5.2-1.4 1.4M6.2 13.8l-1.4 1.4m10.4 0-1.4-1.4m-7.6-7.6L4.8 4.8" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" /></svg></button>{menuOpen && <div className="column-menu" role="group" aria-label="Visible table columns">{columns.map((column) => <label key={column.key}><input type="checkbox" checked={visibleKeys.includes(column.key)} disabled={visibleKeys.includes(column.key) && visibleKeys.length === 1} onChange={() => toggleColumn(column.key)} />{column.label}</label>)}</div>}</div></th></tr></thead>
      <tbody>{sortedRows.map((row) => <tr key={rowKey(row)}>{visibleColumns.map((column) => <td key={column.key}>{column.render(row)}</td>)}<td>{actions ? actions(row) : null}</td></tr>)}</tbody>
    </table></div>
    {sortedRows.length === 0 && emptyMessage && <p className="empty">{emptyMessage}</p>}
  </>;
}
