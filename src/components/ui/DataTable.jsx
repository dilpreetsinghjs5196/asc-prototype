import React, { useState, useMemo, useEffect } from 'react';
import { Search, ArrowUpDown, ArrowUp, ArrowDown, Download, ChevronLeft, ChevronRight } from 'lucide-react';
import './DataTable.css';

function parseComparableValue(val) {
  if (val === null || val === undefined) return { type: 'empty', num: NaN, str: '' };
  if (typeof val === 'number') {
    return Number.isFinite(val) ? { type: 'num', num: val, str: String(val) } : { type: 'empty', num: NaN, str: '' };
  }
  if (typeof val === 'boolean') return { type: 'num', num: val ? 1 : 0, str: val ? 'true' : 'false' };
  const s = String(val).trim();
  if (!s || s === '—' || s === '-' || s === 'N/A') return { type: 'empty', num: NaN, str: '' };

  if (/^\d{4}-\d{2}-\d{2}/.test(s)) {
    const ms = Date.parse(s);
    if (Number.isFinite(ms)) return { type: 'num', num: ms, str: s.toLowerCase() };
  }

  const stripped = s.replace(/[$,%\s,]/g, '').replace(/(hrs|hr|min|mins|h|m)$/i, '');
  if (stripped !== '' && !Number.isNaN(Number(stripped)) && /^-?\d+(\.\d+)?$/.test(stripped)) {
    return { type: 'num', num: Number(stripped), str: s.toLowerCase() };
  }

  return { type: 'str', num: NaN, str: s.toLowerCase() };
}

function compareValues(aVal, bVal, dir) {
  const a = parseComparableValue(aVal);
  const b = parseComparableValue(bVal);

  if (a.type === 'empty' && b.type === 'empty') return 0;
  if (a.type === 'empty') return 1;
  if (b.type === 'empty') return -1;

  let cmp = 0;
  if (a.type === 'num' && b.type === 'num') {
    cmp = a.num - b.num;
  } else {
    cmp = a.str.localeCompare(b.str, undefined, { numeric: true, sensitivity: 'base' });
  }
  return dir === 'asc' ? cmp : -cmp;
}

/**
 * Reusable Maestro-styled DataTable with search, multi-type column sorting,
 * page-size selection, pagination, footer totals, and optional CSV export.
 */
