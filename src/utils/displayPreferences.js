export const FONT_SCALE_MIN = 85;
export const FONT_SCALE_MAX = 125;
export const FONT_SCALE_STEP = 5;
export const DEFAULT_FONT_SCALE = 100;

export const BRIGHTNESS_MIN = 70;
export const BRIGHTNESS_MAX = 130;
export const BRIGHTNESS_STEP = 5;
export const DEFAULT_BRIGHTNESS = 100;

export const DEFAULT_DISPLAY_PREFS = {
  fontScale: DEFAULT_FONT_SCALE,
  brightness: DEFAULT_BRIGHTNESS
};

export const FONT_SCALE_STORAGE_KEY = 'asc_font_scale';
export const BRIGHTNESS_STORAGE_KEY = 'asc_brightness';
export const DISPLAY_PREFS_EVENT = 'display-prefs-updated';
export const BRIGHTNESS_OVERLAY_ID = 'asc-brightness-overlay';
export const BRIGHTNESS_OVERLAY_CLASS = 'app-brightness-overlay';

/**
 * Clamps and rounds a numeric preference value within `[min, max]`, returning `fallback` for invalid input.
 *
 * @param {number|string|null|undefined} val - Candidate value.
 * @param {number} min - Inclusive lower bound.
 * @param {number} max - Inclusive upper bound.
 * @param {number} fallback - Default value when input is empty or non-numeric.
 * @returns {number} Valid integer within `[min, max]`.
 */
function clampPreferenceValue(val, min, max, fallback) {
  if (val === null || val === undefined || val === '' || typeof val === 'boolean') {
    return fallback;
  }
  const parsed = Number(val);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(max, Math.max(min, Math.round(parsed)));
}

/**
 * Clamps a font scale percentage to the nearest valid integer in `[85, 125]`.
 *
 * @param {number|string|null|undefined} val - Font scale percentage value.
 * @returns {number} Clamped font scale percentage (`85`..`125`, default `100`).
 */
export function clampFontScale(val) {
  return clampPreferenceValue(val, FONT_SCALE_MIN, FONT_SCALE_MAX, DEFAULT_FONT_SCALE);
}

/**
 * Clamps a brightness percentage to the nearest valid integer in `[70, 130]`.
 *
 * @param {number|string|null|undefined} val - Brightness percentage value.
 * @returns {number} Clamped brightness percentage (`70`..`130`, default `100`).
 */
export function clampBrightness(val) {
  return clampPreferenceValue(val, BRIGHTNESS_MIN, BRIGHTNESS_MAX, DEFAULT_BRIGHTNESS);
}

/**
 * Normalizes a display preferences object with clamped `fontScale` and `brightness`.
 *
 * @param {{ fontScale?: number|string, brightness?: number|string }|null|undefined} prefs - Raw preferences.
 * @returns {{ fontScale: number, brightness: number }} Normalized preferences object.
 */
function normalizeDisplayPreferences(prefs) {
  const safe = prefs && typeof prefs === 'object' ? prefs : {};
  return {
    fontScale: clampFontScale(safe.fontScale),
    brightness: clampBrightness(safe.brightness)
  };
}

/**
 * Loads display preferences (`fontScale`, `brightness`) from `localStorage`.
 * Safe in SSR/Node environments where `localStorage` is unavailable.
 *
 * @returns {{ fontScale: number, brightness: number }} Normalized display preferences.
 */
export function loadDisplayPreferences() {
  if (typeof localStorage === 'undefined') {
    return { ...DEFAULT_DISPLAY_PREFS };
  }

  try {
    const rawFont = localStorage.getItem(FONT_SCALE_STORAGE_KEY);
    const rawBrightness = localStorage.getItem(BRIGHTNESS_STORAGE_KEY);
    return {
      fontScale: clampFontScale(rawFont),
      brightness: clampBrightness(rawBrightness)
    };
  } catch {
    return { ...DEFAULT_DISPLAY_PREFS };
  }
}

