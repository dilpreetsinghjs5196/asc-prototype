/**
 * Browser-local CSV & Print utilities for standalone report views (H1–H9).
 * Neutralizes spreadsheet formula injection and never initiates network requests.
 */

function escapeCsvCell(value) {
  if (value === null || value === undefined) return '';
  let str = String(value);
  // Prefix formula-triggering leading characters on non-numeric strings to prevent CSV injection.
  if (/^[=+\-@]/.test(str) && !/^-\d+(\.\d+)?$/.test(str)) {
    str = `'${str}`;
  }
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

/**
 * Downloads an array of row objects as a UTF-8 BOM CSV file.
 * @param {string} fileName
 * @param {Array<{ key: string, label: string, format?: (val: any, row: object) => any }>} columns
 * @param {Array<object>} rows
 */
export function downloadRowsCsv(fileName, columns = [], rows = []) {
  if (typeof window === 'undefined' || !Array.isArray(columns) || columns.length === 0) return false;
  const header = columns.map((c) => escapeCsvCell(c.label || c.key)).join(',');
  const lines = (Array.isArray(rows) ? rows : []).map((row) =>
    columns
      .map((c) => {
        const raw = typeof c.format === 'function' ? c.format(row?.[c.key], row) : row?.[c.key];
        return escapeCsvCell(raw);
      })
      .join(',')
  );
  const csv = `\uFEFF${[header, ...lines].join('\r\n')}`;
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  try {
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName.endsWith('.csv') ? fileName : `${fileName}.csv`;
    a.rel = 'noopener';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  } finally {
    URL.revokeObjectURL(url);
  }
  return true;
}

/**
 * Triggers browser print dialog with a temporary descriptive document title.
 * @param {string} title
 */
export function printReportView(title) {
  if (typeof window === 'undefined' || typeof window.print !== 'function') return false;
  const prevTitle = typeof document !== 'undefined' ? document.title : '';
  if (typeof document !== 'undefined' && title) {
    document.title = title;
  }
  try {
    window.print();
  } finally {
    if (typeof document !== 'undefined') {
      document.title = prevTitle;
    }
  }
  return true;
}
