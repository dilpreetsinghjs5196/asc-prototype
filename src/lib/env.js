/**
 * src/lib/env.js
 * Centralized, validated environment configuration module for ASCANALYST.
 * Executes synchronously during application bootstrapping.
 */

export class EnvironmentConfigurationError extends Error {
  constructor(message, missingKeys = []) {
    super(message);
    this.name = 'EnvironmentConfigurationError';
    this.missingKeys = missingKeys;
  }
}

const ALLOWED_APP_ENVS = new Set(['development', 'test', 'staging', 'production']);
const PRODUCTION_SUPABASE_REFS = ['isutllqthmakvwgduaos'];
const LEGACY_DEV_SUPABASE_REFS = ['xeqbfrxoozaltcxvitfa'];

/**
 * Validates environment variables from the given source or defaults to runtime environment.
 * @param {Record<string, any>} [envSource] - Optional environment map (for testing).
 * @returns {Object} Validated environment configuration object.
 */
export function validateEnvironment(envSource) {
  const env = envSource || (
    typeof import.meta !== 'undefined' && import.meta.env
      ? import.meta.env
      : (typeof globalThis !== 'undefined' && globalThis.process?.env ? globalThis.process.env : {})
  );

  const missing = [];
  const invalid = [];

  const requiredKeys = ['VITE_SUPABASE_URL', 'VITE_SUPABASE_ANON_KEY'];

  for (const key of requiredKeys) {
    const val = env[key];
    if (!val || typeof val !== 'string' || val.trim() === '' || val === 'placeholder') {
      missing.push(key);
    }
  }

  const rawAppEnv = env.VITE_APP_ENV ? String(env.VITE_APP_ENV).trim().toLowerCase() : '';
  if (rawAppEnv && !ALLOWED_APP_ENVS.has(rawAppEnv)) {
    invalid.push(`VITE_APP_ENV must be one of: ${[...ALLOWED_APP_ENVS].join(', ')}.`);
  }

  // Determine production mode
  const isProduction = Boolean(
    env.PROD === true ||
    rawAppEnv === 'production' ||
    env.NODE_ENV === 'production'
  );
  const appEnv = rawAppEnv || (isProduction ? 'production' : 'development');
  const isLocalDevServer = Boolean(env.DEV === true || env.VITE_DEV_SERVER === 'true');

  const supabaseUrl = env.VITE_SUPABASE_URL;
  if (supabaseUrl && typeof supabaseUrl === 'string') {
    const trimmedUrl = supabaseUrl.trim();
    const isLocalEndpoint =
      trimmedUrl.startsWith('http://127.0.0.1') ||
      trimmedUrl.startsWith('http://localhost');
    const isValidUrl = trimmedUrl.startsWith('https://') || isLocalEndpoint;

    if (!isValidUrl) {
      invalid.push('VITE_SUPABASE_URL must be a valid HTTPS URL or local development endpoint.');
    }

    const explicitProdUrl = env.VITE_PRODUCTION_SUPABASE_URL ? String(env.VITE_PRODUCTION_SUPABASE_URL).trim() : '';
    const pointsToProd =
      PRODUCTION_SUPABASE_REFS.some((ref) => trimmedUrl.includes(ref)) ||
      (explicitProdUrl && trimmedUrl.startsWith(explicitProdUrl));

    // Security guard: Never allow local development, test, staging, or any local Vite dev server to connect to production Supabase
    if ((!isProduction || isLocalDevServer) && pointsToProd) {
      invalid.push('Non-production environment blocked from connecting to production Supabase. Use http://127.0.0.1:54321 or an isolated staging project.');
    }

    // Security guard: Local Vite dev server must use local Supabase unless explicitly allowed for a non-prod sandbox
    if (isLocalDevServer && !isLocalEndpoint && env.VITE_ALLOW_REMOTE_DEV !== 'true') {
      invalid.push('Local development server blocked from connecting to a remote Supabase URL without VITE_ALLOW_REMOTE_DEV=true.');
    }

    // Security guard: In production, disallow legacy development project URL or localhost endpoints
    if (isProduction && LEGACY_DEV_SUPABASE_REFS.some((ref) => trimmedUrl.includes(ref))) {
      invalid.push('Production build detected unauthorized legacy development Supabase project URL.');
    }
    if (isProduction && isLocalEndpoint) {
      invalid.push('Production build cannot target a localhost Supabase endpoint.');
    }
    if (appEnv === 'staging' && LEGACY_DEV_SUPABASE_REFS.some((ref) => trimmedUrl.includes(ref))) {
      invalid.push('Staging environment cannot target legacy development Supabase project URL.');
    }
  }

  if (missing.length > 0 || invalid.length > 0) {
    const errorDetails = [
      missing.length > 0 ? `Missing required environment variables: ${missing.join(', ')}` : '',
      invalid.length > 0 ? `Invalid configuration: ${invalid.join('; ')}` : ''
    ].filter(Boolean).join('. ');

    throw new EnvironmentConfigurationError(errorDetails, missing);
  }

  // In production, demo auth is unconditionally disabled
  const enableDemoAuth = isProduction ? false : env.VITE_ENABLE_DEMO_AUTH === 'true';
  // Patient-identifying exports stay disabled unless explicitly enabled after verification.
  const enablePhiExports = env.VITE_ENABLE_PHI_EXPORTS === 'true';
  // Phase 2 Report Center: off in production until staging validation and deployment approval
  // (VITE_ENABLE_REPORT_CENTER=true); on in development unless explicitly disabled.
  const enableReportCenter = isProduction ? env.VITE_ENABLE_REPORT_CENTER === 'true' : env.VITE_ENABLE_REPORT_CENTER !== 'false';

  return {
    supabaseUrl: env.VITE_SUPABASE_URL?.trim(),
    supabaseAnonKey: env.VITE_SUPABASE_ANON_KEY?.trim(),
    appEnv,
    appVersion: env.VITE_APP_VERSION || '0.0.0',
    isProduction,
    isDevelopment: !isProduction,
    enableDemoAuth,
    enablePhiExports,
    enableReportCenter
  };
}

let cachedEnv = null;
let envError = null;

try {
  cachedEnv = validateEnvironment();
} catch (err) {
  envError = err;
}

export const ENV = cachedEnv || {};
export const ENV_ERROR = envError;