export default function DataTable({
  columns = [],
  data = [],
  rowKey,
  defaultSortKey = null,
  defaultSortDir = 'asc',
  defaultPageSize = 25,
  pageSizeOptions = [10, 25, 50, 100],
  searchable = true,
  searchPlaceholder = 'Search table...',
  emptyMessage = 'No matching records found.',
  tableClassName = '',
  containerClassName = '',
  onRowClick = null,
  getRowStyle = null,
  getRowTitle = null,
  footerRow = null,
  exportFileName = null,
  headerActions = null
}) {
  const [searchQuery, setSearchQuery] = useState('');
  const [sortKey, setSortKey] = useState(defaultSortKey);
  const [sortDir, setSortDir] = useState(defaultSortDir);
  const [pageSize, setPageSize] = useState(defaultPageSize);
  const [currentPage, setCurrentPage] = useState(1);

  const safeData = useMemo(() => (Array.isArray(data) ? data : []), [data]);

  const filteredData = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return safeData;
    return safeData.filter((row, idx) =>
      columns.some((col) => {
        if (col.searchable === false) return false;
        const raw = typeof col.searchValue === 'function'
          ? col.searchValue(row, idx)
          : typeof col.sortValue === 'function'
            ? col.sortValue(row, idx)
            : (col.accessor ? row?.[col.accessor] : row?.[col.key]);
        if (raw === null || raw === undefined) return false;
        return String(raw).toLowerCase().includes(q);
      })
    );
  }, [safeData, searchQuery, columns]);

  const sortedData = useMemo(() => {
    if (!sortKey) return filteredData;
    const col = columns.find((c) => (c.key || c.accessor) === sortKey);
    if (!col || col.sortable === false) return filteredData;

    return [...filteredData].sort((a, b) => {
      const aVal = typeof col.sortValue === 'function'
        ? col.sortValue(a)
        : (col.accessor ? a?.[col.accessor] : a?.[col.key]);
      const bVal = typeof col.sortValue === 'function'
        ? col.sortValue(b)
        : (col.accessor ? b?.[col.accessor] : b?.[col.key]);
      return compareValues(aVal, bVal, sortDir);
    });
  }, [filteredData, sortKey, sortDir, columns]);

  const totalItems = sortedData.length;
  const effectivePageSize = pageSize === 'ALL' ? Math.max(1, totalItems) : Number(pageSize) || 25;
  const totalPages = Math.max(1, Math.ceil(totalItems / effectivePageSize));

  useEffect(() => {
    setCurrentPage(1);
  }, [searchQuery, pageSize, safeData.length]);

  useEffect(() => {
    if (currentPage > totalPages) setCurrentPage(totalPages);
  }, [currentPage, totalPages]);

  const pagedData = useMemo(() => {
    if (pageSize === 'ALL') return sortedData;
    const start = (currentPage - 1) * effectivePageSize;
    return sortedData.slice(start, start + effectivePageSize);
  }, [sortedData, currentPage, effectivePageSize, pageSize]);

  const handleSort = (col) => {
    if (col.sortable === false) return;
    const key = col.key || col.accessor;
    if (!key) return;
    if (sortKey === key) {
      setSortDir((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortKey(key);
      setSortDir('asc');
    }
  };

  const handleExportCsv = () => {
    const exportCols = columns.filter((c) => c.exportable !== false);
    const esc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const headers = exportCols.map((c) => esc(c.exportLabel || (typeof c.header === 'string' ? c.header : c.key)));
    const lines = [headers.join(',')];
    sortedData.forEach((row, idx) => {
      lines.push(
        exportCols
          .map((col) => {
            const val = typeof col.exportValue === 'function'
              ? col.exportValue(row, idx)
              : typeof col.sortValue === 'function'
                ? col.sortValue(row, idx)
                : (col.accessor ? row?.[col.accessor] : row?.[col.key]);
            return esc(val);
          })
          .join(',')
      );
    });
    const csv = lines.join('\n');
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `${exportFileName}-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  const startEntry = totalItems === 0 ? 0 : (currentPage - 1) * effectivePageSize + 1;
  const endEntry = pageSize === 'ALL' ? totalItems : Math.min(totalItems, currentPage * effectivePageSize);

  return (
    <div className={`maestro-dt-wrapper ${containerClassName}`}>
      {(searchable || exportFileName || headerActions || safeData.length > 10) && (
        <div className="maestro-dt-toolbar">
          <div className="maestro-dt-left">
            <label className="maestro-dt-length">
              <span>Show</span>
              <select
                value={pageSize}
                onChange={(e) => setPageSize(e.target.value === 'ALL' ? 'ALL' : Number(e.target.value))}
              >
                {pageSizeOptions.map((sz) => (
                  <option key={sz} value={sz}>{sz}</option>
                ))}
                <option value="ALL">All</option>
              </select>
              <span>entries</span>
            </label>
          </div>

          <div className="maestro-dt-right">
            {searchable && (
              <div className="maestro-dt-search">
                <Search size={14} className="maestro-dt-search-icon" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder={searchPlaceholder}
                />
              </div>
            )}
            {exportFileName && (
              <button type="button" className="maestro-dt-btn" onClick={handleExportCsv}>
                <Download size={14} />
                <span>CSV</span>
              </button>
            )}
            {headerActions}
          </div>
        </div>
      )}

      <div className="maestro-dt-scroll">
        <table className={`maestro-dt-table ${tableClassName}`}>
          <thead>
            <tr>
              {columns.map((col, cIdx) => {
                const key = col.key || col.accessor || `col-${cIdx}`;
                const isSortable = col.sortable !== false;
                const isActive = sortKey === key;
                return (
                  <th
                    key={key}
                    className={`${col.headerClassName || ''} ${isSortable ? 'maestro-dt-sortable' : ''} ${col.align === 'right' ? 'text-right' : col.align === 'center' ? 'text-center' : ''}`}
                    title={col.title}
                    onClick={() => handleSort(col)}
                  >
                    <span className="maestro-dt-th-inner">
                      <span>{col.header ?? col.label}</span>
                      {isSortable && (
                        <span className={`maestro-dt-sort-icon ${isActive ? 'active' : ''}`}>
                          {isActive ? (sortDir === 'asc' ? <ArrowUp size={12} /> : <ArrowDown size={12} />) : <ArrowUpDown size={12} />}
                        </span>
                      )}
                    </span>
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {pagedData.length === 0 ? (
              <tr>
                <td colSpan={Math.max(1, columns.length)} className="maestro-dt-empty">
                  {emptyMessage}
                </td>
              </tr>
            ) : (
              pagedData.map((row, idx) => {
                const key = typeof rowKey === 'function' ? rowKey(row, idx) : (row?.[rowKey] ?? row?.id ?? idx);
                return (
                  <tr
                    key={key}
                    onClick={onRowClick ? () => onRowClick(row, idx) : undefined}
                    style={getRowStyle ? getRowStyle(row, idx) : (onRowClick ? { cursor: 'pointer' } : undefined)}
                    title={getRowTitle ? getRowTitle(row, idx) : undefined}
                    className={onRowClick ? 'maestro-dt-clickable-row' : undefined}
                  >
                    {columns.map((col, cIdx) => {
                      const cKey = col.key || col.accessor || `col-${cIdx}`;
                      const cellContent = typeof col.render === 'function'
                        ? col.render(row, idx)
                        : (col.accessor ? row?.[col.accessor] : row?.[col.key]);
                      return (
                        <td
                          key={cKey}
                          className={`${col.cellClassName || ''} ${col.align === 'right' ? 'text-right' : col.align === 'center' ? 'text-center' : ''}`}
                          style={col.cellStyle}
                        >
                          {cellContent}
                        </td>
                      );
                    })}
                  </tr>
                );
              })
            )}
          </tbody>
          {footerRow && <tfoot>{footerRow}</tfoot>}
        </table>
      </div>

      {totalItems > 0 && (
        <div className="maestro-dt-footer">
          <div className="maestro-dt-info">
            Showing <strong>{startEntry}</strong> to <strong>{endEntry}</strong> of <strong>{totalItems}</strong> entries
            {searchQuery.trim() && safeData.length !== totalItems ? ` (filtered from ${safeData.length} total)` : ''}
          </div>
          {totalPages > 1 && pageSize !== 'ALL' && (
            <div className="maestro-dt-pagination">
              <button
                type="button"
                className="maestro-dt-page-btn"
                disabled={currentPage <= 1}
                onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
              >
                <ChevronLeft size={14} />
                <span>Prev</span>
              </button>
              <span className="maestro-dt-page-indicator">
                Page {currentPage} of {totalPages}
              </span>
              <button
                type="button"
                className="maestro-dt-page-btn"
                disabled={currentPage >= totalPages}
                onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
              >
                <span>Next</span>
                <ChevronRight size={14} />
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
