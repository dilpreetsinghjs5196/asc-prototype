import { supabase } from '../lib/supabase.js';

function isMissingRpcError(err) {
  if (!err) return false;
  const code = String(err.code || '');
  const msg = String(err.message || err.details || '');
  return (
    code === '42883' ||
    code === 'PGRST202' ||
    /could not find the function|does not exist|schema cache/i.test(msg)
  );
}

function isUnavailableEnvError(err) {
  const msg = String(err?.message || '');
  return /without valid environment configuration/i.test(msg);
}

async function callSisRpc(rpcName, params = {}, emptyFallback = []) {
  if (!supabase || typeof supabase.rpc !== 'function') {
    return { ok: false, migrationPending: true, data: emptyFallback, error: 'Supabase client unavailable' };
  }
  let timer = null;
  try {
    const rpcPromise = supabase.rpc(rpcName, params);
    const timeoutPromise = new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error(`RPC ${rpcName} timed out after 8s`)), 8000);
    });
    const { data, error } = await Promise.race([rpcPromise, timeoutPromise]);
    if (timer) { clearTimeout(timer); timer = null; }
    if (error) {
      if (isMissingRpcError(error) || isUnavailableEnvError(error)) {
        return {
          ok: false,
          migrationPending: true,
          data: emptyFallback,
          error: error.message || `${rpcName} not yet deployed (Migration 196)`
        };
      }
      return {
        ok: false,
        migrationPending: false,
        data: emptyFallback,
        error: error.message || `RPC ${rpcName} failed`
      };
    }
    return { ok: true, migrationPending: false, data: data ?? emptyFallback, error: null };
  } catch (err) {
    if (isMissingRpcError(err) || isUnavailableEnvError(err)) {
      return {
        ok: false,
        migrationPending: true,
        data: emptyFallback,
        error: err?.message || `${rpcName} not yet deployed (Migration 196)`
      };
    }
    return {
      ok: false,
      migrationPending: false,
      data: emptyFallback,
      error: err?.message || `RPC ${rpcName} threw an error`
    };
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export async function listCloudStagedBatches(facilityId, { status = null, limit = 25 } = {}) {
  if (!facilityId) return { ok: false, migrationPending: false, data: [], error: 'facilityId is required' };
  const res = await callSisRpc(
    'fn_sis_list_staged_batches',
    { p_facility_id: facilityId, p_status: status, p_limit: limit },
    []
  );
  return { ...res, data: Array.isArray(res.data) ? res.data : [] };
}

export async function getCloudStagedBatch(facilityId, batchId) {
  if (!facilityId || !batchId) {
    return { ok: false, migrationPending: false, data: null, error: 'facilityId and batchId are required' };
  }
  return callSisRpc(
    'fn_sis_get_staged_batch',
    { p_facility_id: facilityId, p_batch_id: batchId },
    null
  );
}

export async function recordCloudBatchReconciliation(
  facilityId,
  batchId,
  { reviewStatus, matchSummary = {}, exceptions = [], syncReceipt = null } = {}
) {
  if (!facilityId || !batchId) {
    return { ok: false, migrationPending: false, data: null, error: 'facilityId and batchId are required' };
  }
  return callSisRpc(
    'fn_sis_record_batch_reconciliation',
    {
      p_facility_id: facilityId,
      p_batch_id: batchId,
      p_review_status: reviewStatus,
      p_match_summary: matchSummary,
      p_exceptions: exceptions,
      p_sync_receipt: syncReceipt
    },
    null
  );
}

export async function resolveStagingException(facilityId, exceptionId, { status, resolutionNote = '' } = {}) {
  if (!facilityId || !exceptionId) {
    return { ok: false, migrationPending: false, data: null, error: 'facilityId and exceptionId are required' };
  }
  return callSisRpc(
    'fn_sis_resolve_exception',
    {
      p_facility_id: facilityId,
      p_exception_id: exceptionId,
      p_status: status,
      p_resolution_note: resolutionNote || null
    },
    null
  );
}

export async function recordManualSisSyncBatch(
  facilityId,
  {
    syncType = 'MANUAL_TRIGGER',
    casesRetrieved = 0,
    casesInserted = 0,
    casesUpdated = 0,
    exceptionsFlagged = 0,
    sha256Seal = '',
    metadata = {}
  } = {}
) {
  if (!facilityId) {
    return { ok: false, migrationPending: false, data: null, error: 'facilityId is required' };
  }
  return callSisRpc(
    'fn_sis_record_manual_sync_batch',
    {
      p_facility_id: facilityId,
      p_sync_type: syncType,
      p_cases_retrieved: casesRetrieved,
      p_cases_inserted: casesInserted,
      p_cases_updated: casesUpdated,
      p_exceptions_flagged: exceptionsFlagged,
      p_sha256_seal: sha256Seal,
      p_metadata: metadata
    },
    null
  );
}

export async function listLiveSisSyncBatches(facilityId, limit = 25) {
  if (!facilityId) return { ok: false, migrationPending: false, data: [], error: 'facilityId is required' };
  const res = await callSisRpc(
    'fn_sis_list_sync_batches',
    { p_facility_id: facilityId, p_limit: limit },
    []
  );
  return { ...res, data: Array.isArray(res.data) ? res.data : [] };
}

export async function listFacilityConnectors(facilityId) {
  if (!facilityId) return { ok: false, migrationPending: false, data: [], error: 'facilityId is required' };
  const res = await callSisRpc('fn_sis_list_connectors', { p_facility_id: facilityId }, []);
  return { ...res, data: Array.isArray(res.data) ? res.data : [] };
}

export async function manageFacilityConnector(
  facilityId,
  { connectorId, facilityDisplayName, userId, enabled = true } = {}
) {
  if (!facilityId || !connectorId || !userId) {
    return { ok: false, migrationPending: false, data: null, error: 'facilityId, connectorId, and userId are required' };
  }
  return callSisRpc(
    'fn_sis_manage_connector',
    {
      p_facility_id: facilityId,
      p_connector_id: connectorId,
      p_facility_display_name: facilityDisplayName,
      p_user_id: userId,
      p_enabled: Boolean(enabled)
    },
    null
  );
}
