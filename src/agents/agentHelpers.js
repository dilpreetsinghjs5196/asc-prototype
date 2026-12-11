import { formatSurgeonName, normalizeDate } from '../utils/hospitalUtils.js';

export const normalizeText = (val) => String(val ?? '').trim().toLowerCase().replace(/\s+/g, ' ');

export const normalizeDateStr = (val) => {
    if (!val) return '';
    return normalizeDate(val);
};

export const extractSurgeryCptCodes = (surgery) => {
    if (!surgery) return [];
    const out = [];
    const seen = new Set();

    const addCode = (raw) => {
        const clean = String(raw || '').trim();
        if (clean && !seen.has(clean)) {
            seen.add(clean);
            out.push(clean);
        }
    };

    if (Array.isArray(surgery.surgery_procedures)) {
        surgery.surgery_procedures.forEach((proc) => addCode(proc?.cpt_code ?? proc?.code));
    }

    const rawCodes = surgery.cpt_codes ?? surgery.cptCodes ?? [];
    if (Array.isArray(rawCodes)) {
        rawCodes.forEach((item) => {
            if (item && typeof item === 'object') {
                addCode(item.cpt_code ?? item.code);
            } else {
                addCode(item);
            }
        });
    } else if (typeof rawCodes === 'string') {
        const trimmed = rawCodes.trim();
        if (trimmed.startsWith('[')) {
            try {
                const parsed = JSON.parse(trimmed);
                if (Array.isArray(parsed)) parsed.forEach(addCode);
            } catch {
                trimmed.split(/[,;]+/).forEach(addCode);
            }
        } else {
            trimmed.split(/[,;]+/).forEach(addCode);
        }
    } else if (rawCodes != null) {
        addCode(rawCodes);
    }

    return out;
};

export const isCancelledSurgery = (surgery) => {
    if (!surgery) return false;
    const status = String(surgery.status || '').trim().toLowerCase();
    return status === 'cancelled' || status === 'canceled' || Boolean(surgery.cancelled_at);
};

export const resolveSurgeonRecord = (surgeonInput, surgeonsList = []) => {
    if (!surgeonInput && !Array.isArray(surgeonsList)) return null;
    const list = Array.isArray(surgeonsList) ? surgeonsList : [];

    let rawId = null;
    let rawName = '';
    if (typeof surgeonInput === 'object' && surgeonInput !== null) {
        rawId = surgeonInput.id ?? surgeonInput.surgeon_id ?? null;
        if (surgeonInput.firstname && surgeonInput.lastname) {
            rawName = formatSurgeonName(surgeonInput);
        } else {
            rawName = surgeonInput.name || surgeonInput.doctor_name || surgeonInput.doctor || '';
        }
    } else if (surgeonInput != null) {
        const str = String(surgeonInput).trim();
        if (/^\d+$/.test(str) || /^[0-9a-f]{8}-[0-9a-f]{4}-/i.test(str)) {
            rawId = str;
        } else {
            rawName = str;
        }
    }

    // Also handle CPTAgent legacy convention where surgeon.id might contain a name string
    if (rawId != null && !rawName && typeof rawId === 'string' && !/^\d+$/.test(rawId) && !/^[0-9a-f]{8}-[0-9a-f]{4}-/i.test(rawId)) {
        rawName = rawId;
        rawId = null;
    }

    let matched = null;
    if (rawId != null) {
        matched = list.find((s) => String(s.id) === String(rawId)) || null;
    }
    if (!matched && rawName) {
        const targetNorm = normalizeText(rawName).replace(/^dr\.?\s*/i, '');
        matched = list.find((s) => {
            const formatted = normalizeText(formatSurgeonName(s)).replace(/^dr\.?\s*/i, '');
            const firstLast = normalizeText(`${s.firstname || s.first_name || ''} ${s.lastname || s.last_name || ''}`);
            const direct = normalizeText(s.name || '');
            return formatted === targetNorm || firstLast === targetNorm || direct === targetNorm;
        }) || null;
    }

    const formattedName = matched
        ? formatSurgeonName(matched)
        : (rawName ? (rawName.startsWith('Dr.') ? rawName : formatSurgeonName({ name: rawName })) : null);

    const firstLastName = matched
        ? `${matched.firstname || matched.first_name || ''} ${matched.lastname || matched.last_name || ''}`.trim()
        : null;

    return {
        id: matched?.id ?? rawId ?? null,
        formattedName,
        firstLastName,
        rawName: rawName || formattedName || null,
        record: matched
    };
};

