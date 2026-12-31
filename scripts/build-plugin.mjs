import { execFileSync } from 'node:child_process';
import {
  copyFileSync,
  cpSync,
  existsSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const PLUGIN_SRC = join(ROOT, 'plugin');
const DIST_DIR = join(ROOT, 'dist');
const VP_BIN = join(ROOT, 'node_modules', 'vite-plus', 'bin', 'vp');

function dirSizeBytes(dir) {
  let total = 0;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) total += dirSizeBytes(full);
    else total += statSync(full).size;
  }
  return total;
}

rmSync(DIST_DIR, { recursive: true, force: true });
cpSync(PLUGIN_SRC, DIST_DIR, { recursive: true });

for (const doc of ['LICENSE', 'README.md', 'README.zh-CN.md']) {
  const src = join(ROOT, doc);
  if (existsSync(src)) copyFileSync(src, join(DIST_DIR, doc));
}

execFileSync(process.execPath, [VP_BIN, 'build'], {
  cwd: ROOT,
  stdio: 'inherit',
});

const builtIndex = join(DIST_DIR, 'assets', 'index.html');
const galleryHtml = join(DIST_DIR, 'assets', 'gallery-app.html');
if (!existsSync(builtIndex)) {
  throw new Error(`Expected Vite single-file output at ${builtIndex}`);
}
let html = readFileSync(builtIndex, 'utf-8');
const styleRe = /<style\b[^>]*rel=["']stylesheet["'][^>]*>[\s\S]*?<\/style>/i;
const scriptRe = /<script\b[^>]*type=["']module["'][^>]*>[\s\S]*?<\/script>/i;
const styleMatch = html.match(styleRe);
if (styleMatch) {
  const cleanStyle = styleMatch[0].replace(/\s+crossorigin\b/gi, '');
  html = html.replace(styleRe, () => cleanStyle);
}
const scriptMatch = html.match(scriptRe);
if (!scriptMatch) {
  throw new Error('Expected inline <script type="module"> in single-file HTML output');
}
const cleanScript = scriptMatch[0].replace(/\s+crossorigin\b/gi, '');
html = html.replace(scriptRe, () => '');
const bodyClose = html.lastIndexOf('</body>');
if (bodyClose < 0) {
  throw new Error('Expected closing </body> tag in single-file HTML output');
}
html = `${html.slice(0, bodyClose)}    ${cleanScript}\n  ${html.slice(bodyClose)}`;

const requiredAnchors = [
  ['<meta name="color-scheme">', /<meta\s+name="color-scheme"\s+content="[^"]*"\s*\/?>/i],
  ['<html lang="...">', /<html\s+lang="[^"]*">/i],
  ['<style id="host-boot">', /<style id="host-boot">[^<]*<\/style>/i],
  ['<body>', /<body>/i],
  [
    '<script id="wallpapers-boot">',
    /<script\s+id="wallpapers-boot"\s+type="application\/json">[^<]*<\/script>/i,
  ],
];
for (const [label, pattern] of requiredAnchors) {
  if (!pattern.test(html)) {
    throw new Error(`Built gallery-app.html missing required host-theme anchor: ${label}`);
  }
}

writeFileSync(builtIndex, html, 'utf-8');
renameSync(builtIndex, galleryHtml);

const htmlKiB = (statSync(galleryHtml).size / 1024).toFixed(1);
const distKiB = (dirSizeBytes(DIST_DIR) / 1024).toFixed(1);
console.log(
  `Built plugin bundle -> ${resolve(DIST_DIR)} (gallery-app.html: ${htmlKiB} KiB, total dist: ${distKiB} KiB)`,
);
