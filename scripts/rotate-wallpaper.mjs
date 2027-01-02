#!/usr/bin/env node
import { randomUUID } from 'node:crypto';
import {
  closeSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  openSync,
  readdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  statSync,
  unlinkSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { homedir, platform } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const PLUGIN_ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const THEMES_DIR = join(PLUGIN_ROOT, 'themes');
const PLUGIN_USER_DIR = join(PLUGIN_ROOT, 'assets', 'user');
const PLUGIN_USER_WALLPAPERS_DIR = join(PLUGIN_USER_DIR, 'wallpapers');
const PLUGIN_USER_BAKED_DIR = join(PLUGIN_USER_DIR, 'baked');

const STORE_DIR = join(homedir(), '.gemini', 'antigravity', 'custom-wallpapers-data');
const STORE_WALLPAPERS_DIR = join(STORE_DIR, 'wallpapers');
const STORE_BAKED_DIR = join(STORE_DIR, 'baked');
const STATE_PATH = join(STORE_DIR, 'state.json');
const LOCK_PATH = join(STORE_DIR, 'lock');
const STAGE_DIR = join(STORE_DIR, 'staging');

const USER_ID_RE = /^u_[a-zA-Z0-9_-]{4,32}$/;
const UPLOAD_ID_RE = /^[a-zA-Z0-9_-]{8,64}$/;
const PRESET_ID_RE = /^[a-zA-Z0-9_-]{1,64}$/;
const SAFE_CSS_COLOR_RE =
  /^(?:#[0-9a-fA-F]{3,8}|(?:rgb|rgba|hsl|hsla|oklch|oklab|lab|lch|color)\([0-9a-zA-Z.,%\s/-]{1,80}\))$/;
const ALLOWED_ASSETS = new Set(['home', 'thumb', 'chat-light', 'chat-dark']);
const CURVE_TYPES = new Set(['quintic', 'cubic', 'cosine', 'linear']);
const MAX_ASSET_BYTES = 4 * 1024 * 1024;
const MAX_BASE64_LEN = Math.ceil((MAX_ASSET_BYTES * 4) / 3) + 16;
const STAGE_TTL_MS = 10 * 60 * 1000;
const MAX_CUSTOM_PRESETS = 32;
const LOCK_WAIT_ATTEMPTS = 120;
const LOCK_STALE_MS = 10000;
let tmpSeq = 0;
const makeTmpPath = (filePath) => `${filePath}.${process.pid}.${++tmpSeq}.tmp`;

const DEFAULT_THEME_SEEDS = {
  light: {
    background: '#FFFFFF',
    foreground: '#0A0A0C',
    primary: '#2F75C3',
  },
  dark: {
    background: '#070708',
    foreground: '#FFFFFF',
    primary: '#2F71E3',
  },
};

const DEFAULT_FEATHER_CONFIG = {
  light: {
    rOuter: 0.06,
    rInner: 0.35,
    fadeMax: 0.68,
    curve: 'quintic',
    blurPx: 3,
    colRamp: 0.175,
    colOpacity: 0.69,
  },
  dark: {
    rOuter: 0.06,
    rInner: 0.35,
    fadeMax: 0.64,
    curve: 'quintic',
    blurPx: 3,
    colRamp: 0.175,
    colOpacity: 0.67,
  },
};

const DEFAULT_PRESET = {
  id: 'default',
  name: 'Soft Glow',
  builtin: true,
  light: { ...DEFAULT_FEATHER_CONFIG.light },
  dark: { ...DEFAULT_FEATHER_CONFIG.dark },
};

const sleep = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
const clamp = (v, min, max, fallback) => {
  const n = Number(v);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
};
const round4 = (n) => Math.round(n * 10000) / 10000;

function normalizeSetId(raw) {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  return USER_ID_RE.test(trimmed) ? trimmed : null;
}

function normalizeSelectMode(raw, fallback = 'both') {
  if (raw === 'light' || raw === 'dark' || raw === 'both') return raw;
  return fallback;
}

function normalizeApplyMode(raw, fallback = 'none') {
  if (raw === 'none' || raw === 'light' || raw === 'dark' || raw === 'both') return raw;
  return fallback;
}

export function getSetSourceDir(rawId) {
  const id = normalizeSetId(rawId);
  return id ? join(STORE_WALLPAPERS_DIR, id) : null;
}

function sanitizeModeConfig(raw, fallback) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const rOuter = round4(clamp(src.rOuter, 0, 0.35, fallback.rOuter));
  const rInner = round4(
    clamp(src.rInner, Math.min(0.5, rOuter + 0.02), 0.5, Math.max(fallback.rInner, rOuter + 0.02)),
  );
  const fadeMax = round4(clamp(src.fadeMax, 0, 0.95, fallback.fadeMax));
  const curve =
    typeof src.curve === 'string' && CURVE_TYPES.has(src.curve) ? src.curve : fallback.curve;
  const blurPx = Math.round(clamp(src.blurPx, 0, 24, fallback.blurPx));
  const colRamp = round4(clamp(src.colRamp, 0.02, 0.4, fallback.colRamp));
  const colOpacity = round4(clamp(src.colOpacity, 0, 0.95, fallback.colOpacity));
  return { rOuter, rInner, fadeMax, curve, blurPx, colRamp, colOpacity };
}

function sanitizeFeatherPair(raw, fallback = DEFAULT_FEATHER_CONFIG) {
  const src = raw && typeof raw === 'object' ? raw : {};
  return {
    light: sanitizeModeConfig(src.light, fallback.light),
    dark: sanitizeModeConfig(src.dark, fallback.dark),
  };
}

function computeModeLayer1Signature(cfg, fallback) {
  const c = sanitizeModeConfig(cfg, fallback);
  return `${c.rOuter}|${c.rInner}|${c.fadeMax}|${c.curve}|${c.blurPx}`;
}

function computeLayer1Signatures(pair) {
  const p = sanitizeFeatherPair(pair);
  return {
    light: computeModeLayer1Signature(p.light, DEFAULT_FEATHER_CONFIG.light),
    dark: computeModeLayer1Signature(p.dark, DEFAULT_FEATHER_CONFIG.dark),
  };
}

function buildChatColumnSvg(mode, cfg) {
  const isLight = mode === 'light';
  const id = isLight ? 'colFadeLight' : 'colFadeDark';
  const color = isLight ? '#FFFFFF' : '#070708';
  const peak = clamp(cfg.colOpacity, 0, 0.95, isLight ? 0.69 : 0.67);
  const edge = peak >= 0.02 ? Math.max(0, peak - 0.01) : peak;
  const rampPct = clamp(cfg.colRamp, 0.02, 0.4, 0.175) * 100;
  const steps = [0, 0.1143, 0.2286, 0.3429, 0.4857, 0.6286, 0.7714, 0.8857, 1];
  const fmtPct = (v) => `${Number(v.toFixed(2))}%`;
  const fmtOp = (v) => String(Number(v.toFixed(3)));
  const stops = [];

  for (const t of steps) {
    const w = 0.5 * (1 - Math.cos(Math.PI * t));
    stops.push(
      `      <stop offset="${fmtPct(rampPct * t)}" stop-color="${color}" stop-opacity="${fmtOp(edge * w)}"/>`,
    );
  }
  stops.push(`      <stop offset="50%" stop-color="${color}" stop-opacity="${fmtOp(peak)}"/>`);
  for (let i = steps.length - 1; i >= 0; i--) {
    const t = steps[i];
    const w = 0.5 * (1 - Math.cos(Math.PI * t));
    stops.push(
      `      <stop offset="${fmtPct(100 - rampPct * t)}" stop-color="${color}" stop-opacity="${fmtOp(edge * w)}"/>`,
    );
  }

  return `<svg xmlns="http://www.w3.org/2000/svg" width="100%" height="100%" preserveAspectRatio="none">
  <defs>
    <linearGradient id="${id}" x1="0%" y1="0%" x2="100%" y2="0%">
${stops.join('\n')}
    </linearGradient>
  </defs>
  <rect width="100%" height="100%" fill="url(#${id})"/>
</svg>
`;
}

class LockTimeoutError extends Error {
  constructor() {
    super('lock_timeout');
    this.code = 'LOCK_TIMEOUT';
  }
}

function withLock(fn) {
  mkdirSync(STORE_DIR, { recursive: true });
  let fd = null;
  for (let i = 0; i < LOCK_WAIT_ATTEMPTS; i++) {
    try {
      fd = openSync(LOCK_PATH, 'wx');
      break;
    } catch (err) {
      if (err?.code !== 'EEXIST') throw err;
      try {
        if (Date.now() - statSync(LOCK_PATH).mtimeMs > LOCK_STALE_MS) unlinkSync(LOCK_PATH);
      } catch {}
      sleep(25);
    }
  }
  if (fd === null) throw new LockTimeoutError();
  try {
    return fn();
  } finally {
    try {
      closeSync(fd);
    } catch {}
    try {
      unlinkSync(LOCK_PATH);
    } catch {}
  }
}

function tryWithLock(fn, onError) {
  try {
    return withLock(fn);
  } catch (err) {
    return onError(err?.code === 'LOCK_TIMEOUT' ? 'lock_timeout' : 'lock_failed');
  }
}

function renameWithRetry(src, dest) {
  for (let i = 0; i < 6; i++) {
    try {
      renameSync(src, dest);
      return true;
    } catch (err) {
      if (err && (err.code === 'EPERM' || err.code === 'EBUSY' || err.code === 'EACCES')) {
        sleep(25 * (i + 1));
        continue;
      }
      throw err;
    }
  }
  return false;
}

function atomicWriteFile(filePath, content) {
  mkdirSync(dirname(filePath), { recursive: true });
  const tmpPath = makeTmpPath(filePath);
  try {
    writeFileSync(tmpPath, content);
    if (renameWithRetry(tmpPath, filePath)) return true;
    writeFileSync(filePath, content);
    return true;
  } catch {
    return false;
  } finally {
    try {
      if (existsSync(tmpPath)) unlinkSync(tmpPath);
    } catch {}
  }
}

function atomicWriteJson(filePath, data) {
  return atomicWriteFile(filePath, Buffer.from(JSON.stringify(data, null, 2) + '\n', 'utf-8'));
}

function syncProjectedFile(srcPath, destPath) {
  if (!existsSync(srcPath)) return false;
  const srcStat = statSync(srcPath);
  try {
    if (existsSync(destPath)) {
      const destStat = statSync(destPath);
      if (destStat.size === srcStat.size && Math.abs(destStat.mtimeMs - srcStat.mtimeMs) < 10) {
        return true;
      }
    }
  } catch {}
  mkdirSync(dirname(destPath), { recursive: true });
  const tmpPath = makeTmpPath(destPath);
  try {
    copyFileSync(srcPath, tmpPath);
    try {
      utimesSync(tmpPath, srcStat.atime, srcStat.mtime);
    } catch {}
    if (renameWithRetry(tmpPath, destPath)) return true;
    copyFileSync(srcPath, destPath);
    return true;
  } catch {
    return false;
  } finally {
    try {
      if (existsSync(tmpPath)) unlinkSync(tmpPath);
    } catch {}
  }
}

function isValidWebp(buf) {
  return (
    Buffer.isBuffer(buf) &&
    buf.length >= 12 &&
    buf.length <= MAX_ASSET_BYTES &&
    buf.toString('ascii', 0, 4) === 'RIFF' &&
    buf.toString('ascii', 8, 12) === 'WEBP'
  );
}

function cleanupStaleStaging() {
  if (!existsSync(STAGE_DIR)) return;
  const now = Date.now();
  try {
    for (const name of readdirSync(STAGE_DIR)) {
      const p = join(STAGE_DIR, name);
      try {
        if (now - statSync(p).mtimeMs > STAGE_TTL_MS) rmSync(p, { recursive: true, force: true });
      } catch {}
    }
  } catch {}
}

function findRevisionFile(dir, base, ext) {
  if (!existsSync(dir)) return null;
  const revRe = new RegExp(`^${base}-r(\\d+)\\.${ext}$`);
  let best = null;
  let bestRev = -1;
  try {
    for (const name of readdirSync(dir)) {
      const m = name.match(revRe);
      if (m) {
        const rev = Number(m[1]);
        if (rev > bestRev) {
          bestRev = rev;
          best = name;
        }
      }
    }
  } catch {}
  return best;
}

function getFileRevision(name, base, ext) {
  if (!name) return 0;
  const m = name.match(new RegExp(`^${base}-r(\\d+)\\.${ext}$`));
  return m ? Number(m[1]) : 0;
}

function pruneOldRevisions(dir, base, ext, keepName) {
  if (!existsSync(dir)) return;
  const matchRe = new RegExp(`^${base}-r\\d+\\.${ext}$`);
  try {
    for (const name of readdirSync(dir)) {
      if (name !== keepName && matchRe.test(name)) {
        try {
          unlinkSync(join(dir, name));
        } catch {}
      }
    }
  } catch {}
}

function resolveChatRel(id, mode) {
  const bakedFile = findRevisionFile(join(STORE_BAKED_DIR, id), `chat-${mode}`, 'webp');
  if (bakedFile) return `assets/user/baked/${id}/${bakedFile}`;
  return `assets/user/wallpapers/${id}/chat-${mode}.webp`;
}

function resolveChatColumnRel(mode) {
  const userSvg = findRevisionFile(STORE_DIR, `chat-column-${mode}`, 'svg');
  if (userSvg) return `assets/user/${userSvg}`;
  return `assets/chat-column-${mode}.svg`;
}

function projectModeAssets(mode, setId) {
  const srcSetDir = join(STORE_WALLPAPERS_DIR, setId);
  const dstSetDir = join(PLUGIN_USER_WALLPAPERS_DIR, setId);
  const srcBakedDir = join(STORE_BAKED_DIR, setId);
  const dstBakedDir = join(PLUGIN_USER_BAKED_DIR, setId);

  let ok = true;
  if (!syncProjectedFile(join(srcSetDir, 'home.webp'), join(dstSetDir, 'home.webp'))) ok = false;

  const bakedFile = findRevisionFile(srcBakedDir, `chat-${mode}`, 'webp');
  if (bakedFile) {
    if (!syncProjectedFile(join(srcBakedDir, bakedFile), join(dstBakedDir, bakedFile))) ok = false;
    pruneOldRevisions(dstBakedDir, `chat-${mode}`, 'webp', bakedFile);
  } else if (
    !syncProjectedFile(join(srcSetDir, `chat-${mode}.webp`), join(dstSetDir, `chat-${mode}.webp`))
  ) {
    ok = false;
  }

  const userSvg = findRevisionFile(STORE_DIR, `chat-column-${mode}`, 'svg');
  if (userSvg) {
    if (!syncProjectedFile(join(STORE_DIR, userSvg), join(PLUGIN_USER_DIR, userSvg))) ok = false;
    pruneOldRevisions(PLUGIN_USER_DIR, `chat-column-${mode}`, 'svg', userSvg);
  }
  return ok;
}

function hasRequiredSetFiles(dir) {
  try {
    return (
      statSync(dir).isDirectory() &&
      existsSync(join(dir, 'home.webp')) &&
      existsSync(join(dir, 'chat-light.webp')) &&
      existsSync(join(dir, 'chat-dark.webp'))
    );
  } catch {
    return false;
  }
}

function listWallpaperSets() {
  const custom = [];
  if (existsSync(STORE_WALLPAPERS_DIR)) {
    for (const name of readdirSync(STORE_WALLPAPERS_DIR)) {
      if (USER_ID_RE.test(name) && hasRequiredSetFiles(join(STORE_WALLPAPERS_DIR, name))) {
        custom.push(name);
      }
    }
  }
  custom.sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  return custom;
}

function seedsMatch(actual, expected) {
  if (!actual || typeof actual !== 'object') return false;
  const expectedKeys = Object.keys(expected);
  const actualKeys = Object.keys(actual);
  if (actualKeys.length !== expectedKeys.length) return false;
  return expectedKeys.every(
    (k) => typeof actual[k] === 'string' && actual[k].toUpperCase() === expected[k].toUpperCase(),
  );
}

function readThemeInfo(fname) {
  try {
    const parsed = JSON.parse(readFileSync(join(THEMES_DIR, fname), 'utf-8'));
    const wp = parsed?.wallpapers;
    const home = typeof wp?.home?.src === 'string' ? wp.home.src : '';
    const chat = typeof wp?.chat?.src === 'string' ? wp.chat.src : '';
    const chatColumn = typeof wp?.chatColumn?.src === 'string' ? wp.chatColumn.src : '';
    const m = home.match(/^assets\/user\/wallpapers\/([^/]+)\/home\.webp$/);
    const id = m ? normalizeSetId(m[1]) : null;
    if (!id || !home || !chat || !chatColumn) return null;
    if (
      !existsSync(join(PLUGIN_ROOT, home)) ||
      !existsSync(join(PLUGIN_ROOT, chat)) ||
      !existsSync(join(PLUGIN_ROOT, chatColumn))
    ) {
      return null;
    }
    const seeds = parsed?.seeds && typeof parsed.seeds === 'object' ? parsed.seeds : null;
    return { id, home, chat, chatColumn, seeds };
  } catch {
    return null;
  }
}

function themeMatchesMode(mode, fname, expectedId) {
  const exists = existsSync(join(THEMES_DIR, fname));
  if (!expectedId) return !exists;
  if (!exists) return false;
  const info = readThemeInfo(fname);
  if (!info) return false;
  return (
    info.id === expectedId &&
    info.home === `assets/user/wallpapers/${expectedId}/home.webp` &&
    info.chat === resolveChatRel(expectedId, mode) &&
    info.chatColumn === resolveChatColumnRel(mode) &&
    seedsMatch(info.seeds, DEFAULT_THEME_SEEDS[mode])
  );
}

function themesMatchExpected(lightId, darkId) {
  return (
    themeMatchesMode('light', 'user-light.json', lightId) &&
    themeMatchesMode('dark', 'user-dark.json', darkId)
  );
}

function readState() {
  try {
    const parsed = JSON.parse(readFileSync(STATE_PATH, 'utf-8'));
    if (parsed && typeof parsed === 'object') return parsed;
  } catch {}
  return {};
}

function resolveActiveSets(sets, st) {
  if (sets.length === 0) {
    return {
      activeLightId: null,
      activeDarkId: null,
      themeValid: themesMatchExpected(null, null),
    };
  }
  const rawLight = normalizeSetId(st.activeLightId);
  const rawDark = normalizeSetId(st.activeDarkId);
  const activeLightId = rawLight && sets.includes(rawLight) ? rawLight : sets[0];
  const activeDarkId = rawDark && sets.includes(rawDark) ? rawDark : sets[0];
  return {
    activeLightId,
    activeDarkId,
    themeValid: themesMatchExpected(activeLightId, activeDarkId),
  };
}

function sanitizeCustomPresets(rawPresets) {
  if (!Array.isArray(rawPresets)) return [];
  const seen = new Set(['default']);
  const out = [];
  for (const item of rawPresets) {
    if (!item || typeof item !== 'object') continue;
    const id = typeof item.id === 'string' ? item.id.trim() : '';
    const name = typeof item.name === 'string' ? item.name.trim().slice(0, 40) : '';
    if (!id || !name || !PRESET_ID_RE.test(id) || seen.has(id)) continue;
    seen.add(id);
    const pair = sanitizeFeatherPair(item);
    out.push({ id, name, builtin: false, light: pair.light, dark: pair.dark });
    if (out.length >= MAX_CUSTOM_PRESETS) break;
  }
  return out;
}

function buildFeatherStateFrom(st, sets = listWallpaperSets()) {
  const custom = sanitizeCustomPresets(st.featherPresets);
  const presets = [
    { ...DEFAULT_PRESET, light: { ...DEFAULT_PRESET.light }, dark: { ...DEFAULT_PRESET.dark } },
    ...custom,
  ];
  const activeConfig = sanitizeFeatherPair(st.featherConfig);
  const presetIds = new Set(presets.map((p) => p.id));
  const activePresetId =
    typeof st.featherPresetId === 'string' && presetIds.has(st.featherPresetId)
      ? st.featherPresetId
      : 'default';
  const defaultSigs = computeLayer1Signatures(DEFAULT_FEATHER_CONFIG);
  const rawBaked = st.bakedBySet && typeof st.bakedBySet === 'object' ? st.bakedBySet : {};
  const bakedBySet = {};
  for (const id of sets) {
    const entry = rawBaked[id];
    bakedBySet[id] = {
      light:
        entry && typeof entry.light === 'string' && entry.light ? entry.light : defaultSigs.light,
      dark: entry && typeof entry.dark === 'string' && entry.dark ? entry.dark : defaultSigs.dark,
    };
  }
  return {
    activePresetId,
    activeConfig,
    layer1Signatures: computeLayer1Signatures(activeConfig),
    presets,
    bakedBySet,
  };
}

function removeThemeFile(fname) {
  try {
    rmSync(join(THEMES_DIR, fname), { force: true });
  } catch {}
}

function writeThemeForMode(mode, fname, setId) {
  if (!setId) {
    removeThemeFile(fname);
    return true;
  }
  if (!projectModeAssets(mode, setId)) return false;
  const data = {
    id: `user-${mode}`,
    label: 'Custom Wallpapers',
    mode,
    seeds: { ...DEFAULT_THEME_SEEDS[mode] },
    wallpapers: {
      home: {
        src: `assets/user/wallpapers/${setId}/home.webp`,
        rendering: 'auto',
        opacity: 1,
      },
      chat: { src: resolveChatRel(setId, mode), rendering: 'auto', opacity: 1 },
      chatColumn: { src: resolveChatColumnRel(mode), rendering: 'auto', opacity: 1 },
    },
  };
  return atomicWriteJson(join(THEMES_DIR, fname), data);
}

function writeThemeFiles(lightId, darkId) {
  const okLight = writeThemeForMode('light', 'user-light.json', lightId);
  const okDark = writeThemeForMode('dark', 'user-dark.json', darkId);
  return okLight && okDark;
}

function extractHostUiState(st) {
  const raw = st.hostUi;
  if (!raw || typeof raw !== 'object') return { theme: null, bg: '' };
  const theme = raw.theme === 'dark' || raw.theme === 'light' ? raw.theme : null;
  const bg =
    typeof raw.bg === 'string' && SAFE_CSS_COLOR_RE.test(raw.bg.trim()) ? raw.bg.trim() : '';
  return { theme, bg };
}

export function getGallerySnapshot({ syncThemes = false } = {}) {
  let sets = listWallpaperSets();
  let st = readState();
  let resolved = resolveActiveSets(sets, st);
  if (syncThemes && !resolved.themeValid) {
    tryWithLock(
      () => {
        const freshSets = listWallpaperSets();
        const freshSt = readState();
        const cur = resolveActiveSets(freshSets, freshSt);
        if (!cur.themeValid) writeThemeFiles(cur.activeLightId, cur.activeDarkId);
        sets = freshSets;
        st = freshSt;
        resolved = cur;
      },
      () => false,
    );
  }
  return {
    activeLightId: resolved.activeLightId,
    activeDarkId: resolved.activeDarkId,
    autoRotate: st.autoRotate === true,
    sets,
    feather: buildFeatherStateFrom(st, sets),
    hostUi: extractHostUiState(st),
  };
}

function computeMergedHostUi(st, nextTheme, nextBg) {
  const prev = st.hostUi && typeof st.hostUi === 'object' ? st.hostUi : {};
  const prevTheme = prev.theme === 'dark' || prev.theme === 'light' ? prev.theme : null;
  const prevBg = typeof prev.bg === 'string' && SAFE_CSS_COLOR_RE.test(prev.bg) ? prev.bg : '';
  const merged = {
    theme: nextTheme ?? prevTheme,
    bg: nextBg || prevBg,
  };
  return { unchanged: prev.theme === merged.theme && prev.bg === merged.bg, merged };
}

export function saveHostUiState({ theme, bg }) {
  const nextTheme = theme === 'dark' || theme === 'light' ? theme : null;
  const nextBg = typeof bg === 'string' && SAFE_CSS_COLOR_RE.test(bg.trim()) ? bg.trim() : '';
  if (!nextTheme && !nextBg) return false;
  if (computeMergedHostUi(readState(), nextTheme, nextBg).unchanged) return true;
  return tryWithLock(
    () => {
      const st = readState();
      const { unchanged, merged } = computeMergedHostUi(st, nextTheme, nextBg);
      if (unchanged) return true;
      return atomicWriteJson(STATE_PATH, { ...st, hostUi: merged, updatedAt: Date.now() });
    },
    () => false,
  );
}

export function selectWallpaperSet(targetId, mode = 'both') {
  return tryWithLock(
    () => {
      const sets = listWallpaperSets();
      const id = normalizeSetId(targetId);
      const selectMode = normalizeSelectMode(mode, 'both');
      const st = readState();
      const autoRotate = st.autoRotate === true;
      const { activeLightId, activeDarkId, themeValid } = resolveActiveSets(sets, st);
      if (!id || !sets.includes(id)) {
        return { ok: false, reason: 'invalid_set' };
      }
      const nextLightId = selectMode === 'light' || selectMode === 'both' ? id : activeLightId;
      const nextDarkId = selectMode === 'dark' || selectMode === 'both' ? id : activeDarkId;
      const unchanged =
        themeValid &&
        nextLightId === activeLightId &&
        nextDarkId === activeDarkId &&
        normalizeSetId(st.activeLightId) === nextLightId &&
        normalizeSetId(st.activeDarkId) === nextDarkId;
      if (unchanged) {
        return {
          ok: true,
          changed: false,
          activeLightId: nextLightId,
          activeDarkId: nextDarkId,
          autoRotate,
        };
      }
      if (!writeThemeFiles(nextLightId, nextDarkId)) {
        return { ok: false, reason: 'write_failed' };
      }
      const nextState = {
        ...st,
        activeLightId: nextLightId,
        activeDarkId: nextDarkId,
        autoRotate,
        updatedAt: Date.now(),
      };
      if (!atomicWriteJson(STATE_PATH, nextState)) {
        writeThemeFiles(activeLightId, activeDarkId);
        return { ok: false, reason: 'state_write_failed' };
      }
      return {
        ok: true,
        changed: nextLightId !== activeLightId || nextDarkId !== activeDarkId || !themeValid,
        activeLightId: nextLightId,
        activeDarkId: nextDarkId,
        autoRotate,
      };
    },
    (reason) => ({ ok: false, reason }),
  );
}

export function deleteWallpaperSet(targetId) {
  return tryWithLock(
    () => {
      const sets = listWallpaperSets();
      const id = normalizeSetId(targetId);
      const st = readState();
      const autoRotate = st.autoRotate === true;
      const prev = resolveActiveSets(sets, st);
      if (!id || !sets.includes(id)) {
        return { ok: false, reason: 'invalid_set' };
      }

      const sourceDir = join(STORE_WALLPAPERS_DIR, id);
      try {
        rmSync(sourceDir, { recursive: true, force: true, maxRetries: 3, retryDelay: 50 });
      } catch {}
      if (existsSync(sourceDir)) {
        return { ok: false, reason: 'delete_failed' };
      }

      for (const dir of [
        join(STORE_BAKED_DIR, id),
        join(PLUGIN_USER_WALLPAPERS_DIR, id),
        join(PLUGIN_USER_BAKED_DIR, id),
      ]) {
        try {
          rmSync(dir, { recursive: true, force: true, maxRetries: 3, retryDelay: 50 });
        } catch {}
      }

      const remaining = listWallpaperSets();
      const nextLightId =
        prev.activeLightId && prev.activeLightId !== id && remaining.includes(prev.activeLightId)
          ? prev.activeLightId
          : (remaining[0] ?? null);
      const nextDarkId =
        prev.activeDarkId && prev.activeDarkId !== id && remaining.includes(prev.activeDarkId)
          ? prev.activeDarkId
          : (remaining[0] ?? null);

      const bakedBySet = {
        ...(st.bakedBySet && typeof st.bakedBySet === 'object' ? st.bakedBySet : {}),
      };
      delete bakedBySet[id];

      const nextState = {
        ...st,
        activeLightId: nextLightId,
        activeDarkId: nextDarkId,
        autoRotate,
        bakedBySet,
        updatedAt: Date.now(),
      };
      const stateOk = atomicWriteJson(STATE_PATH, nextState);
      const themeOk = writeThemeFiles(nextLightId, nextDarkId);
      if (!stateOk || !themeOk) {
        return { ok: false, reason: !stateOk ? 'state_write_failed' : 'theme_write_failed' };
      }
      return {
        ok: true,
        deletedId: id,
        activeLightId: nextLightId,
        activeDarkId: nextDarkId,
        autoRotate,
        feather: buildFeatherStateFrom(nextState),
      };
    },
    (reason) => ({ ok: false, reason }),
  );
}

function pickRandomExcluding(sets, excludeIds) {
  const excluded = new Set(excludeIds.filter(Boolean));
  const preferred = sets.filter((s) => !excluded.has(s));
  if (preferred.length > 0) return preferred[Math.floor(Math.random() * preferred.length)];
  const primaryExclude = excludeIds[0];
  const fallback = sets.filter((s) => s !== primaryExclude);
  if (fallback.length > 0) return fallback[Math.floor(Math.random() * fallback.length)];
  return sets[0] ?? null;
}

function checkRotateNoop(sets, st, convKey) {
  if (sets.length === 0) {
    return themesMatchExpected(null, null)
      ? { rotated: false, activeLightId: null, activeDarkId: null, reason: 'no_sets' }
      : null;
  }
  const { activeLightId, activeDarkId, themeValid } = resolveActiveSets(sets, st);
  if (!themeValid) return null;
  if (st.autoRotate !== true) {
    return { rotated: false, activeLightId, activeDarkId, reason: 'locked' };
  }
  if (convKey && st.lastRotatedConversation === convKey) {
    return {
      rotated: false,
      activeLightId,
      activeDarkId,
      reason: 'already_rotated_this_conversation',
    };
  }
  return null;
}

export function rotateIfNeeded(force, conversationId = '') {
  const convKey = typeof conversationId === 'string' ? conversationId.trim() : '';
  if (!force) {
    const noop = checkRotateNoop(listWallpaperSets(), readState(), convKey);
    if (noop) return noop;
  }
  return tryWithLock(
    () => {
      const sets = listWallpaperSets();
      const st = readState();
      if (!force) {
        const noop = checkRotateNoop(sets, st, convKey);
        if (noop) return noop;
      }
      if (sets.length === 0) {
        writeThemeFiles(null, null);
        return { rotated: false, activeLightId: null, activeDarkId: null, reason: 'no_sets' };
      }

      const autoRotate = st.autoRotate === true;
      const { activeLightId, activeDarkId, themeValid } = resolveActiveSets(sets, st);

      if (!force) {
        if (!autoRotate) {
          if (!themeValid) writeThemeFiles(activeLightId, activeDarkId);
          return { rotated: false, activeLightId, activeDarkId, reason: 'locked' };
        }
        if (convKey && st.lastRotatedConversation === convKey) {
          if (!themeValid) writeThemeFiles(activeLightId, activeDarkId);
          return {
            rotated: false,
            activeLightId,
            activeDarkId,
            reason: 'already_rotated_this_conversation',
          };
        }
      }

      let nextLightId = activeLightId;
      let nextDarkId = activeDarkId;
      if (activeLightId === activeDarkId) {
        const picked = pickRandomExcluding(sets, [activeLightId]);
        nextLightId = picked;
        nextDarkId = picked;
      } else {
        nextLightId = pickRandomExcluding(sets, [activeLightId]);
        nextDarkId = pickRandomExcluding(sets, [activeDarkId, nextLightId]);
      }

      if (!writeThemeFiles(nextLightId, nextDarkId)) {
        return { rotated: false, activeLightId, activeDarkId, reason: 'write_failed' };
      }

      const nextState = {
        ...st,
        activeLightId: nextLightId,
        activeDarkId: nextDarkId,
        autoRotate: force ? autoRotate : true,
        updatedAt: Date.now(),
      };
      if (convKey) nextState.lastRotatedConversation = convKey;
      if (!atomicWriteJson(STATE_PATH, nextState)) {
        writeThemeFiles(activeLightId, activeDarkId);
        return { rotated: false, activeLightId, activeDarkId, reason: 'state_write_failed' };
      }
      return { rotated: true, activeLightId: nextLightId, activeDarkId: nextDarkId };
    },
    (reason) => ({ rotated: false, activeLightId: null, activeDarkId: null, reason }),
  );
}

export function setAutoRotate(enabled) {
  return tryWithLock(
    () => {
      const sets = listWallpaperSets();
      const st = readState();
      const { activeLightId, activeDarkId } = resolveActiveSets(sets, st);
      const next = Boolean(enabled);
      const ok = atomicWriteJson(STATE_PATH, {
        ...st,
        activeLightId,
        activeDarkId,
        autoRotate: next,
        updatedAt: Date.now(),
      });
      return { ok, activeLightId, activeDarkId, autoRotate: ok ? next : st.autoRotate === true };
    },
    (reason) => ({ ok: false, reason }),
  );
}

export function applyFeatherColumn({ activePresetId, light, dark }) {
  return tryWithLock(
    () => {
      const st = readState();
      const current = buildFeatherStateFrom(st);
      const pair = sanitizeFeatherPair({ light, dark }, current.activeConfig);
      const presetIds = new Set(current.presets.map((p) => p.id));
      const nextPresetId =
        typeof activePresetId === 'string' && presetIds.has(activePresetId)
          ? activePresetId
          : current.activePresetId;

      const curLight = findRevisionFile(STORE_DIR, 'chat-column-light', 'svg');
      const curDark = findRevisionFile(STORE_DIR, 'chat-column-dark', 'svg');
      const nextRev =
        Math.max(
          getFileRevision(curLight, 'chat-column-light', 'svg'),
          getFileRevision(curDark, 'chat-column-dark', 'svg'),
        ) + 1;
      const nextLightName = `chat-column-light-r${nextRev}.svg`;
      const nextDarkName = `chat-column-dark-r${nextRev}.svg`;

      const okLight = atomicWriteFile(
        join(STORE_DIR, nextLightName),
        Buffer.from(buildChatColumnSvg('light', pair.light), 'utf-8'),
      );
      const okDark = atomicWriteFile(
        join(STORE_DIR, nextDarkName),
        Buffer.from(buildChatColumnSvg('dark', pair.dark), 'utf-8'),
      );
      if (!okLight || !okDark) return { ok: false, reason: 'svg_write_failed' };

      const nextState = {
        ...st,
        featherConfig: pair,
        featherPresetId: nextPresetId,
        updatedAt: Date.now(),
      };
      if (!atomicWriteJson(STATE_PATH, nextState)) {
        return { ok: false, reason: 'state_write_failed' };
      }

      const sets = listWallpaperSets();
      const { activeLightId, activeDarkId } = resolveActiveSets(sets, nextState);
      if (activeLightId || activeDarkId) writeThemeFiles(activeLightId, activeDarkId);
      pruneOldRevisions(STORE_DIR, 'chat-column-light', 'svg', nextLightName);
      pruneOldRevisions(STORE_DIR, 'chat-column-dark', 'svg', nextDarkName);
      pruneOldRevisions(PLUGIN_USER_DIR, 'chat-column-light', 'svg', nextLightName);
      pruneOldRevisions(PLUGIN_USER_DIR, 'chat-column-dark', 'svg', nextDarkName);
      return { ok: true, feather: buildFeatherStateFrom(nextState) };
    },
    (reason) => ({ ok: false, reason }),
  );
}

export function saveFeatherPreset({ id, name, light, dark }) {
  return tryWithLock(
    () => {
      const trimmedName = typeof name === 'string' ? name.trim().slice(0, 40) : '';
      if (!trimmedName) return { ok: false, reason: 'empty_preset_name' };

      const st = readState();
      const current = buildFeatherStateFrom(st);
      const custom = current.presets.filter((p) => !p.builtin);
      const pair = sanitizeFeatherPair({ light, dark }, current.activeConfig);

      let targetId = typeof id === 'string' && id.trim() ? id.trim() : '';
      if (targetId === 'default') return { ok: false, reason: 'cannot_modify_default' };
      if (targetId && !PRESET_ID_RE.test(targetId)) {
        return { ok: false, reason: 'invalid_preset_id' };
      }

      const existingIdx = targetId ? custom.findIndex((p) => p.id === targetId) : -1;
      if (existingIdx >= 0) {
        custom[existingIdx] = {
          id: targetId,
          name: trimmedName,
          builtin: false,
          light: pair.light,
          dark: pair.dark,
        };
      } else {
        if (custom.length >= MAX_CUSTOM_PRESETS) {
          return { ok: false, reason: 'preset_limit_reached' };
        }
        targetId = targetId || `p_${randomUUID().replace(/-/g, '').slice(0, 12)}`;
        custom.push({
          id: targetId,
          name: trimmedName,
          builtin: false,
          light: pair.light,
          dark: pair.dark,
        });
      }

      const nextState = {
        ...st,
        featherPresets: custom,
        featherPresetId: targetId,
        updatedAt: Date.now(),
      };
      if (!atomicWriteJson(STATE_PATH, nextState)) {
        return { ok: false, reason: 'state_write_failed' };
      }
      return { ok: true, presetId: targetId, feather: buildFeatherStateFrom(nextState) };
    },
    (reason) => ({ ok: false, reason }),
  );
}

export function deleteFeatherPreset(id) {
  return tryWithLock(
    () => {
      if (typeof id !== 'string' || !id || id === 'default') {
        return { ok: false, reason: 'cannot_delete_default' };
      }
      const st = readState();
      const current = buildFeatherStateFrom(st);
      const custom = current.presets.filter((p) => !p.builtin);
      const nextCustom = custom.filter((p) => p.id !== id);
      if (nextCustom.length === custom.length) return { ok: false, reason: 'preset_not_found' };

      const nextState = {
        ...st,
        featherPresets: nextCustom,
        featherPresetId: st.featherPresetId === id ? 'default' : st.featherPresetId,
        updatedAt: Date.now(),
      };
      if (!atomicWriteJson(STATE_PATH, nextState)) {
        return { ok: false, reason: 'state_write_failed' };
      }
      return { ok: true, feather: buildFeatherStateFrom(nextState) };
    },
    (reason) => ({ ok: false, reason }),
  );
}

export function updateWallpaperChatAsset(targetId, { mode, data, signature, reload = true }) {
  return tryWithLock(
    () => {
      const sets = listWallpaperSets();
      const id = normalizeSetId(targetId);
      const m = mode === 'dark' ? 'dark' : mode === 'light' ? 'light' : '';
      if (!id || !sets.includes(id) || !m) return { ok: false, reason: 'invalid_target' };
      if (typeof data !== 'string' || data.length === 0) {
        return { ok: false, reason: 'missing_chat_data' };
      }
      if (data.length > MAX_BASE64_LEN) return { ok: false, reason: 'asset_too_large' };

      const buf = Buffer.from(data, 'base64');
      if (!isValidWebp(buf)) return { ok: false, reason: 'invalid_webp' };

      const storeBakedDir = join(STORE_BAKED_DIR, id);
      const curFile = findRevisionFile(storeBakedDir, `chat-${m}`, 'webp');
      const nextRev = getFileRevision(curFile, `chat-${m}`, 'webp') + 1;
      const nextName = `chat-${m}-r${nextRev}.webp`;
      if (!atomicWriteFile(join(storeBakedDir, nextName), buf)) {
        return { ok: false, reason: 'write_failed' };
      }

      const st = readState();
      const currentFeather = buildFeatherStateFrom(st);
      const sig =
        typeof signature === 'string' && signature ? signature : currentFeather.layer1Signatures[m];
      const prevEntry = currentFeather.bakedBySet[id] || { ...currentFeather.layer1Signatures };
      const bakedBySet = {
        ...(st.bakedBySet && typeof st.bakedBySet === 'object' ? st.bakedBySet : {}),
        [id]: { ...prevEntry, [m]: sig },
      };
      const nextState = { ...st, bakedBySet, updatedAt: Date.now() };
      if (!atomicWriteJson(STATE_PATH, nextState)) {
        return { ok: false, reason: 'state_write_failed' };
      }

      const { activeLightId, activeDarkId } = resolveActiveSets(sets, nextState);
      const needsReload = reload && (activeLightId === id || activeDarkId === id);
      if (needsReload && !writeThemeFiles(activeLightId, activeDarkId)) {
        return { ok: false, reason: 'theme_write_failed' };
      }
      pruneOldRevisions(storeBakedDir, `chat-${m}`, 'webp', nextName);
      pruneOldRevisions(join(PLUGIN_USER_BAKED_DIR, id), `chat-${m}`, 'webp', nextName);
      return { ok: true, id, mode: m, feather: buildFeatherStateFrom(nextState) };
    },
    (reason) => ({ ok: false, reason }),
  );
}

export function stageWallpaperAsset(uploadId, name, base64Data) {
  if (typeof uploadId !== 'string' || !UPLOAD_ID_RE.test(uploadId)) {
    return { ok: false, reason: 'invalid_upload_id' };
  }
  if (typeof name !== 'string' || !ALLOWED_ASSETS.has(name)) {
    return { ok: false, reason: 'invalid_asset_name' };
  }
  if (typeof base64Data !== 'string' || base64Data.length === 0) {
    return { ok: false, reason: 'empty_asset_data' };
  }
  if (base64Data.length > MAX_BASE64_LEN) {
    return { ok: false, reason: 'asset_too_large' };
  }
  const buf = Buffer.from(base64Data, 'base64');
  if (!isValidWebp(buf)) return { ok: false, reason: 'invalid_webp' };
  const dest = join(STAGE_DIR, uploadId, `${name}.webp`);
  if (!atomicWriteFile(dest, buf)) return { ok: false, reason: 'stage_write_failed' };
  return { ok: true, bytes: buf.length };
}

export function discardWallpaperStaging(uploadId) {
  if (typeof uploadId !== 'string' || !UPLOAD_ID_RE.test(uploadId)) return;
  try {
    rmSync(join(STAGE_DIR, uploadId), { recursive: true, force: true });
  } catch {}
}

export function commitWallpaperImport(uploadId, { applyMode = 'none' } = {}) {
  if (typeof uploadId !== 'string' || !UPLOAD_ID_RE.test(uploadId)) {
    return { ok: false, reason: 'invalid_upload_id' };
  }
  return tryWithLock(
    () => {
      cleanupStaleStaging();
      const stagePath = join(STAGE_DIR, uploadId);
      const files = ['home.webp', 'thumb.webp', 'chat-light.webp', 'chat-dark.webp'];

      for (const fname of files) {
        const p = join(stagePath, fname);
        try {
          if (statSync(p).size < 12) return { ok: false, reason: `invalid_${fname}` };
        } catch {
          return { ok: false, reason: `missing_${fname}` };
        }
      }

      mkdirSync(STORE_WALLPAPERS_DIR, { recursive: true });
      const nextId = `u_${Date.now().toString(36)}_${randomUUID().replace(/-/g, '').slice(0, 6)}`;
      const tmpTarget = join(STORE_WALLPAPERS_DIR, `.tmp-${nextId}-${process.pid}`);
      const finalTarget = join(STORE_WALLPAPERS_DIR, nextId);

      try {
        rmSync(tmpTarget, { recursive: true, force: true });
        mkdirSync(tmpTarget, { recursive: true });
        for (const fname of files) {
          copyFileSync(join(stagePath, fname), join(tmpTarget, fname));
        }
        if (!renameWithRetry(tmpTarget, finalTarget)) {
          rmSync(tmpTarget, { recursive: true, force: true });
          return { ok: false, reason: 'commit_rename_failed' };
        }
      } catch {
        try {
          rmSync(tmpTarget, { recursive: true, force: true });
        } catch {}
        return { ok: false, reason: 'commit_write_failed' };
      } finally {
        discardWallpaperStaging(uploadId);
      }

      const st = readState();
      const autoRotate = st.autoRotate === true;
      const currentSigs = buildFeatherStateFrom(st).layer1Signatures;
      const bakedBySet = {
        ...(st.bakedBySet && typeof st.bakedBySet === 'object' ? st.bakedBySet : {}),
        [nextId]: { ...currentSigs },
      };
      const allSets = listWallpaperSets();
      const prevSets = allSets.filter((s) => s !== nextId);
      const effectiveApply = prevSets.length === 0 ? 'both' : normalizeApplyMode(applyMode, 'none');
      const prev = resolveActiveSets(allSets, st);
      let nextLightId = prev.activeLightId;
      let nextDarkId = prev.activeDarkId;
      if (effectiveApply === 'light' || effectiveApply === 'both') nextLightId = nextId;
      if (effectiveApply === 'dark' || effectiveApply === 'both') nextDarkId = nextId;

      const themeChanged = nextLightId !== prev.activeLightId || nextDarkId !== prev.activeDarkId;
      if ((themeChanged || !prev.themeValid) && !writeThemeFiles(nextLightId, nextDarkId)) {
        return { ok: false, reason: 'theme_write_failed' };
      }

      const nextState = {
        ...st,
        activeLightId: nextLightId,
        activeDarkId: nextDarkId,
        bakedBySet,
        autoRotate,
        updatedAt: Date.now(),
      };
      if (!atomicWriteJson(STATE_PATH, nextState)) {
        if (themeChanged) writeThemeFiles(prev.activeLightId, prev.activeDarkId);
        return { ok: false, reason: 'state_write_failed' };
      }
      return {
        ok: true,
        id: nextId,
        activeLightId: nextLightId,
        activeDarkId: nextDarkId,
        autoRotate,
        feather: buildFeatherStateFrom(nextState),
      };
    },
    (reason) => ({ ok: false, reason }),
  );
}

function resolveCanonical(p) {
  try {
    return realpathSync(p);
  } catch {
    return resolve(p);
  }
}

const entryPath = process.argv[1] ? resolveCanonical(process.argv[1]) : '';
const selfPath = resolveCanonical(fileURLToPath(import.meta.url));
const isMain =
  Boolean(entryPath) &&
  (platform() === 'win32'
    ? entryPath.toLowerCase() === selfPath.toLowerCase()
    : entryPath === selfPath);

if (isMain) {
  const args = new Set(process.argv.slice(2));
  if (args.has('--hook')) {
    let done = false;
    let raw = '';
    const finish = () => {
      if (done) return;
      done = true;
      let conversationId = '';
      try {
        const parsed = raw.trim() ? JSON.parse(raw) : null;
        if (typeof parsed?.conversationId === 'string') conversationId = parsed.conversationId;
      } catch {}
      try {
        rotateIfNeeded(false, conversationId);
      } catch {}
      process.stdout.write('{}\n');
      process.exit(0);
    };
    process.stdin.setEncoding('utf-8');
    process.stdin.on('data', (chunk) => {
      if (raw.length < 65536) raw += chunk;
    });
    process.stdin.on('end', finish);
    process.stdin.on('error', finish);
    setTimeout(finish, 1200).unref();
  } else {
    const res = rotateIfNeeded(false);
    if (args.has('--print')) process.stdout.write(JSON.stringify(res) + '\n');
  }
}
