#!/usr/bin/env node
import { existsSync, readFileSync, statSync } from 'node:fs';
import { join, sep } from 'node:path';
import { createInterface } from 'node:readline';
import {
  PLUGIN_ROOT,
  applyFeatherColumn,
  commitWallpaperImport,
  deleteFeatherPreset,
  deleteWallpaperSet,
  discardWallpaperStaging,
  getGallerySnapshot,
  getSetSourceDir,
  saveFeatherPreset,
  saveHostUiState,
  selectWallpaperSet,
  setAutoRotate,
  stageWallpaperAsset,
  updateWallpaperChatAsset,
} from '../scripts/rotate-wallpaper.mjs';

const SERVER_INFO = { name: 'custom-wallpapers', version: '1.0.0' };
const RESOURCE_URI = 'ui://custom-wallpapers/gallery.html';
const RESOURCE_MIME = 'text/html;profile=mcp-app';
const RESOURCE_META = { ui: { prefersBorder: false } };
const GALLERY_HTML_PATH = join(PLUGIN_ROOT, 'assets', 'gallery-app.html');
const BOOTSTRAP_PAGE_SIZE = 12;
const MAX_PAGE_LIMIT = 100;
const MAX_BOOT_THUMB_CHARS = 3 * 1024 * 1024;

const MODE_CONFIG_SCHEMA = {
  type: 'object',
  properties: {
    rOuter: { type: 'number' },
    rInner: { type: 'number' },
    fadeMax: { type: 'number' },
    curve: { type: 'string', enum: ['quintic', 'cubic', 'cosine', 'linear'] },
    blurPx: { type: 'number' },
    colRamp: { type: 'number' },
    colOpacity: { type: 'number' },
  },
  additionalProperties: false,
};

