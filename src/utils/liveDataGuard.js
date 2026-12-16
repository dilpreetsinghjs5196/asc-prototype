import { ENV } from '../lib/env.js';

/**
 * Determines whether synthetic/seed fallback arrays may be displayed.
 * Production builds NEVER permit synthetic financial or clinical fallbacks.
 */
export function isSyntheticFallbackAllowed(envOverride = ENV) {
  if (!envOverride) return false;
  if (envOverride.isProduction || envOverride.appEnv === 'production') {
    return false;
  }
  return Boolean(envOverride.allowSyntheticPreview || envOverride.isTest);
}

/**
 * Returns liveRows when non-empty; otherwise returns syntheticFallback ONLY
 * when isSyntheticFallbackAllowed() is true, else an empty array [].
 */
export function resolveLiveOrEmpty(liveRows, syntheticFallback = [], envOverride = ENV) {
  if (Array.isArray(liveRows) && liveRows.length > 0) {
    return liveRows;
  }
  return isSyntheticFallbackAllowed(envOverride) && Array.isArray(syntheticFallback)
    ? syntheticFallback
    : [];
}
