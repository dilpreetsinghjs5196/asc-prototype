import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  FONT_SCALE_MIN,
  FONT_SCALE_MAX,
  DEFAULT_FONT_SCALE,
  BRIGHTNESS_MIN,
  BRIGHTNESS_MAX,
  DEFAULT_BRIGHTNESS,
  FONT_SCALE_STORAGE_KEY,
  BRIGHTNESS_STORAGE_KEY,
  DISPLAY_PREFS_EVENT,
  clampFontScale,
  clampBrightness,
  loadDisplayPreferences,
  saveDisplayPreferences,
  applyDisplayPreferencesToDocument
} from '../src/utils/displayPreferences.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');

function withStubbedBrowserGlobals(run) {
  const hadLocalStorage = Object.prototype.hasOwnProperty.call(globalThis, 'localStorage');
  const prevLocalStorage = globalThis.localStorage;
  const hadDocument = Object.prototype.hasOwnProperty.call(globalThis, 'document');
  const prevDocument = globalThis.document;
  const hadWindow = Object.prototype.hasOwnProperty.call(globalThis, 'window');
  const prevWindow = globalThis.window;
  const hadCustomEvent = Object.prototype.hasOwnProperty.call(globalThis, 'CustomEvent');
  const prevCustomEvent = globalThis.CustomEvent;

  const store = new Map();
  const styleProps = new Map();
  const dispatchedEvents = [];

  const stubLocalStorage = {
    getItem(key) {
      return store.has(key) ? store.get(key) : null;
    },
    setItem(key, value) {
      store.set(key, String(value));
    }
  };

  const stubDocument = {
    documentElement: {
      style: {
        fontSize: '',
        setProperty(name, value) {
          styleProps.set(name, value);
        },
        getPropertyValue(name) {
          return styleProps.get(name) || '';
        }
      }
    }
  };

  const stubWindow = {
    dispatchEvent(event) {
      dispatchedEvents.push(event);
      return true;
    }
  };

  class StubCustomEvent {
    constructor(type, init = {}) {
      this.type = type;
      this.detail = init.detail;
    }
  }

  globalThis.localStorage = stubLocalStorage;
  globalThis.document = stubDocument;
  globalThis.window = stubWindow;
  if (typeof globalThis.CustomEvent !== 'function') {
    globalThis.CustomEvent = StubCustomEvent;
  }

  try {
    return run({ store, styleProps, dispatchedEvents, stubDocument });
  } finally {
    if (hadLocalStorage) globalThis.localStorage = prevLocalStorage;
    else delete globalThis.localStorage;

    if (hadDocument) globalThis.document = prevDocument;
    else delete globalThis.document;

    if (hadWindow) globalThis.window = prevWindow;
    else delete globalThis.window;

    if (hadCustomEvent) globalThis.CustomEvent = prevCustomEvent;
    else delete globalThis.CustomEvent;
  }
}

