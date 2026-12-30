import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readdirSync, rmSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const DIST_DIR = join(ROOT, 'dist');
const TARGET_DIR = join(homedir(), '.gemini', 'config', 'plugins', 'custom-wallpapers');
const skipBuild = process.argv.includes('--skip-build');

function isPreservedRuntimePath(relPosix) {
  return (
    relPosix === 'assets/user' ||
    relPosix.startsWith('assets/user/') ||
    relPosix === 'themes/user-dark.json' ||
    relPosix === 'themes/user-light.json'
  );
}

function pruneObsolete(srcDir, dstDir, prefix = '') {
  if (!existsSync(dstDir)) return;
  for (const entry of readdirSync(dstDir, { withFileTypes: true })) {
    const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (isPreservedRuntimePath(rel)) continue;
    const srcPath = join(srcDir, entry.name);
    const dstPath = join(dstDir, entry.name);
    if (entry.isDirectory() && rel === 'themes' && !existsSync(srcPath)) {
      pruneObsolete(srcPath, dstPath, rel);
    } else if (!existsSync(srcPath)) {
      try {
        rmSync(dstPath, { recursive: true, force: true, maxRetries: 3, retryDelay: 50 });
      } catch (err) {
        console.warn(
          `Warning: failed to prune ${rel}: ${err instanceof Error ? err.message : String(err)}`,
        );
      }
    } else if (entry.isDirectory()) {
      pruneObsolete(srcPath, dstPath, rel);
    }
  }
}

if (!skipBuild) {
  execFileSync(process.execPath, [join(ROOT, 'scripts', 'build-plugin.mjs')], {
    cwd: ROOT,
    stdio: 'inherit',
  });
}

if (!existsSync(join(DIST_DIR, 'plugin.json'))) {
  throw new Error('dist/plugin.json not found. Run pnpm build first.');
}

mkdirSync(TARGET_DIR, { recursive: true });
cpSync(DIST_DIR, TARGET_DIR, { recursive: true, force: true });
pruneObsolete(DIST_DIR, TARGET_DIR);

const modUrl = pathToFileURL(join(TARGET_DIR, 'scripts', 'rotate-wallpaper.mjs')).href;
const { ensureThemesSynced, getWallpaperStatus } = await import(modUrl);
ensureThemesSynced();
const status = getWallpaperStatus();

console.log(`Deployed dist -> ${TARGET_DIR}`);
console.log(
  `Synced persistent store: ${status.sets.length} wallpaper(s), activeLight=${status.activeLightId ?? 'none'}, activeDark=${status.activeDarkId ?? 'none'}, autoRotate=${status.autoRotate}`,
);