const TOOLS = [
  {
    name: 'open_gallery',
    title: 'Wallpapers',
    description:
      'Open the Custom Wallpapers gallery to browse, batch-import, delete, tune feathering, and independently assign Light and Dark wallpapers.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
    _meta: {
      ui: { resourceUri: RESOURCE_URI },
      'com.google.antigravity/ui': {
        entrypoints: [
          { type: 'aux_pane', title: 'Wallpapers', hideFloatingComposer: true },
          { type: 'global', title: 'Wallpapers' },
        ],
      },
    },
  },
  {
    name: 'list_items',
    description:
      'Return preview thumbnails, active Light/Dark assignments, and feather settings for the wallpaper gallery.',
    inputSchema: {
      type: 'object',
      properties: {
        hostTheme: { type: 'string', enum: ['light', 'dark'] },
        hostBg: { type: 'string' },
        ids: {
          type: 'array',
          items: { type: 'string' },
          maxItems: MAX_PAGE_LIMIT,
        },
        metaOnly: { type: 'boolean' },
      },
      additionalProperties: false,
    },
    _meta: { ui: { visibility: ['app'] } },
  },
  {
    name: 'sync_theme',
    description: 'Persist host theme and background color for flash-free initial HTML rendering.',
    inputSchema: {
      type: 'object',
      properties: {
        theme: { type: 'string', enum: ['light', 'dark'] },
        bg: { type: 'string' },
      },
      additionalProperties: false,
    },
    _meta: { ui: { visibility: ['app'] } },
  },
  {
    name: 'select_item',
    description: 'Assign a wallpaper to Light, Dark, or both modes.',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string' },
        mode: { type: 'string', enum: ['light', 'dark', 'both'] },
      },
      required: ['id'],
      additionalProperties: false,
    },
    _meta: { ui: { visibility: ['app'] } },
  },
  {
    name: 'delete_item',
    description: 'Delete a user-imported wallpaper from persistent storage and plugin projection.',
    inputSchema: {
      type: 'object',
      properties: { id: { type: 'string' } },
      required: ['id'],
      additionalProperties: false,
    },
    _meta: { ui: { visibility: ['app'] } },
  },
  {
    name: 'set_auto_rotate',
    description: 'Enable or disable random wallpaper rotation when starting a new conversation.',
    inputSchema: {
      type: 'object',
      properties: { enabled: { type: 'boolean' } },
      required: ['enabled'],
      additionalProperties: false,
    },
    _meta: { ui: { visibility: ['app'] } },
  },
  {
    name: 'stage_asset',
    description: 'Stage one processed WebP wallpaper file prior to atomic import.',
    inputSchema: {
      type: 'object',
      properties: {
        uploadId: { type: 'string' },
        name: {
          type: 'string',
          enum: ['home', 'thumb', 'chat-light', 'chat-dark'],
        },
        data: { type: 'string' },
      },
      required: ['uploadId', 'name', 'data'],
      additionalProperties: false,
    },
    _meta: { ui: { visibility: ['app'] } },
  },
  {
    name: 'commit_import',
    description: 'Commit staged WebP files into a new wallpaper entry.',
    inputSchema: {
      type: 'object',
      properties: {
        uploadId: { type: 'string' },
        applyMode: { type: 'string', enum: ['none', 'light', 'dark', 'both'] },
      },
      required: ['uploadId'],
      additionalProperties: false,
    },
    _meta: { ui: { visibility: ['app'] } },
  },
  {
    name: 'discard_import',
    description: 'Discard temporary staged files for a cancelled or failed upload.',
    inputSchema: {
      type: 'object',
      properties: { uploadId: { type: 'string' } },
      required: ['uploadId'],
      additionalProperties: false,
    },
    _meta: { ui: { visibility: ['app'] } },
  },
  {
    name: 'apply_feather',
    description: 'Save active feather settings and regenerate user chat-column SVGs.',
    inputSchema: {
      type: 'object',
      properties: {
        activePresetId: { type: 'string' },
        light: MODE_CONFIG_SCHEMA,
        dark: MODE_CONFIG_SCHEMA,
      },
      required: ['light', 'dark'],
      additionalProperties: false,
    },
    _meta: { ui: { visibility: ['app'] } },
  },
  {
    name: 'save_preset',
    description: 'Create or update a named custom feather preset.',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string' },
        name: { type: 'string' },
        light: MODE_CONFIG_SCHEMA,
        dark: MODE_CONFIG_SCHEMA,
      },
      required: ['name', 'light', 'dark'],
      additionalProperties: false,
    },
    _meta: { ui: { visibility: ['app'] } },
  },
  {
    name: 'delete_preset',
    description: 'Delete a custom feather preset.',
    inputSchema: {
      type: 'object',
      properties: { id: { type: 'string' } },
      required: ['id'],
      additionalProperties: false,
    },
    _meta: { ui: { visibility: ['app'] } },
  },
  {
    name: 'get_source',
    description: 'Read a wallpaper original home WebP source image for client-side feather baking.',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string' },
      },
      required: ['id'],
      additionalProperties: false,
    },
    _meta: { ui: { visibility: ['app'] } },
  },
  {
    name: 'update_chat',
    description:
      'Atomically write a re-baked chat-light or chat-dark WebP into persistent storage and plugin projection.',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string' },
        mode: { type: 'string', enum: ['light', 'dark'] },
        data: { type: 'string' },
        signature: { type: 'string' },
        reload: { type: 'boolean' },
      },
      required: ['id', 'mode', 'data'],
      additionalProperties: false,
    },
    _meta: { ui: { visibility: ['app'] } },
  },
];

const MAX_THUMB_CACHE_ENTRIES = 64;
const thumbCache = new Map();
let htmlTemplateCache = null;

function readGalleryTemplate() {
  const st = statSync(GALLERY_HTML_PATH);
  if (
    htmlTemplateCache &&
    htmlTemplateCache.mtimeMs === st.mtimeMs &&
    htmlTemplateCache.size === st.size
  ) {
    return htmlTemplateCache.html;
  }
  const html = readFileSync(GALLERY_HTML_PATH, 'utf-8');
  htmlTemplateCache = { mtimeMs: st.mtimeMs, size: st.size, html };
  return html;
}

function serializeInlineJson(value) {
  return JSON.stringify(value)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}

function pruneThumbCache(sets) {
  if (thumbCache.size === 0) return;
  const validPaths = new Set();
  for (const id of sets) {
    const dir = getSetSourceDir(id);
    if (!dir) continue;
    validPaths.add(join(dir, 'thumb.webp'));
  }
  for (const key of thumbCache.keys()) {
    if (!validPaths.has(key)) thumbCache.delete(key);
  }
}