describe('displayPreferences - clamping, persistence, SSR safety, and DOM application', () => {
  test('clampFontScale clamps within 85..125 and falls back to 100 on invalid input', () => {
    assert.equal(FONT_SCALE_MIN, 85);
    assert.equal(FONT_SCALE_MAX, 125);
    assert.equal(DEFAULT_FONT_SCALE, 100);

    assert.equal(clampFontScale(50), 85);
    assert.equal(clampFontScale(85), 85);
    assert.equal(clampFontScale(112.4), 112);
    assert.equal(clampFontScale(112.6), 113);
    assert.equal(clampFontScale('120'), 120);
    assert.equal(clampFontScale(150), 125);

    for (const invalid of [null, undefined, '', true, false, NaN, Infinity, -Infinity, 'abc']) {
      assert.equal(clampFontScale(invalid), 100);
    }
  });

  test('clampBrightness clamps within 70..130 and falls back to 100 on invalid input', () => {
    assert.equal(BRIGHTNESS_MIN, 70);
    assert.equal(BRIGHTNESS_MAX, 130);
    assert.equal(DEFAULT_BRIGHTNESS, 100);

    assert.equal(clampBrightness(20), 70);
    assert.equal(clampBrightness(70), 70);
    assert.equal(clampBrightness(95.4), 95);
    assert.equal(clampBrightness('115'), 115);
    assert.equal(clampBrightness(200), 130);

    for (const invalid of [null, undefined, '', true, false, NaN, Infinity, -Infinity, 'xyz']) {
      assert.equal(clampBrightness(invalid), 100);
    }
  });

  test('SSR / Node environment without window, document, or localStorage safely returns normalized defaults', () => {
    assert.equal(typeof localStorage, 'undefined');
    assert.equal(typeof document, 'undefined');
    assert.equal(typeof window, 'undefined');

    assert.deepEqual(loadDisplayPreferences(), { fontScale: 100, brightness: 100 });
    assert.deepEqual(applyDisplayPreferencesToDocument({ fontScale: 140, brightness: 50 }), {
      fontScale: 125,
      brightness: 70
    });
    assert.deepEqual(saveDisplayPreferences({ fontScale: 80, brightness: 135 }), {
      fontScale: 85,
      brightness: 130
    });
  });

  test('loadDisplayPreferences, applyDisplayPreferencesToDocument, and saveDisplayPreferences persist, style root, and dispatch event', () => {
    withStubbedBrowserGlobals(({ store, styleProps, dispatchedEvents, stubDocument }) => {
      // Initial empty localStorage -> defaults
      assert.deepEqual(loadDisplayPreferences(), { fontScale: 100, brightness: 100 });

      // Save out-of-range values -> clamped, persisted, styled, and broadcast
      const saved = saveDisplayPreferences({ fontScale: 140, brightness: 60 });
      assert.deepEqual(saved, { fontScale: 125, brightness: 70 });

      assert.equal(store.get(FONT_SCALE_STORAGE_KEY), '125');
      assert.equal(store.get(BRIGHTNESS_STORAGE_KEY), '70');

      assert.equal(stubDocument.documentElement.style.fontSize, `${(16 * 125) / 100}px`);
      assert.equal(styleProps.get('--app-font-scale'), '1.25');
      assert.equal(styleProps.get('--app-brightness'), '0.7');

      assert.equal(dispatchedEvents.length, 1);
      assert.equal(dispatchedEvents[0].type, DISPLAY_PREFS_EVENT);
      assert.deepEqual(dispatchedEvents[0].detail, { fontScale: 125, brightness: 70 });

      // Subsequent load reflects saved preferences
      assert.deepEqual(loadDisplayPreferences(), { fontScale: 125, brightness: 70 });

      // Direct apply normalizes invalid input
      const applied = applyDisplayPreferencesToDocument({ fontScale: 'bad', brightness: 115 });
      assert.deepEqual(applied, { fontScale: 100, brightness: 115 });
      assert.equal(stubDocument.documentElement.style.fontSize, '16px');
      assert.equal(styleProps.get('--app-font-scale'), '1');
      assert.equal(styleProps.get('--app-brightness'), '1.15');
    });
  });
  test('applyDisplayPreferencesToDocument appends #asc-brightness-overlay to document.body when brightness !== 100 and removes it at 100', () => {
    withStubbedBrowserGlobals(({ stubDocument }) => {
      const bodyChildren = [];
      const createStubElement = (tagName) => {
        const attrs = new Map();
        const el = {
          tagName: String(tagName).toUpperCase(),
          id: '',
          className: '',
          parentNode: null,
          setAttribute(name, value) {
            attrs.set(name, String(value));
          },
          getAttribute(name) {
            return attrs.has(name) ? attrs.get(name) : null;
          },
          remove() {
            if (el.parentNode && typeof el.parentNode.removeChild === 'function') {
              el.parentNode.removeChild(el);
            }
          }
        };
        return el;
      };

      stubDocument.body = {
        children: bodyChildren,
        appendChild(el) {
          el.parentNode = stubDocument.body;
          bodyChildren.push(el);
          return el;
        },
        removeChild(el) {
          const idx = bodyChildren.indexOf(el);
          if (idx !== -1) {
            bodyChildren.splice(idx, 1);
            el.parentNode = null;
          }
          return el;
        }
      };
      stubDocument.getElementById = (id) => bodyChildren.find((child) => child.id === id) || null;
      stubDocument.createElement = createStubElement;

      // Default brightness (100) with no existing overlay -> remains empty
      applyDisplayPreferencesToDocument({ fontScale: 100, brightness: 100 });
      assert.equal(bodyChildren.length, 0);

      // Non-default brightness (85) -> creates and appends #asc-brightness-overlay
      applyDisplayPreferencesToDocument({ fontScale: 100, brightness: 85 });
      assert.equal(bodyChildren.length, 1);
      const overlay = bodyChildren[0];
      assert.equal(overlay.id, 'asc-brightness-overlay');
      assert.equal(overlay.className, 'app-brightness-overlay');
      assert.equal(overlay.getAttribute('aria-hidden'), 'true');

      // Updating while non-default (120) reuses and normalizes existing overlay without duplicating
      overlay.className = 'stale-class';
      overlay.setAttribute('aria-hidden', 'false');
      applyDisplayPreferencesToDocument({ fontScale: 105, brightness: 120 });
      assert.equal(bodyChildren.length, 1);
      assert.equal(overlay.className, 'app-brightness-overlay');
      assert.equal(overlay.getAttribute('aria-hidden'), 'true');

      // Restoring default brightness (100) removes #asc-brightness-overlay
      applyDisplayPreferencesToDocument({ fontScale: 105, brightness: 100 });
      assert.equal(bodyChildren.length, 0);

      // Fallback removal via parentNode.removeChild when element.remove is unavailable
      applyDisplayPreferencesToDocument({ fontScale: 100, brightness: 75 });
      assert.equal(bodyChildren.length, 1);
      delete bodyChildren[0].remove;
      applyDisplayPreferencesToDocument({ fontScale: 100, brightness: 100 });
      assert.equal(bodyChildren.length, 0);
    });
  });
});

