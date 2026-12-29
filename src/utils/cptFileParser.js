/**
 * Pure, header-aware parser for CPT / HCPCS Excel & CSV fee schedule files.
 * Handles CMS ASC Addendum AA/BB quarterly files (e.g. "HCPCS Code", "Short Descriptor",
 * "Payment Rate"), custom spreadsheets, "$1,234.56" currency strings, and blank columns.
 */

export function parseCurrencyCell(value) {
  if (value === null || value === undefined || value === '') return null;
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  const cleaned = String(value).replace(/[$,\s]/g, '');
  if (!cleaned) return null;
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : null;
}

export function columnIndexToLetter(idx) {
  let n = Number(idx);
  if (!Number.isInteger(n) || n < 0) return '';
  let out = '';
  while (n >= 0) {
    out = String.fromCharCode((n % 26) + 65) + out;
    n = Math.floor(n / 26) - 1;
  }
  return out;
}

const CODE_HEADER_RE = /^(hcpcs|cpt|cpt\/hcpcs|hcpcs\/cpt)(\s*code)?$|^code$|^procedure\s*code$/i;
const DESC_HEADER_RE = /short\s*desc|long\s*desc|descriptor|description|procedure\s*name|\bdesc\b/i;
const REIMB_HEADER_RE = /payment\s*rate|reimbursement|unadjusted\s*rate|asc\s*rate|medicare\s*rate|allowable|final\s*rate|\brate\b/i;
const GROSS_HEADER_RE = /gross\s*charge|350\s*%|billed\s*charge|\bcharge\b|list\s*price|fee\s*amount/i;

const looksLikeCptCode = (v) => {
  const s = String(v || '').trim();
  return /^[0-9A-Z]{4,7}$/i.test(s) && /\d/.test(s);
};

/**
 * Finds the best header row in the top 20 rows of a sheet matrix.
 */
