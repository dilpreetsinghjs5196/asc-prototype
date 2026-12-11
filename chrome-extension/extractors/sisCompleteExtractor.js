/**
 * Pure DOM/ARIA/Calendar/Schedule-Grid Extractor for SIS Complete Cloud EHR (e.g., e05.siscomplete.cloud).
 * Safely inspects standard <table>, ARIA [role="grid"], positioned Schedule Grid room tiles,
 * and block calendar cards inside the active logged-in browser document strictly on click.
 */
(function initSisCompleteExtractor(globalScope) {
  const cleanText = (el) => String(el?.textContent || '').replace(/\s+/g, ' ').trim();

  function collectAccessibleDocs(rootDoc) {
    const docs = [rootDoc];
    try {
      const frames = rootDoc.querySelectorAll('iframe');
      frames.forEach((frame) => {
        try {
          if (frame.contentDocument) docs.push(frame.contentDocument);
        } catch {
          // Skip cross-origin frames safely
        }
      });
    } catch {
      // Ignore frame inspection failure
    }
    return docs;
  }

  function parseScheduleHeaderDate(doc) {
    try {
      const candidates = doc.querySelectorAll('button, span, div, h1, h2, h3, [class*="date"], [class*="Date"]');
      for (const el of candidates) {
        if (el.children && el.children.length > 3) continue;
        const txt = cleanText(el);
        if (!txt || txt.length > 60) continue;
        // e.g. "Wednesday (December 02, 2026)" or "December 02, 2026"
        const longMatch = txt.match(/([A-Za-z]+\s+\d{1,2},\s+\d{4})/);
        if (longMatch) {
          const d = new Date(longMatch[1]);
          if (!Number.isNaN(d.getTime())) {
            const yyyy = d.getFullYear();
            const mm = String(d.getMonth() + 1).padStart(2, '0');
            const dd = String(d.getDate()).padStart(2, '0');
            return `${yyyy}-${mm}-${dd}`;
          }
        }
        const slashMatch = txt.match(/\b(\d{1,2})\/(\d{1,2})\/(\d{4})\b/);
        if (slashMatch) {
          return `${slashMatch[3]}-${String(slashMatch[1]).padStart(2, '0')}-${String(slashMatch[2]).padStart(2, '0')}`;
        }
      }
    } catch {
      // Ignore parse failures on mock DOM
    }
    return new Date().toISOString().slice(0, 10);
  }

  function flipLastFirst(nameStr) {
    const s = String(nameStr || '').trim();
    if (!s.includes(',')) return s;
    const parts = s.split(',').map((p) => p.trim()).filter(Boolean);
    if (parts.length >= 2) return `${parts[1]} ${parts[0]}`.trim();
    return s;
  }

  function formatMinutesAsHHMM(totalMins) {
    const clamped = Math.max(0, Math.min(23 * 60 + 59, Math.round(totalMins)));
    const h = Math.floor(clamped / 60);
    const m = clamped % 60;
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
  }

  function parseScheduleTileLines(rawLines) {
    const lines = rawLines.map((l) => l.trim()).filter(Boolean);
    let patientName = '';
    let procedureName = '';
    let surgeonName = '';
    let caseNumber = '';
    const cptCodes = [];

    lines.forEach((line) => {
      if (/\d{2}\/\d{2}\/\d{4}|\b\d{1,3}\s*Yrs?\b/i.test(line)) {
        // Patient line: e.g. "Varlan, William 05/04/1965 61 Yrs"
        const withoutDob = line.replace(/\d{2}\/\d{2}\/\d{4}.*$/, '').trim();
        patientName = flipLastFirst(withoutDob);
      } else if (/^(Male|Female|Other|Unknown)$/i.test(line)) {
        // Sex line - skip storing raw demographic tag separately
      } else if (/^\d{4,6}$/.test(line)) {
        if (/^\d{5}$/.test(line)) cptCodes.push(line);
        else caseNumber = line;
      } else if (
        /^[A-Z][A-Za-z'-]+,\s*[A-Z][A-Za-z'-]+(?:\s+[A-Z]\.?)?$/.test(line)
        && !/\b(LEFT|RIGHT|BILATERAL|ARTHROSCOPY|REPAIR|RECONSTRUCTION|CATARACT|RELEASE)\b/i.test(line)
      ) {
        surgeonName = flipLastFirst(line);
      } else if (!procedureName && line.length >= 4) {
        procedureName = line;
      }
    });

    return { patientName, procedureName, surgeonName, caseNumber, cptCodes };
  }

  function extractScheduleGridEntities(doc, activeDate) {
    const cases = [];
    const blocks = [];
    if (typeof doc.querySelectorAll !== 'function') return { cases, blocks };

    try {
      const roomHeaders = [];
      const timeRows = [];
      const allEls = Array.from(doc.querySelectorAll('div, span, th, td, p, label'));

      allEls.forEach((el) => {
        if (typeof el.getBoundingClientRect !== 'function') return;
        if (el.children && el.children.length > 2) return;
        const txt = cleanText(el);
        if (!txt || txt.length > 24) return;

        const rect = el.getBoundingClientRect();
        if (!rect || rect.width <= 0 || rect.height <= 0) return;

        // Room header e.g. "OR 1", "OR 2 1", "OR 4 2", "PR 1"
        const roomMatch = txt.match(/^((?:OR|PR|GI)\s*-?\s*\d{1,2})(?:\s+\d+)?$/i);
        if (roomMatch && rect.height <= 75) {
          roomHeaders.push({
            roomName: roomMatch[1].toUpperCase().replace(/\s+/g, ' ').replace('-', ' '),
            left: rect.left,
            right: rect.right,
            centerX: (rect.left + rect.right) / 2,
            top: rect.top
          });
          return;
        }

        // Left-axis time labels e.g. "16:30", "17:00"
        const timeMatch = txt.match(/^(\d{2}):(\d{2})$/);
        if (timeMatch && rect.width <= 120) {
          const mins = parseInt(timeMatch[1], 10) * 60 + parseInt(timeMatch[2], 10);
          timeRows.push({
            mins,
            top: rect.top,
            bottom: rect.bottom,
            height: rect.height
          });
        }
      });

      if (roomHeaders.length === 0) return { cases, blocks };

      const sortedTimes = timeRows.sort((a, b) => a.top - b.top);
      let minsPerPx = 0.45;
      let anchorTop = sortedTimes[0]?.top ?? 0;
      let anchorMins = sortedTimes[0]?.mins ?? 450;
      if (sortedTimes.length >= 2) {
        const dy = sortedTimes[sortedTimes.length - 1].top - sortedTimes[0].top;
        const dm = sortedTimes[sortedTimes.length - 1].mins - sortedTimes[0].mins;
        if (dy > 20 && dm > 0) {
          minsPerPx = dm / dy;
        }
      }

      const seenTileKeys = new Set();
      allEls.forEach((el) => {
        if (typeof el.getBoundingClientRect !== 'function') return;
        const rect = el.getBoundingClientRect();
        if (!rect || rect.height < 28 || rect.width < 55) return;

        // Find matching OR column horizontally
        const tileCenterX = (rect.left + rect.right) / 2;
        const matchedRoom = roomHeaders.find(
          (rh) => rect.top > rh.top + 8 && tileCenterX >= rh.left - 20 && tileCenterX <= rh.right + 20 && rect.width <= (rh.right - rh.left) * 2.2
        );
        if (!matchedRoom) return;

        const style = typeof globalScope?.getComputedStyle === 'function' ? globalScope.getComputedStyle(el) : null;
        const bg = style?.backgroundColor || '';
        const hasColoredFill = bg && bg !== 'rgba(0, 0, 0, 0)' && bg !== 'transparent' && bg !== 'rgb(255, 255, 255)';
        const innerLines = String(el.innerText || el.textContent || '')
          .split(/\r?\n/)
          .map((l) => l.trim())
          .filter(Boolean);

        if (!hasColoredFill && innerLines.length < 2) return;

        const key = `${matchedRoom.roomName}:${Math.round(rect.top)}:${innerLines.join('|').slice(0, 40)}`;
        if (seenTileKeys.has(key)) return;
        seenTileKeys.add(key);

        const startMins = sortedTimes.length > 0
          ? anchorMins + (rect.top - anchorTop) * minsPerPx
          : 450;
        const durMins = sortedTimes.length > 0
          ? Math.max(15, Math.round((rect.height * minsPerPx) / 5) * 5)
          : 60;
        const roundedStart = Math.round(startMins / 5) * 5;
        const startTime = formatMinutesAsHHMM(roundedStart);
        const endTime = formatMinutesAsHHMM(roundedStart + durMins);

        const parsed = parseScheduleTileLines(innerLines);
        if (parsed.patientName || parsed.procedureName || parsed.caseNumber) {
          cases.push({
            id: `sis-grid-case-${cases.length + 1}`,
            caseNumber: parsed.caseNumber,
            date: activeDate,
            orRoom: matchedRoom.roomName,
            surgeonName: parsed.surgeonName || 'Attending Surgeon',
            patientName: parsed.patientName,
            procedureName: parsed.procedureName || 'Surgical Procedure',
            cptCodes: parsed.cptCodes,
            startTime,
            endTime,
            durationMinutes: durMins,
            status: 'Scheduled'
          });
        } else if (hasColoredFill) {
          blocks.push({
            id: `sis-grid-blk-${blocks.length + 1}`,
            roomName: matchedRoom.roomName,
            ownerName: parsed.surgeonName || cleanText(el) || 'Reserved Block',
            date: activeDate,
            startTime,
            endTime,
            recurrence: 'ONE_TIME'
          });
        }
      });
    } catch {
      // Fall back cleanly if DOM lacks layout metrics (e.g. unit test mocks)
    }

    return { cases, blocks };
  }

  function isSummaryRow(cells, rowEl) {
    try {
      if (rowEl && typeof rowEl.closest === 'function' && rowEl.closest('tfoot')) {
        return true;
      }
      const rowClass = (typeof rowEl?.getAttribute === 'function' ? rowEl.getAttribute('class') : '') || '';
      if (/\b(total|summary|footer|grand-total|subtotal)\b/i.test(rowClass)) {
        return true;
      }
    } catch {
      // Ignore mock DOM limitations
    }
    const nonEmpty = (cells || []).map((c) => String(c || '').trim()).filter(Boolean);
    if (nonEmpty.length === 0) return false;
    const first = nonEmpty[0];
    if (/^(grand\s*)?(sub[-\s]?)?totals?:?$/i.test(first)) return true;
    if (/^(summary|page\s+total|report\s+total|all\s+totals?):?$/i.test(first)) return true;
    if (/^(grand\s*)?totals?\s*(\(|:|-)/i.test(first)) return true;
    return false;
  }

  function extractHtmlTables(doc) {
    const tables = [];
    if (!doc || typeof doc.querySelectorAll !== 'function') return tables;
    doc.querySelectorAll('table').forEach((table) => {
      const headerEls = Array.from(table.querySelectorAll('thead th, tr:first-child th, tr:first-child td'));
      const headers = headerEls.map(cleanText).filter(Boolean);
      const allRows = Array.from(table.querySelectorAll('tbody tr, tr'));
      const bodyRows = table.querySelector('thead') ? allRows : allRows.slice(1);

      const rows = [];
      const summaryRows = [];

      bodyRows.forEach((tr) => {
        const cells = Array.from(tr.querySelectorAll('td, th')).map(cleanText);
        if (cells.length === 0 || cells.every((c) => !c)) return;
        const obj = {};
        cells.forEach((val, idx) => {
          obj[headers[idx] || `col_${idx}`] = val;
        });
        if (isSummaryRow(cells, tr)) {
          summaryRows.push({ ...obj, isSummaryRow: true });
        } else {
          rows.push(obj);
        }
      });

      if (rows.length > 0 && (headers.length > 0 || rows.length > 0)) {
        const entry = { headers: headers.length ? headers : Object.keys(rows[0]), rows };
        if (summaryRows.length > 0) entry.summaryRows = summaryRows;
        tables.push(entry);
      }
    });
    return tables;
  }

  function extractAriaGrids(doc) {
    const grids = [];
    if (!doc || typeof doc.querySelectorAll !== 'function') return grids;
    doc.querySelectorAll('[role="grid"], [role="table"]').forEach((grid) => {
      const headerEls = Array.from(grid.querySelectorAll('[role="columnheader"]'));
      const headers = headerEls.map(cleanText).filter(Boolean);
      const rowEls = Array.from(grid.querySelectorAll('[role="row"]')).filter(
        (r) => r.querySelectorAll('[role="gridcell"], [role="cell"]').length > 0
      );

      const rows = [];
      const summaryRows = [];

      rowEls.forEach((r) => {
        const cells = Array.from(r.querySelectorAll('[role="gridcell"], [role="cell"]')).map(cleanText);
        if (cells.every((c) => !c)) return;
        const obj = {};
        cells.forEach((val, idx) => {
          obj[headers[idx] || `col_${idx}`] = val;
        });
        if (isSummaryRow(cells, r)) {
          summaryRows.push({ ...obj, isSummaryRow: true });
        } else {
          rows.push(obj);
        }
      });

      if (rows.length > 0) {
        const entry = { headers: headers.length ? headers : Object.keys(rows[0]), rows };
        if (summaryRows.length > 0) entry.summaryRows = summaryRows;
        grids.push(entry);
      }
    });
    return grids;
  }

  function detectSisTrackerContext(doc, sourceUrl = '', tables = []) {
    const headerText = (Array.isArray(tables) ? tables : [])
      .flatMap((t) => (Array.isArray(t?.headers) ? t.headers : []))
      .map((h) => String(h || '').toLowerCase().trim())
      .filter(Boolean)
      .join(' | ');

    let headingText = '';
    try {
      if (doc && typeof doc.querySelectorAll === 'function') {
        const headingEls = doc.querySelectorAll(
          'h1, h2, h3, .breadcrumb, [role="heading"], [class*="page-title"], [class*="header-title"]'
        );
        headingText = Array.from(headingEls || [])
          .slice(0, 10)
          .map(cleanText)
          .filter(Boolean)
          .join(' | ')
          .toLowerCase();
      }
    } catch {
      // Ignore mock DOM heading query failure
    }

    const pageContext = [
      String(doc?.title || '').toLowerCase(),
      String(sourceUrl || '').toLowerCase(),
      headingText
    ].filter(Boolean).join(' | ');

    // 1. Header-driven classification (most reliable for multi-table or embedded views)
    if (headerText) {
      if (/\b(remit(tance)?|era\b|835|eob|carc|rarc|check\s*(#|no|number|date)|eft|payment\s*post|paid\s*date|contractual\s*adj)\b/.test(headerText)) {
        return 'REMITTANCE_POSTING';
      }
      if (
        /\b(statement\s*(date|id|#|no|number|status|sent)|guarantor|dunning)\b/.test(headerText)
        || (/\bpatient\s*(due|resp|responsibility|portion|balance)\b/.test(headerText) && /\bstatement\b/.test(headerText))
      ) {
        return 'PATIENT_STATEMENTS';
      }
      if (
        /\b(reconcil|ins(urance)?\s*balance|patient\s*balance|open\s*balance|remaining\s*bal|credit\s*balance|variance|unreconciled)\b/.test(headerText)
        || (/\bbalance\b/.test(headerText) && /\b(paid|pending|write[\s-]?off|billed)\b/.test(headerText))
      ) {
        return 'BALANCE_RECONCILIATION';
      }
      if (/\b(prior\s*auth|pre[-\s]?auth|pre[-\s]?cert|clearance|h&p|labs?\s*clear|ekg|eligibility|benefit\s*verif|copay\s*collect)\b/.test(headerText)) {
        return 'FINANCIAL_CLEARANCE';
      }
      if (
        /\b(claim\s*(#|id|no|number|status)|billed\s*(amt|amount)|charge\s*(amt|amount)|primary\s*payer|payer\s*name|insurance\s*(paid|pending|billed)|submission\s*date|icn)\b/.test(headerText)
        || (/\b(billed|charge|claim|payer|reimb|allowed)\b/.test(headerText) && !/\b(block\s*start|wheels\s*in|or\s*room)\b/.test(headerText))
      ) {
        return 'INSURANCE_BILLING';
      }
      if (
        /\b(block\s*(start|end|time|owner)|release\s*lead|recurrence|allocated)\b/.test(headerText)
        || (/\b(room|or|suite)\b/.test(headerText) && /\b(start|time)\b/.test(headerText) && /\b(end|until|release)\b/.test(headerText) && !/\b(patient|mrn|cpt|case)\b/.test(headerText))
      ) {
        return 'BLOCK_SCHEDULE';
      }
      if (/\b(case\s*(id|#|number)|dos|date\s*of\s*service|wheels\s*(in|out)|or\s*room)\b/.test(headerText)) {
        return 'SCHEDULE_GRID';
      }
    }

    // 2. Page title / URL / heading fallback
    if (pageContext) {
      if (/remittance|remit\s*posting|\bera\b|835|eob|payment\s*posting/.test(pageContext)) {
        return 'REMITTANCE_POSTING';
      }
      if (/patient\s*statement|statement\s*(tracker|history|queue|batch)|guarantor\s*statement/.test(pageContext)) {
        return 'PATIENT_STATEMENTS';
      }
      if (/reconcil|patient\s*balance|account\s*balance|ar\s*balance/.test(pageContext)) {
        return 'BALANCE_RECONCILIATION';
      }
      if (/financial\s*clearance|pre[-\s]?op\s*clearance|surgical\s*clearance|prior\s*auth|eligibility/.test(pageContext)) {
        return 'FINANCIAL_CLEARANCE';
      }
      if (/insurance\s*billing|billing\s*tracker|claim\s*(tracker|queue|worklist|status)|charge\s*entry/.test(pageContext)) {
        return 'INSURANCE_BILLING';
      }
      if (/block\s*schedule|or\s*block|block\s*template|block\s*utilization/.test(pageContext)) {
        return 'BLOCK_SCHEDULE';
      }
      if (/schedule\s*grid|case\s*schedule|daily\s*schedule|surgical\s*case\s*log|or\s*schedule/.test(pageContext)) {
        return 'SCHEDULE_GRID';
      }
    }

    return null;
  }

  function extractPaginationInfo(doc) {
    if (!doc || typeof doc.querySelectorAll !== 'function') return null;

    try {
      const containers = Array.from(doc.querySelectorAll(
        '[role="navigation"], .pagination, .pager, .k-pager-wrap, .k-pager-info, .dataTables_paginate, .dataTables_info, [class*="paginat"], [class*="pager"], [aria-label*="page" i], [aria-label*="paginat" i]'
      ) || []);

      if (containers.length === 0) return null;

      let currentPage = null;
      let totalPages = null;
      let totalRecords = null;
      let pageSize = null;
      let hasNextPage = false;
      let hasPrevPage = false;
      let summary = null;

      const isElDisabled = (el) => {
        if (!el) return true;
        if (el.disabled === true) return true;
        const ariaDisabled = typeof el.getAttribute === 'function' ? el.getAttribute('aria-disabled') : null;
        if (String(ariaDisabled).toLowerCase() === 'true') return true;
        const cls = typeof el.getAttribute === 'function' ? (el.getAttribute('class') || '') : '';
        return /\b(disabled|k-state-disabled|is-disabled)\b/i.test(cls);
      };

      containers.forEach((container) => {
        const text = cleanText(container);
        if (!text) return;

        if (!summary && /(page\s+\d+|showing\s+\d+|\bof\s+\d+\s*(items|records|rows|entries|results)?)/i.test(text) && text.length <= 120) {
          summary = text;
        }

        const pageOfMatch = text.match(/\bpage\s+(\d+)\s*(?:of|\/)\s*(\d+)\b/i);
        if (pageOfMatch) {
          currentPage = currentPage ?? parseInt(pageOfMatch[1], 10);
          totalPages = totalPages ?? parseInt(pageOfMatch[2], 10);
        }

        const rangeMatch = text.match(/\b(\d+)\s*[-–to]+\s*(\d+)\s+of\s+(\d[\d,]*)\b/i);
        if (rangeMatch) {
          const startIdx = parseInt(rangeMatch[1], 10);
          const endIdx = parseInt(rangeMatch[2], 10);
          const total = parseInt(rangeMatch[3].replace(/,/g, ''), 10);
          if (!Number.isNaN(total)) totalRecords = totalRecords ?? total;
          if (!Number.isNaN(startIdx) && !Number.isNaN(endIdx) && endIdx >= startIdx) {
            pageSize = pageSize ?? (endIdx - startIdx + 1);
          }
        } else {
          const totalMatch = text.match(/\b(?:total|records|items|entries|rows)\s*:?\s*(\d[\d,]*)\b/i);
          if (totalMatch) {
            const total = parseInt(totalMatch[1].replace(/,/g, ''), 10);
            if (!Number.isNaN(total)) totalRecords = totalRecords ?? total;
          }
        }

        if (typeof container.querySelectorAll === 'function') {
          const activeEls = Array.from(container.querySelectorAll('[aria-current="page"], .active, .k-state-selected') || []);
          for (const activeEl of activeEls) {
            const num = parseInt(cleanText(activeEl), 10);
            if (!Number.isNaN(num) && num > 0) {
              currentPage = currentPage ?? num;
              break;
            }
          }

          const navBtns = Array.from(container.querySelectorAll('button, a, [role="button"]') || []);
          navBtns.forEach((btn) => {
            const label = [
              cleanText(btn),
              typeof btn.getAttribute === 'function' ? btn.getAttribute('aria-label') : '',
              typeof btn.getAttribute === 'function' ? btn.getAttribute('title') : ''
            ].filter(Boolean).join(' ').toLowerCase();

            if (/\bnext\b|›|»/.test(label) && !isElDisabled(btn)) {
              hasNextPage = true;
            }
            if (/\bprev(ious)?\b|‹|«/.test(label) && !isElDisabled(btn)) {
              hasPrevPage = true;
            }
          });

          if (pageSize === null) {
            const selects = Array.from(container.querySelectorAll('select') || []);
            for (const sel of selects) {
              const val = parseInt(String(sel.value || ''), 10);
              if (!Number.isNaN(val) && val > 0) {
                pageSize = val;
                break;
              }
            }
          }
        }
      });

      if (currentPage === null && totalPages === null && totalRecords === null && !hasNextPage && !hasPrevPage) {
        return null;
      }

      return {
        currentPage,
        totalPages,
        totalRecords,
        pageSize,
        hasNextPage,
        hasPrevPage,
        summary
      };
    } catch {
      return null;
    }
  }

  function extractCalendarBlocks(doc) {
    const blocks = [];
    const candidates = doc.querySelectorAll(
      '[data-block-id], [data-schedule-block], .block-card, .schedule-block, .or-block-card'
    );
    candidates.forEach((el, idx) => {
      const text = cleanText(el);
      if (!text) return;
      const room = el.getAttribute('data-room') || el.closest('[data-room]')?.getAttribute('data-room') || '';
      const date = el.getAttribute('data-date') || el.closest('[data-date]')?.getAttribute('data-date') || '';
      const timeMatch = text.match(/(\d{1,2}:\d{2}(?:\s*[AP]M)?)\s*[-–to]+\s*(\d{1,2}:\d{2}(?:\s*[AP]M)?)/i);
      const surgeonMatch = text.match(/Dr\.?\s+[A-Z][a-z]+(?:\s+[A-Z][a-z]+)+/);
      blocks.push({
        id: el.getAttribute('data-block-id') || `dom-blk-${idx + 1}`,
        roomName: room || 'OR 1',
        ownerName: surgeonMatch ? surgeonMatch[0] : text.split(/[-–\d]/)[0].trim(),
        date: date || null,
        startTime: timeMatch ? timeMatch[1].trim() : '07:30',
        endTime: timeMatch ? timeMatch[2].trim() : '15:30',
        rawText: text
      });
    });
    return blocks;
  }

  function extractSisCompleteFromDocument(doc, sourceUrl = '') {
    const resolvedUrl = sourceUrl || (typeof window !== 'undefined' ? window.location.href : '');
    const docs = collectAccessibleDocs(doc || document);
    const tables = [];
    const blocks = [];
    const cases = [];
    let isLikelyLoginScreen = false;
    let pagination = null;

    docs.forEach((d) => {
      if (typeof d?.querySelector === 'function' && d.querySelector('input[type="password"]')) {
        isLikelyLoginScreen = true;
      }

      const docTables = [
        ...extractHtmlTables(d),
        ...extractAriaGrids(d)
      ].map((tbl) => ({
        ...tbl,
        detectedTracker: detectSisTrackerContext(d, resolvedUrl, [tbl])
      }));
      tables.push(...docTables);

      blocks.push(...extractCalendarBlocks(d));

      const activeDate = parseScheduleHeaderDate(d);
      const gridData = extractScheduleGridEntities(d, activeDate);
      cases.push(...gridData.cases);
      blocks.push(...gridData.blocks);

      if (!pagination) {
        pagination = extractPaginationInfo(d);
      }
    });

    const totalRows = tables.reduce((sum, t) => sum + t.rows.length, 0) + blocks.length + cases.length;
    let detectedTracker = detectSisTrackerContext(doc, resolvedUrl, tables);
    if (!detectedTracker) {
      if (cases.length > 0) detectedTracker = 'SCHEDULE_GRID';
      else if (blocks.length > 0) detectedTracker = 'BLOCK_SCHEDULE';
    }

    return {
      extractorVersion: '1.2.0',
      sourcePlatform: 'SIS_COMPLETE',
      sourceUrl: resolvedUrl,
      pageTitle: doc?.title || '',
      capturedAt: new Date().toISOString(),
      isLikelyLoginScreen: isLikelyLoginScreen && totalRows === 0,
      detectedTracker,
      pagination,
      rawTablesCount: tables.length,
      totalRowsDetected: totalRows,
      tables,
      blocks,
      cases
    };
  }

  extractSisCompleteFromDocument.detectSisTrackerContext = detectSisTrackerContext;
  extractSisCompleteFromDocument.extractPaginationInfo = extractPaginationInfo;
  extractSisCompleteFromDocument.isSummaryRow = isSummaryRow;

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = {
      extractSisCompleteFromDocument,
      parseScheduleTileLines,
      flipLastFirst,
      detectSisTrackerContext,
      extractPaginationInfo,
      isSummaryRow
    };
  }
  if (globalScope) {
    globalScope.__ASC_SIS_EXTRACTOR__ = extractSisCompleteFromDocument;
  }
})(typeof window !== 'undefined' ? window : globalThis);