describe('Static checks for Display Preferences UI, brightness overlay, and color policy', () => {
  test('index.css defines non-blocking .app-brightness-overlay and new styles exclude banned purple tokens', () => {
    const cssSrc = fs.readFileSync(path.join(ROOT, 'src/index.css'), 'utf8');
    const overlayIdx = cssSrc.indexOf('.app-brightness-overlay');
    assert.notEqual(overlayIdx, -1, 'index.css must define .app-brightness-overlay');

    const newCssSlice = cssSrc.slice(overlayIdx);
    assert.ok(/\.app-brightness-overlay\s*\{[\s\S]*?pointer-events:\s*none;/.test(newCssSlice), '.app-brightness-overlay must set pointer-events: none');
    assert.ok(newCssSlice.includes('--app-brightness'), '.app-brightness-overlay must read --app-brightness');

    const purpleTokenRe = /\b(purple|violet|indigo|fuchsia|magenta)\b/i;
    assert.equal(purpleTokenRe.test(newCssSlice), false, 'New CSS styles in index.css must not use banned purple/violet/indigo/fuchsia/magenta tokens');
  });

  test('displayPreferences.js manages #asc-brightness-overlay and App.jsx invokes applyDisplayPreferencesToDocument with clean header Display UI', () => {
    const prefsSrc = fs.readFileSync(path.join(ROOT, 'src/utils/displayPreferences.js'), 'utf8');
    const appSrc = fs.readFileSync(path.join(ROOT, 'src/App.jsx'), 'utf8');

    assert.ok(prefsSrc.includes('asc-brightness-overlay'), 'displayPreferences.js must manage #asc-brightness-overlay');
    assert.ok(prefsSrc.includes('app-brightness-overlay'), 'displayPreferences.js must apply .app-brightness-overlay class');
    assert.ok(/applyDisplayPreferencesToDocument\s*\(/.test(appSrc), 'App.jsx must invoke applyDisplayPreferencesToDocument');
    assert.ok(appSrc.includes('header-display-control'), 'App.jsx must render .header-display-control');
    assert.ok(appSrc.includes('header-display-popover'), 'App.jsx must render .header-display-popover');
    assert.ok(appSrc.includes('Display Preferences'), 'App.jsx header popover must display title');

    const displayControlIdx = appSrc.indexOf('className="header-display-control"');
    assert.notEqual(displayControlIdx, -1);
    const displayControlSlice = appSrc.slice(displayControlIdx, displayControlIdx + 3500);
    assert.equal(/\b(purple|violet|indigo|fuchsia|magenta)\b/i.test(displayControlSlice), false, 'Header display control must not contain banned purple tokens');
  });

  test('Settings.jsx renders Display Scale & Brightness controls and uses no banned purple tokens in display card', () => {
    const settingsSrc = fs.readFileSync(path.join(ROOT, 'src/components/Settings.jsx'), 'utf8');

    assert.ok(settingsSrc.includes('Display Scale &amp; Brightness'), 'Settings.jsx must include Display Scale & Brightness card');
    assert.ok(settingsSrc.includes('settings-font-scale-range'), 'Settings.jsx must include font scale range control');
    assert.ok(settingsSrc.includes('settings-brightness-range'), 'Settings.jsx must include brightness range control');
    assert.ok(settingsSrc.includes('Reset Display Defaults'), 'Settings.jsx must include Reset Display Defaults button');

    const cardIdx = settingsSrc.indexOf('{/* Display Scale & Brightness */}');
    const nextCardIdx = settingsSrc.indexOf('{/* Section 5: Theme Configurations */}');
    assert.notEqual(cardIdx, -1);
    assert.notEqual(nextCardIdx, -1);
    const displayCardSlice = settingsSrc.slice(cardIdx, nextCardIdx);
    assert.equal(/\b(purple|violet|indigo|fuchsia|magenta)\b/i.test(displayCardSlice), false, 'Settings display card must not contain banned purple tokens');
  });
});