export const getSurgerySurgeonName = (surgery, surgeonsList = []) => {
    if (!surgery) return '';
    if (surgery.surgeons) return formatSurgeonName(surgery.surgeons);
    if (surgery.surgeon_id != null && Array.isArray(surgeonsList)) {
        const found = surgeonsList.find((s) => String(s.id) === String(surgery.surgeon_id));
        if (found) return formatSurgeonName(found);
    }
    return String(surgery.doctorName || surgery.doctor_name || surgery.surgeon_name || surgery.doctor || '').trim();
};

export const parseTimeToMinutes = (timeStr) => {
    if (!timeStr) return null;
    const raw = String(timeStr).trim().toUpperCase();
    const ampmMatch = raw.match(/^(\d{1,2}):(\d{2})(?::\d{2})?\s*(AM|PM)$/);
    if (ampmMatch) {
        let h = parseInt(ampmMatch[1], 10);
        const m = parseInt(ampmMatch[2], 10);
        const meridiem = ampmMatch[3];
        if (meridiem === 'PM' && h < 12) h += 12;
        if (meridiem === 'AM' && h === 12) h = 0;
        return h * 60 + m;
    }
    const hhmmMatch = raw.match(/^(\d{1,2}):(\d{2})(?::\d{2})?$/);
    if (hhmmMatch) {
        const h = parseInt(hhmmMatch[1], 10);
        const m = parseInt(hhmmMatch[2], 10);
        if (h >= 0 && h <= 23 && m >= 0 && m <= 59) {
            return h * 60 + m;
        }
    }
    const compactMatch = raw.match(/^(\d{2})(\d{2})$/);
    if (compactMatch) {
        const h = parseInt(compactMatch[1], 10);
        const m = parseInt(compactMatch[2], 10);
        if (h >= 0 && h <= 23 && m >= 0 && m <= 59) {
            return h * 60 + m;
        }
    }
    return null;
};

export const formatMinutesTo24h = (totalMinutes) => {
    const clamped = ((Math.round(totalMinutes) % 1440) + 1440) % 1440;
    const h = String(Math.floor(clamped / 60)).padStart(2, '0');
    const m = String(clamped % 60).padStart(2, '0');
    return `${h}:${m}`;
};

export const formatMinutesTo12h = (totalMinutes) => {
    const clamped = ((Math.round(totalMinutes) % 1440) + 1440) % 1440;
    const h24 = Math.floor(clamped / 60);
    const m = String(clamped % 60).padStart(2, '0');
    const meridiem = h24 >= 12 ? 'PM' : 'AM';
    const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
    return `${String(h12).padStart(2, '0')}:${m} ${meridiem}`;
};

export const resolvePayerAndContract = (source = {}, payers = [], payerContracts = []) => {
    const payersArr = Array.isArray(payers) ? payers : [];
    const contractsArr = Array.isArray(payerContracts) ? payerContracts : [];

    const payerId = source.payer_id ?? source.payerId ?? null;
    const payerNameRaw = source.payerName || source.payer_name || source.insurance_provider || source.payer_type || source.insurance_type || null;

    let matchedPayer = null;
    if (payerId != null) {
        matchedPayer = payersArr.find((p) => String(p.id) === String(payerId)) || null;
    }
    if (!matchedPayer && payerNameRaw) {
        const norm = normalizeText(payerNameRaw);
        matchedPayer = payersArr.find((p) =>
            normalizeText(p.name) === norm ||
            normalizeText(p.payer_code) === norm ||
            normalizeText(p.payer_type) === norm
        ) || null;
    }

    const resolvedPayerId = matchedPayer?.id ?? payerId ?? null;
    const resolvedPayerName = matchedPayer?.name ?? payerNameRaw ?? null;
    const resolvedCategory = matchedPayer?.payer_category || matchedPayer?.payer_type || source.payer_category || source.payer_type || null;

    let matchedContract = null;
    if (resolvedPayerId != null) {
        matchedContract = contractsArr.find((c) => String(c.payer_id) === String(resolvedPayerId) && c.is_active !== false) || null;
    }
    if (!matchedContract && resolvedPayerName) {
        const normName = normalizeText(resolvedPayerName);
        matchedContract = contractsArr.find((c) => normalizeText(c.payer_name) === normName && c.is_active !== false) || null;
    }

    return {
        payerId: resolvedPayerId,
        payerName: resolvedPayerName,
        payerCategory: resolvedCategory,
        payerCode: matchedPayer?.payer_code || null,
        contractId: matchedContract?.id || null,
        contractName: matchedContract?.contract_name || null,
        contract: matchedContract,
        hasContract: Boolean(matchedContract)
    };
};