export function detectCptHeaderAndColumns(rawData = []) {
  const rows = Array.isArray(rawData) ? rawData : [];
  let headerRowIndex = -1;
  let bestScore = 0;
  let maxCols = 0;

  for (let i = 0; i < Math.min(rows.length, 25); i += 1) {
    const row = Array.isArray(rows[i]) ? rows[i] : [];
    if (row.length > maxCols) maxCols = row.length;
    const textCells = row.map((c) => String(c ?? '').replace(/\s+/g, ' ').trim());
    let score = 0;
    if (textCells.some((t) => CODE_HEADER_RE.test(t) || /hcpcs|cpt\s*code/i.test(t))) score += 3;
    if (textCells.some((t) => DESC_HEADER_RE.test(t))) score += 3;
    if (textCells.some((t) => REIMB_HEADER_RE.test(t))) score += 2;
    if (textCells.some((t) => GROSS_HEADER_RE.test(t))) score += 1;
    if (score > bestScore) {
      bestScore = score;
      headerRowIndex = i;
    }
  }

  // Determine first data row
  let dataStartRow = headerRowIndex >= 0 ? headerRowIndex + 1 : 0;
  if (headerRowIndex === -1) {
    for (let i = 0; i < Math.min(rows.length, 25); i += 1) {
      const row = Array.isArray(rows[i]) ? rows[i] : [];
      if (looksLikeCptCode(row[0])) {
        dataStartRow = i;
        break;
      }
    }
    if (dataStartRow === 0 && rows.length > 4) dataStartRow = 4;
  }

  const headerRow = headerRowIndex >= 0 && Array.isArray(rows[headerRowIndex])
    ? rows[headerRowIndex].map((c) => String(c ?? '').replace(/\s+/g, ' ').trim())
    : [];

  for (let i = dataStartRow; i < Math.min(rows.length, dataStartRow + 15); i += 1) {
    const len = Array.isArray(rows[i]) ? rows[i].length : 0;
    if (len > maxCols) maxCols = len;
  }

  const findHeader = (re, exclude = []) => {
    for (let c = 0; c < headerRow.length; c += 1) {
      if (exclude.includes(c)) continue;
      if (headerRow[c] && re.test(headerRow[c])) return c;
    }
    return -1;
  };

  let codeCol = findHeader(CODE_HEADER_RE);
  if (codeCol === -1) {
    // Fallback: first column containing CPT-like codes in sample data rows
    for (let c = 0; c < Math.min(maxCols, 6); c += 1) {
      let hits = 0;
      for (let r = dataStartRow; r < Math.min(rows.length, dataStartRow + 15); r += 1) {
        if (looksLikeCptCode(rows[r]?.[c])) hits += 1;
      }
      if (hits >= 3) {
        codeCol = c;
        break;
      }
    }
    if (codeCol === -1) codeCol = 0;
  }

  let descriptionCol = findHeader(DESC_HEADER_RE, [codeCol]);
  const sampleRows = rows.slice(dataStartRow, dataStartRow + 25).filter((r) => Array.isArray(r) && looksLikeCptCode(r[codeCol]));

  // Check if matched descriptionCol is actually mostly blank — if so, look for real text column!
  const nonEmptyTextCount = (colIdx) => {
    if (colIdx < 0) return 0;
    let count = 0;
    for (const r of sampleRows) {
      const val = String(r[colIdx] ?? '').trim();
      if (val.length >= 4 && /[a-z]/i.test(val) && !/^[0-9$,.\-\s]+$/.test(val)) {
        count += 1;
      }
    }
    return count;
  };

  if (descriptionCol === -1 || nonEmptyTextCount(descriptionCol) === 0) {
    let bestTextCol = -1;
    let bestTextScore = 0;
    for (let c = 0; c < Math.min(maxCols, 8); c += 1) {
      if (c === codeCol) continue;
      const hits = nonEmptyTextCount(c);
      if (hits > 0) {
        // Prefer longer descriptive strings over 1-word codes like "A2" / "G2"
        let avgLen = 0;
        let seen = 0;
        for (const r of sampleRows) {
          const s = String(r[c] ?? '').trim();
          if (s) { avgLen += s.length; seen += 1; }
        }
        const meanLen = seen > 0 ? avgLen / seen : 0;
        const score = hits * Math.min(meanLen, 40);
        if (meanLen >= 6 && score > bestTextScore) {
          bestTextScore = score;
          bestTextCol = c;
        }
      }
    }
    if (bestTextCol >= 0) {
      descriptionCol = bestTextCol;
    } else if (descriptionCol === -1) {
      descriptionCol = 1;
    }
  }

  let reimbursementCol = findHeader(REIMB_HEADER_RE, [codeCol, descriptionCol]);
  if (reimbursementCol === -1) {
    reimbursementCol = 5 < maxCols ? 5 : -1;
  }

  let grossChargeCol = findHeader(GROSS_HEADER_RE, [codeCol, descriptionCol, reimbursementCol]);
  if (grossChargeCol === -1 && 7 < maxCols && reimbursementCol !== 7) {
    // Only auto-use column H if sample rows actually contain numeric values there
    const numericHits = sampleRows.filter((r) => parseCurrencyCell(r[7]) !== null).length;
    if (numericHits > 0) grossChargeCol = 7;
  }

  const columns = Array.from({ length: maxCols }, (_, idx) => ({
    index: idx,
    letter: columnIndexToLetter(idx),
    header: headerRow[idx] || `Column ${columnIndexToLetter(idx)}`
  }));

  return {
    headerRowIndex,
    dataStartRow,
    columns,
    mapping: {
      codeCol,
      descriptionCol,
      reimbursementCol,
      grossChargeCol
    }
  };
}

/**
 * Extracts normalized CPT preview rows using the detected or user-overridden column mapping.
 */
export function parseCptRowsWithMapping(rawData = [], { dataStartRow = 0, mapping, effectiveDate = '', terminationDate = null } = {}) {
  const rows = Array.isArray(rawData) ? rawData : [];
  const { codeCol = 0, descriptionCol = -1, reimbursementCol = 5, grossChargeCol = -1 } = mapping || {};
  const parsed = [];

  for (let i = Math.max(0, dataStartRow); i < rows.length; i += 1) {
    const row = rows[i];
    if (!Array.isArray(row)) continue;
    const code = String(row[codeCol] ?? '').trim();
    if (!code || !looksLikeCptCode(code)) continue;

    const description = descriptionCol >= 0 && row[descriptionCol] != null
      ? String(row[descriptionCol]).replace(/\s+/g, ' ').trim()
      : '';

    const reimbursement = reimbursementCol >= 0 ? parseCurrencyCell(row[reimbursementCol]) : null;
    let grossCharge = grossChargeCol >= 0 ? parseCurrencyCell(row[grossChargeCol]) : null;
    if ((grossCharge === null || Number.isNaN(grossCharge)) && reimbursement !== null) {
      grossCharge = Math.round(reimbursement * 3.5);
    }

    if (grossCharge !== null && Number.isFinite(grossCharge)) {
      parsed.push({
        code,
        description,
        reimbursement: reimbursement !== null && Number.isFinite(reimbursement) ? reimbursement : 0,
        gross_charge: grossCharge,
        effective_date: effectiveDate,
        termination_date: terminationDate || null
      });
    }
  }

  return parsed;
}