function readThumbDataUrl(setId) {
  const dir = getSetSourceDir(setId);
  if (!dir) return '';
  const thumbPath = join(dir, 'thumb.webp');
  const isThumb = existsSync(thumbPath);
  const filePath = isThumb ? thumbPath : join(dir, 'home.webp');
  try {
    const mtimeMs = statSync(filePath).mtimeMs;
    if (isThumb) {
      const cached = thumbCache.get(filePath);
      if (cached && cached.mtimeMs === mtimeMs) {
        thumbCache.delete(filePath);
        thumbCache.set(filePath, cached);
        return cached.dataUrl;
      }
    }
    const dataUrl = `data:image/webp;base64,${readFileSync(filePath).toString('base64')}`;
    if (isThumb) {
      thumbCache.delete(filePath);
      thumbCache.set(filePath, { mtimeMs, dataUrl });
      while (thumbCache.size > MAX_THUMB_CACHE_ENTRIES) {
        const oldestKey = thumbCache.keys().next().value;
        if (oldestKey === undefined) break;
        thumbCache.delete(oldestKey);
      }
    }
    return dataUrl;
  } catch {
    thumbCache.delete(filePath);
    return '';
  }
}

function buildItemPayload(id) {
  return { id, thumb: readThumbDataUrl(id) };
}

function buildBootItems(sets) {
  const items = [];
  let totalChars = 0;
  for (const id of sets) {
    if (items.length >= BOOTSTRAP_PAGE_SIZE) break;
    const item = buildItemPayload(id);
    if (items.length > 0 && totalChars + item.thumb.length > MAX_BOOT_THUMB_CHARS) break;
    totalChars += item.thumb.length;
    items.push(item);
  }
  return items;
}

function send(msg) {
  try {
    process.stdout.write(JSON.stringify(msg) + '\n');
  } catch {}
}

function sendResult(id, result) {
  send({ jsonrpc: '2.0', id, result });
}

function sendError(id, code, message) {
  send({ jsonrpc: '2.0', id, error: { code, message } });
}

function toolOk(text, structuredContent) {
  return { content: [{ type: 'text', text }], structuredContent };
}

function toolErr(text) {
  return { isError: true, content: [{ type: 'text', text }] };
}

function buildMetaPayload(snap) {
  return {
    activeLightId: snap.activeLightId,
    activeDarkId: snap.activeDarkId,
    autoRotate: snap.autoRotate,
    setIds: snap.sets,
    feather: snap.feather,
  };
}