/**
 * Ensures `#asc-brightness-overlay` on `document.body` matches the active brightness preference.
 * Creates and appends the non-blocking overlay when brightness differs from `DEFAULT_BRIGHTNESS`,
 * and removes it when brightness is restored to `DEFAULT_BRIGHTNESS`.
 * Safe in SSR and minimal document stubs lacking `body`, `getElementById`, or `createElement`.
 *
 * @param {number} brightness - Normalized brightness percentage (`70`..`130`).
 * @returns {void}
 */
function syncBrightnessOverlay(brightness) {
  if (
    typeof document === 'undefined' ||
    !document.body ||
    typeof document.getElementById !== 'function' ||
    typeof document.createElement !== 'function'
  ) {
    return;
  }

  const existing = document.getElementById(BRIGHTNESS_OVERLAY_ID);

  if (brightness === DEFAULT_BRIGHTNESS) {
    if (existing) {
      if (typeof existing.remove === 'function') {
        existing.remove();
      } else if (existing.parentNode && typeof existing.parentNode.removeChild === 'function') {
        existing.parentNode.removeChild(existing);
      }
    }
    return;
  }

  if (existing) {
    existing.className = BRIGHTNESS_OVERLAY_CLASS;
    if (typeof existing.setAttribute === 'function') {
      existing.setAttribute('aria-hidden', 'true');
    }
    return;
  }

  const overlay = document.createElement('div');
  overlay.id = BRIGHTNESS_OVERLAY_ID;
  overlay.className = BRIGHTNESS_OVERLAY_CLASS;
  if (typeof overlay.setAttribute === 'function') {
    overlay.setAttribute('aria-hidden', 'true');
  }
  if (typeof document.body.appendChild === 'function') {
    document.body.appendChild(overlay);
  }
}

/**
 * Applies normalized font scale and brightness CSS variables to `document.documentElement`
 * and syncs the global `#asc-brightness-overlay` element on `document.body`.
 * Avoids mutating `filter` on `html`/`body` so fixed overlays/modals retain viewport positioning.
 *
 * @param {{ fontScale?: number|string, brightness?: number|string }} [prefs=DEFAULT_DISPLAY_PREFS] - Preferences to apply.
 * @returns {{ fontScale: number, brightness: number }} Applied normalized preferences.
 */
export function applyDisplayPreferencesToDocument(prefs = DEFAULT_DISPLAY_PREFS) {
  const normalized = normalizeDisplayPreferences(prefs);

  if (typeof document === 'undefined' || !document.documentElement) {
    return normalized;
  }

  const root = document.documentElement;
  root.style.fontSize = `${(16 * normalized.fontScale) / 100}px`;
  root.style.setProperty('--app-font-scale', String(normalized.fontScale / 100));
  root.style.setProperty('--app-brightness', String(normalized.brightness / 100));
  syncBrightnessOverlay(normalized.brightness);
  return normalized;
}

/**
 * Persists normalized display preferences to `localStorage`, applies them to the document,
 * and broadcasts `DISPLAY_PREFS_EVENT` on `window` so synced controls stay updated.
 *
 * @param {{ fontScale?: number|string, brightness?: number|string }} [prefs=DEFAULT_DISPLAY_PREFS] - Preferences to save.
 * @returns {{ fontScale: number, brightness: number }} Saved normalized preferences.
 */
export function saveDisplayPreferences(prefs = DEFAULT_DISPLAY_PREFS) {
  const normalized = normalizeDisplayPreferences(prefs);

  if (typeof localStorage !== 'undefined') {
    try {
      localStorage.setItem(FONT_SCALE_STORAGE_KEY, String(normalized.fontScale));
      localStorage.setItem(BRIGHTNESS_STORAGE_KEY, String(normalized.brightness));
    } catch {
      // Ignore storage quota or private-mode access errors
    }
  }

  applyDisplayPreferencesToDocument(normalized);

  if (
    typeof window !== 'undefined' &&
    typeof window.dispatchEvent === 'function' &&
    typeof CustomEvent === 'function'
  ) {
    window.dispatchEvent(new CustomEvent(DISPLAY_PREFS_EVENT, { detail: normalized }));
  }

  return normalized;
}