function handleToolCall(name, args) {
  if (name === 'open_gallery') {
    const { activeLightId, activeDarkId, autoRotate } = getGallerySnapshot({ syncThemes: true });
    return toolOk('Opened Wallpapers gallery.', { activeLightId, activeDarkId, autoRotate });
  }

  if (name === 'list_items') {
    if (args.hostTheme || args.hostBg) {
      saveHostUiState({ theme: args.hostTheme, bg: args.hostBg });
    }
    const snap = getGallerySnapshot({ syncThemes: true });
    pruneThumbCache(snap.sets);
    const meta = buildMetaPayload(snap);
    if (args.metaOnly === true) {
      return toolOk('Synced gallery metadata.', meta);
    }
    if (Array.isArray(args.ids)) {
      const validSet = new Set(snap.sets);
      const seen = new Set();
      const targetIds = [];
      for (const rawId of args.ids) {
        if (typeof rawId !== 'string' || !validSet.has(rawId) || seen.has(rawId)) continue;
        seen.add(rawId);
        targetIds.push(rawId);
        if (targetIds.length >= MAX_PAGE_LIMIT) break;
      }
      return toolOk('Loaded requested wallpapers.', {
        ...meta,
        items: targetIds.map((id) => buildItemPayload(id)),
      });
    }
    return toolOk('Loaded wallpapers.', {
      ...meta,
      items: snap.sets.map((id) => buildItemPayload(id)),
    });
  }

  if (name === 'sync_theme') {
    if (!saveHostUiState({ theme: args.theme, bg: args.bg })) {
      return toolErr('Failed to sync host theme.');
    }
    return toolOk('Synced host theme.', {});
  }

  if (name === 'select_item') {
    const res = selectWallpaperSet(args.id, args.mode);
    if (!res.ok) return toolErr(res.reason || 'Failed to switch wallpaper.');
    return toolOk('Switched wallpaper.', {
      activeLightId: res.activeLightId,
      activeDarkId: res.activeDarkId,
      autoRotate: res.autoRotate,
      changed: res.changed,
    });
  }

  if (name === 'delete_item') {
    const sourceDir = getSetSourceDir(args.id);
    const res = deleteWallpaperSet(args.id);
    if (!res.ok) return toolErr(res.reason || 'Failed to delete wallpaper.');
    if (sourceDir) {
      const prefix = `${sourceDir}${sep}`;
      for (const key of thumbCache.keys()) {
        if (key.startsWith(prefix)) thumbCache.delete(key);
      }
    }
    return toolOk('Deleted wallpaper.', {
      deletedId: res.deletedId,
      activeLightId: res.activeLightId,
      activeDarkId: res.activeDarkId,
      autoRotate: res.autoRotate,
      feather: res.feather,
    });
  }

  if (name === 'set_auto_rotate') {
    if (typeof args.enabled !== 'boolean') return toolErr('Missing boolean "enabled".');
    const res = setAutoRotate(args.enabled);
    if (!res.ok) return toolErr('Failed to save setting.');
    return toolOk(res.autoRotate ? 'Enabled new-chat rotation.' : 'Locked current wallpaper.', {
      activeLightId: res.activeLightId,
      activeDarkId: res.activeDarkId,
      autoRotate: res.autoRotate,
    });
  }

  if (name === 'stage_asset') {
    const res = stageWallpaperAsset(args.uploadId, args.name, args.data);
    if (!res.ok) return toolErr(res.reason || 'Failed to stage asset.');
    return toolOk('Staged asset.', { bytes: res.bytes });
  }

  if (name === 'commit_import') {
    const res = commitWallpaperImport(args.uploadId, { applyMode: args.applyMode });
    if (!res.ok) return toolErr(res.reason || 'Failed to commit import.');
    const item = buildItemPayload(res.id);
    return toolOk('Imported wallpaper.', {
      id: res.id,
      activeLightId: res.activeLightId,
      activeDarkId: res.activeDarkId,
      autoRotate: res.autoRotate,
      item,
      feather: res.feather,
    });
  }

  if (name === 'discard_import') {
    discardWallpaperStaging(args.uploadId);
    return toolOk('Discarded staging.', {});
  }

  if (name === 'apply_feather') {
    const res = applyFeatherColumn({
      activePresetId: args.activePresetId,
      light: args.light,
      dark: args.dark,
    });
    if (!res.ok) return toolErr(res.reason || 'Failed to apply feather column.');
    return toolOk('Updated feather settings.', { feather: res.feather });
  }

  if (name === 'save_preset') {
    const res = saveFeatherPreset({
      id: args.id,
      name: args.name,
      light: args.light,
      dark: args.dark,
    });
    if (!res.ok) return toolErr(res.reason || 'Failed to save preset.');
    return toolOk('Saved preset.', { presetId: res.presetId, feather: res.feather });
  }

  if (name === 'delete_preset') {
    const res = deleteFeatherPreset(args.id);
    if (!res.ok) return toolErr(res.reason || 'Failed to delete preset.');
    return toolOk('Deleted preset.', { feather: res.feather });
  }

  if (name === 'get_source') {
    const dir = getSetSourceDir(args.id);
    if (!dir) return toolErr('Invalid wallpaper source request.');
    const filePath = join(dir, 'home.webp');
    if (!existsSync(filePath)) return toolErr('Missing source wallpaper.');
    const dataUrl = `data:image/webp;base64,${readFileSync(filePath).toString('base64')}`;
    return toolOk('Loaded source.', { id: String(args.id), dataUrl });
  }

  if (name === 'update_chat') {
    const res = updateWallpaperChatAsset(args.id, {
      mode: args.mode,
      data: args.data,
      signature: args.signature,
      reload: args.reload !== false,
    });
    if (!res.ok) return toolErr(res.reason || 'Failed to update chat wallpaper.');
    return toolOk('Updated chat wallpaper.', { id: res.id, mode: res.mode, feather: res.feather });
  }

  return toolErr(`Unknown tool: ${name}`);
}

function renderGalleryHtml() {
  let html = readGalleryTemplate();
  const snap = getGallerySnapshot({ syncThemes: true });
  pruneThumbCache(snap.sets);
  const { theme, bg } = snap.hostUi;
  if (theme) {
    const cls = theme === 'dark' ? ' class="dark"' : '';
    const bgStyle = bg ? `--color-background-primary:${bg};background-color:${bg};` : '';
    html = html
      .replace(
        /<meta\s+name="color-scheme"\s+content="[^"]*"\s*\/?>/i,
        () => `<meta name="color-scheme" content="${theme}" />`,
      )
      .replace(
        /<html\s+lang="[^"]*">/i,
        () =>
          `<html lang="en"${cls} data-theme="${theme}" style="color-scheme:${theme};${bgStyle}">`,
      );
    if (bg) {
      html = html
        .replace(
          /<style id="host-boot">[^<]*<\/style>/i,
          () =>
            `<style id="host-boot">html,body{background:${bg};margin:0;min-height:100%}</style>`,
        )
        .replace(/<body>/i, () => `<body style="background:${bg}">`);
    }
  }
  const bootJson = serializeInlineJson({
    activeLightId: snap.activeLightId,
    activeDarkId: snap.activeDarkId,
    autoRotate: snap.autoRotate,
    items: buildBootItems(snap.sets),
    feather: snap.feather,
  });
  html = html.replace(
    /<script\s+id="wallpapers-boot"\s+type="application\/json">[^<]*<\/script>/i,
    () => `<script id="wallpapers-boot" type="application/json">${bootJson}</script>`,
  );
  return html;
}

function scheduleWarmup() {
  const timer = setTimeout(() => {
    try {
      readGalleryTemplate();
      const snap = getGallerySnapshot({ syncThemes: false });
      buildBootItems(snap.sets);
    } catch {}
  }, 50);
  timer.unref();
}

function handleMessage(msg) {
  if (!msg || typeof msg !== 'object') return;
  if (msg.id === undefined || msg.id === null || typeof msg.method !== 'string') return;
  const params = msg.params && typeof msg.params === 'object' ? msg.params : {};

  try {
    switch (msg.method) {
      case 'initialize':
        sendResult(msg.id, {
          protocolVersion:
            typeof params.protocolVersion === 'string' ? params.protocolVersion : '2025-11-25',
          capabilities: { tools: {}, resources: {} },
          serverInfo: SERVER_INFO,
        });
        return;

      case 'ping':
        sendResult(msg.id, {});
        return;

      case 'tools/list':
        sendResult(msg.id, { tools: TOOLS });
        return;

      case 'tools/call':
        sendResult(
          msg.id,
          handleToolCall(
            typeof params.name === 'string' ? params.name : '',
            params.arguments && typeof params.arguments === 'object' ? params.arguments : {},
          ),
        );
        return;

      case 'resources/list':
        sendResult(msg.id, {
          resources: [
            {
              uri: RESOURCE_URI,
              name: 'Wallpapers Gallery',
              description: 'Visual gallery for browsing, importing, and tuning Custom Wallpapers.',
              mimeType: RESOURCE_MIME,
              _meta: RESOURCE_META,
            },
          ],
        });
        return;

      case 'resources/templates/list':
        sendResult(msg.id, { resourceTemplates: [] });
        return;

      case 'resources/read':
        if (params.uri !== RESOURCE_URI) {
          sendError(msg.id, -32002, `Resource not found: ${params.uri}`);
          return;
        }
        sendResult(msg.id, {
          contents: [
            {
              uri: RESOURCE_URI,
              mimeType: RESOURCE_MIME,
              text: renderGalleryHtml(),
              _meta: RESOURCE_META,
            },
          ],
        });
        return;

      default:
        sendError(msg.id, -32601, `Method not found: ${msg.method}`);
    }
  } catch (err) {
    sendError(msg.id, -32603, err instanceof Error ? err.message : String(err));
  }
}

process.stdout.on('error', (err) => {
  if (err?.code === 'EPIPE') process.exit(0);
});
process.stdin.on('error', () => process.exit(0));

const rl = createInterface({ input: process.stdin, crlfDelay: Infinity });
rl.on('line', (line) => {
  const trimmed = line.trim();
  if (!trimmed) return;
  let parsed;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    sendError(null, -32700, 'Parse error');
    return;
  }
  handleMessage(parsed);
});
rl.on('close', () => process.exit(0));
scheduleWarmup();
