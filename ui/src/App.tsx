import {
  App as McpApp,
  applyDocumentTheme,
  applyHostFonts,
  applyHostStyleVariables,
} from '@modelcontextprotocol/ext-apps/app-with-deps';
import { cn } from 'cn';
import { ImagePlus, Moon, Plus, RefreshCw, SlidersHorizontal, Sun } from 'lucide-react';
import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { DeleteConfirmDialog } from '#components/DeleteConfirmDialog';
import { FeatherTunerDialog } from '#components/FeatherTunerDialog';
import { GalleryCard } from '#components/GalleryCard';
import { ImportDialog } from '#components/ImportDialog';
import { Button } from '#components/ui/button';
import { Label } from '#components/ui/label';
import { Skeleton } from '#components/ui/skeleton';
import { Switch } from '#components/ui/switch';
import { Tabs, TabsList, TabsTrigger } from '#components/ui/tabs';
import { TooltipProvider } from '#components/ui/tooltip';
import { isImageFile } from '#lib/feather';
import { I18nContext, MESSAGES, type Locale, resolveLocale } from '#lib/i18n';
import {
  INITIAL_FEATHER_STATE,
  type FeatherState,
  type PreviewMode,
  type SelectMode,
  type WallpaperItem,
} from '#lib/types';

const PAGE_SIZE = 12;

interface BootPayload {
  activeLightId: string | null;
  activeDarkId: string | null;
  autoRotate: boolean;
  items: WallpaperItem[];
  feather?: FeatherState;
}

function readBootPayload(): BootPayload | null {
  const el = document.getElementById('wallpapers-boot');
  const raw = el?.textContent?.trim();
  el?.remove();
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<BootPayload>;
    if (!Array.isArray(parsed?.items)) return null;
    return {
      activeLightId: parsed.activeLightId ?? null,
      activeDarkId: parsed.activeDarkId ?? null,
      autoRotate: parsed.autoRotate === true,
      items: parsed.items,
      feather: parsed.feather,
    };
  } catch {
    return null;
  }
}

const initialBoot = readBootPayload();
const hasInitialBoot = initialBoot !== null;

const preInjectedTheme = document.documentElement.dataset.theme;
const initialSystemMode: PreviewMode =
  preInjectedTheme === 'dark' || preInjectedTheme === 'light'
    ? preInjectedTheme
    : window.matchMedia('(prefers-color-scheme: dark)').matches
      ? 'dark'
      : 'light';

function syncDocumentDarkClass(theme: PreviewMode): void {
  document.documentElement.dataset.theme = theme;
  document.documentElement.classList.toggle('dark', theme === 'dark');
  document.documentElement.style.colorScheme = theme;
}

export function App() {
  const autoRotateId = useId();
  const appRef = useRef<McpApp | null>(null);
  const bootPromiseRef = useRef<Promise<void> | null>(null);
  const manualPreviewRef = useRef(false);
  const selectSeqRef = useRef(0);
  const toggleSeqRef = useRef(0);
  const loadEpochRef = useRef(0);
  const deletedIdsRef = useRef<Set<string>>(new Set());
  const toastTimerRef = useRef<number | undefined>(undefined);
  const lastSyncedHostUiRef = useRef<{ theme?: PreviewMode; bg?: string }>({});

  const [locale, setLocale] = useState<Locale>(() => resolveLocale());
  const t = MESSAGES[locale];
  const tRef = useRef(t);
  tRef.current = t;

  const [hostReady, setHostReady] = useState(
    preInjectedTheme === 'dark' || preInjectedTheme === 'light',
  );
  const [connected, setConnected] = useState(false);
  const [loading, setLoading] = useState(!hasInitialBoot);
  const [loadError, setLoadError] = useState<'loadFailed' | 'connectFailed' | null>(null);
  const [partialLoadError, setPartialLoadError] = useState(false);
  const [items, setItems] = useState<WallpaperItem[]>(() => initialBoot?.items ?? []);
  const itemsRef = useRef(items);
  itemsRef.current = items;
  const [activeLightId, setActiveLightId] = useState<string | null>(
    () => initialBoot?.activeLightId ?? null,
  );
  const [activeDarkId, setActiveDarkId] = useState<string | null>(
    () => initialBoot?.activeDarkId ?? null,
  );
  const [autoRotate, setAutoRotate] = useState(() => initialBoot?.autoRotate ?? false);
  const [previewMode, setPreviewMode] = useState<PreviewMode>(initialSystemMode);
  const [feather, setFeather] = useState<FeatherState>(
    () => initialBoot?.feather ?? INITIAL_FEATHER_STATE,
  );

  const [importOpen, setImportOpen] = useState(false);
  const [importMounted, setImportMounted] = useState(false);
  const [droppedFiles, setDroppedFiles] = useState<File[]>([]);
  const [emptyDragging, setEmptyDragging] = useState(false);
  const [tunerOpen, setTunerOpen] = useState(false);
  const [tunerMounted, setTunerMounted] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<WallpaperItem | null>(null);
  const [deleteMounted, setDeleteMounted] = useState(false);
  const [deleteThumb, setDeleteThumb] = useState('');
  const [deleting, setDeleting] = useState(false);

  const [toast, setToast] = useState<{ text: string; tone: 'info' | 'error'; visible: boolean }>({
    text: '',
    tone: 'info',
    visible: false,
  });

  useEffect(() => {
    document.documentElement.lang = locale === 'zh' ? 'zh-CN' : 'en';
  }, [locale]);

  const showToast = useCallback((text: string, isError = false) => {
    setToast({ text, tone: isError ? 'error' : 'info', visible: true });
    window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => {
      setToast((prev) => ({ ...prev, visible: false }));
    }, 2000);
  }, []);

  const applyFeatherPayload = useCallback((raw: unknown) => {
    if (!raw || typeof raw !== 'object') return;
    const f = raw as FeatherState;
    if (f.activeConfig && Array.isArray(f.presets)) {
      setFeather(f);
    }
  }, []);

  const syncActiveFromPayload = useCallback((sc: Record<string, unknown> | undefined) => {
    if (!sc) return;
    if (typeof sc.activeLightId === 'string' || sc.activeLightId === null) {
      setActiveLightId(sc.activeLightId as string | null);
    }
    if (typeof sc.activeDarkId === 'string' || sc.activeDarkId === null) {
      setActiveDarkId(sc.activeDarkId as string | null);
    }
  }, []);

  const callTool = useCallback(async (name: string, args: Record<string, unknown>) => {
    const app = appRef.current;
    if (!app) throw new Error(tRef.current.errors.notConnected);
    const res = await app.callServerTool({ name, arguments: args });
    return {
      isError: res.isError,
      structuredContent: res.structuredContent as Record<string, unknown> | undefined,
    };
  }, []);

  const fetchMissingByIds = useCallback(
    async (idsToFetch: string[], orderedServerIds: string[], epoch: number) => {
      const orderMap = new Map(orderedServerIds.map((id, idx) => [id, idx]));
      let firstChunk = true;
      for (let i = 0; i < idsToFetch.length && epoch === loadEpochRef.current; i += PAGE_SIZE) {
        const chunk = idsToFetch
          .slice(i, i + PAGE_SIZE)
          .filter((id) => !deletedIdsRef.current.has(id));
        if (chunk.length === 0) continue;
        const res = await callTool('list_items', { ids: chunk });
        if (epoch !== loadEpochRef.current) return;
        const sc = res.structuredContent;
        if (res.isError || !Array.isArray(sc?.items)) {
          if (firstChunk && itemsRef.current.length === 0) setLoadError('loadFailed');
          else setPartialLoadError(true);
          return;
        }
        const pageItems = (sc.items as WallpaperItem[]).filter(
          (item) => !deletedIdsRef.current.has(item.id),
        );
        if (pageItems.length > 0) {
          setItems((prev) => {
            const byId = new Map(prev.map((item) => [item.id, item]));
            let changed = false;
            for (const item of pageItems) {
              const existing = byId.get(item.id);
              if (!existing || (!existing.thumb && item.thumb)) {
                byId.set(item.id, item);
                changed = true;
              }
            }
            if (!changed) return prev;
            return Array.from(byId.values()).sort((a, b) => {
              const ia = orderMap.get(a.id) ?? Number.MAX_SAFE_INTEGER;
              const ib = orderMap.get(b.id) ?? Number.MAX_SAFE_INTEGER;
              return ia - ib;
            });
          });
        }
        if (firstChunk) {
          setLoading(false);
          firstChunk = false;
        }
      }
    },
    [callTool],
  );

  const loadWallpapers = useCallback(
    async (hostMeta?: { hostTheme?: PreviewMode; hostBg?: string }) => {
      const epoch = ++loadEpochRef.current;
      setLoadError(null);
      setPartialLoadError(false);
      if (!hasInitialBoot) setLoading(true);
      try {
        const args: Record<string, unknown> = { metaOnly: true };
        if (hostMeta?.hostTheme) args.hostTheme = hostMeta.hostTheme;
        if (hostMeta?.hostBg) args.hostBg = hostMeta.hostBg;
        const res = await callTool('list_items', args);
        if (epoch !== loadEpochRef.current) return;
        const sc = res.structuredContent;
        if (res.isError || !sc || !Array.isArray(sc.setIds)) {
          if (hasInitialBoot || itemsRef.current.length > 0) {
            setConnected(true);
            setPartialLoadError(true);
          } else {
            setLoadError('loadFailed');
          }
          return;
        }
        applyFeatherPayload(sc.feather);
        if (selectSeqRef.current === 0) syncActiveFromPayload(sc);
        if (toggleSeqRef.current === 0 && typeof sc.autoRotate === 'boolean') {
          setAutoRotate(sc.autoRotate);
        }
        const serverIds = sc.setIds as string[];
        const validServerIds = new Set(serverIds);
        const loadedIds = new Set<string>();
        const curItems = itemsRef.current;
        const pruned = curItems.filter((item) => {
          if (deletedIdsRef.current.has(item.id) || !validServerIds.has(item.id)) return false;
          if (item.thumb) loadedIds.add(item.id);
          return true;
        });
        if (pruned.length !== curItems.length) {
          setItems(pruned);
        }
        setConnected(true);
        const missingIds = serverIds.filter(
          (id) => !loadedIds.has(id) && !deletedIdsRef.current.has(id),
        );
        if (missingIds.length > 0) {
          await fetchMissingByIds(missingIds, serverIds, epoch);
        }
      } catch {
        if (epoch === loadEpochRef.current) {
          if (hasInitialBoot || itemsRef.current.length > 0) {
            setConnected(true);
            setPartialLoadError(true);
          } else {
            setLoadError('loadFailed');
          }
        }
      } finally {
        if (epoch === loadEpochRef.current) {
          setLoading(false);
        }
      }
    },
    [applyFeatherPayload, callTool, fetchMissingByIds, syncActiveFromPayload],
  );

  const applyHostCtx = useCallback(
    (ctx: ReturnType<McpApp['getHostContext']>, persist = false) => {
      if (!ctx) return;
      if (typeof ctx.locale === 'string' && ctx.locale) {
        setLocale(resolveLocale(ctx.locale));
      }
      const theme = ctx.theme === 'dark' || ctx.theme === 'light' ? ctx.theme : undefined;
      if (theme) {
        applyDocumentTheme(theme);
        syncDocumentDarkClass(theme);
        if (!manualPreviewRef.current) {
          setPreviewMode(theme);
        }
      }
      const bg = ctx.styles?.variables?.['--color-background-primary']?.trim();
      if (ctx.styles?.variables) applyHostStyleVariables(ctx.styles.variables);
      if (bg) document.documentElement.style.backgroundColor = bg;
      if (ctx.styles?.css?.fonts) applyHostFonts(ctx.styles.css.fonts);
      if (!theme && !bg) return;
      const prev = lastSyncedHostUiRef.current;
      const nextTheme = theme ?? prev.theme;
      const nextBg = bg || prev.bg;
      const next = { theme: nextTheme, bg: nextBg };
      if (!persist) {
        lastSyncedHostUiRef.current = next;
        return;
      }
      if (nextTheme === prev.theme && nextBg === prev.bg) return;
      lastSyncedHostUiRef.current = next;
      void callTool('sync_theme', {
        ...(theme ? { theme } : {}),
        ...(bg ? { bg } : {}),
      })
        .then((res) => {
          if (res.isError && lastSyncedHostUiRef.current === next) {
            lastSyncedHostUiRef.current = prev;
          }
        })
        .catch(() => {
          if (lastSyncedHostUiRef.current === next) {
            lastSyncedHostUiRef.current = prev;
          }
        });
    },
    [callTool],
  );

  const boot = useCallback(async () => {
    if (bootPromiseRef.current) return bootPromiseRef.current;
    const run = (async () => {
      if (!hasInitialBoot) setLoading(true);
      setLoadError(null);
      try {
        let hostMeta: { hostTheme?: PreviewMode; hostBg?: string } | undefined;
        if (!appRef.current) {
          const app = new McpApp({ name: 'Wallpapers', version: '1.0.0' }, {});
          app.ontoolresult = (result) => {
            const sc = result.structuredContent as Record<string, unknown> | undefined;
            if (!sc) return;
            if (selectSeqRef.current === 0) {
              syncActiveFromPayload(sc);
            }
            if (toggleSeqRef.current === 0 && typeof sc.autoRotate === 'boolean') {
              setAutoRotate(sc.autoRotate);
            }
          };
          app.onhostcontextchanged = (ctx) => applyHostCtx(ctx, true);
          await app.connect();
          appRef.current = app;
          const ctx = app.getHostContext();
          if (ctx) {
            applyHostCtx(ctx, false);
            hostMeta = {
              hostTheme: ctx.theme === 'dark' || ctx.theme === 'light' ? ctx.theme : undefined,
              hostBg: ctx.styles?.variables?.['--color-background-primary'],
            };
          } else {
            syncDocumentDarkClass(initialSystemMode);
          }
          setHostReady(true);
        }
        await loadWallpapers(hostMeta);
      } catch {
        syncDocumentDarkClass(initialSystemMode);
        setHostReady(true);
        setLoadError('connectFailed');
        setLoading(false);
      }
    })().finally(() => {
      bootPromiseRef.current = null;
    });
    bootPromiseRef.current = run;
    return run;
  }, [applyHostCtx, loadWallpapers, syncActiveFromPayload]);

  useEffect(() => {
    const fallbackTimer = window.setTimeout(() => {
      if (!appRef.current?.getHostContext()?.theme) {
        syncDocumentDarkClass(initialSystemMode);
      }
      setHostReady(true);
    }, 350);

    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = (ev: MediaQueryListEvent) => {
      if (appRef.current?.getHostContext()?.theme) return;
      const next: PreviewMode = ev.matches ? 'dark' : 'light';
      syncDocumentDarkClass(next);
      if (!manualPreviewRef.current) setPreviewMode(next);
    };
    mq.addEventListener('change', onChange);
    void boot();
    return () => {
      window.clearTimeout(fallbackTimer);
      mq.removeEventListener('change', onChange);
      window.clearTimeout(toastTimerRef.current);
    };
  }, [boot]);

  async function handleSelectWallpaper(targetId: string, mode: SelectMode) {
    if (
      (mode === 'light' && targetId === activeLightId) ||
      (mode === 'dark' && targetId === activeDarkId) ||
      (mode === 'both' && targetId === activeLightId && targetId === activeDarkId)
    ) {
      return;
    }
    const prevLight = activeLightId;
    const prevDark = activeDarkId;
    const seq = ++selectSeqRef.current;
    if (mode === 'light' || mode === 'both') setActiveLightId(targetId);
    if (mode === 'dark' || mode === 'both') setActiveDarkId(targetId);

    try {
      const res = await callTool('select_item', { id: targetId, mode });
      if (seq !== selectSeqRef.current) return;
      const sc = res.structuredContent;
      if (res.isError || !sc) {
        setActiveLightId(prevLight);
        setActiveDarkId(prevDark);
        showToast(t.toast.selectFailed, true);
        return;
      }
      syncActiveFromPayload(sc);
      showToast(
        mode === 'both' ? t.toast.setBoth : mode === 'light' ? t.toast.setLight : t.toast.setDark,
      );
    } catch {
      if (seq !== selectSeqRef.current) return;
      setActiveLightId(prevLight);
      setActiveDarkId(prevDark);
      showToast(t.toast.selectFailed, true);
    }
  }

  async function handleToggleAutoRotate(enabled: boolean) {
    const previous = autoRotate;
    const seq = ++toggleSeqRef.current;
    setAutoRotate(enabled);
    try {
      const res = await callTool('set_auto_rotate', { enabled });
      if (seq !== toggleSeqRef.current) return;
      const nextAuto = res.structuredContent?.autoRotate;
      if (res.isError || typeof nextAuto !== 'boolean') {
        setAutoRotate(previous);
        showToast(t.toast.saveSettingFailed, true);
        return;
      }
      setAutoRotate(nextAuto);
      showToast(nextAuto ? t.toast.autoRotateOn : t.toast.autoRotateOff);
    } catch {
      if (seq !== toggleSeqRef.current) return;
      setAutoRotate(previous);
      showToast(t.toast.saveSettingFailed, true);
    }
  }

  async function handleConfirmDelete() {
    if (!deleteTarget || deleting) return;
    setDeleting(true);
    try {
      const res = await callTool('delete_item', { id: deleteTarget.id });
      if (res.isError) throw new Error(t.toast.deleteFailed);
      const sc = res.structuredContent;
      selectSeqRef.current++;
      deletedIdsRef.current.add(deleteTarget.id);
      setItems((prev) => prev.filter((item) => item.id !== deleteTarget.id));
      syncActiveFromPayload(sc);
      applyFeatherPayload(sc?.feather);
      setDeleteTarget(null);
      showToast(t.toast.deleted);
    } catch {
      showToast(t.toast.deleteFailed, true);
    } finally {
      setDeleting(false);
    }
  }

  const openImportDialog = (files: File[] = []) => {
    setDroppedFiles(files);
    setImportMounted(true);
    setImportOpen(true);
  };

  const openTunerDialog = () => {
    setTunerMounted(true);
    setTunerOpen(true);
  };

  const openDeleteDialog = (item: WallpaperItem) => {
    setDeleteThumb(item.thumb);
    setDeleteMounted(true);
    setDeleteTarget(item);
  };

  const controlsLocked = !connected || loading || deleting;

  return (
    <I18nContext value={t}>
      <TooltipProvider delayDuration={300}>
        <div
          className={cn(
            'gallery-shell flex min-h-dvh flex-col bg-transparent text-foreground transition-opacity duration-150',
            hostReady ? 'opacity-100' : 'opacity-0',
          )}
        >
          <header className="sticky top-0 z-10 flex flex-wrap items-center justify-between gap-x-4 gap-y-2.5 border-b bg-[color-mix(in_srgb,var(--background)_82%,transparent)] px-4 py-3 backdrop-blur-md md:px-6">
            <Tabs
              value={previewMode}
              onValueChange={(v) => {
                manualPreviewRef.current = true;
                setPreviewMode(v === 'dark' ? 'dark' : 'light');
              }}
            >
              <TabsList aria-label={t.header.modeAria}>
                <TabsTrigger value="light">
                  <Sun className="size-3.5" aria-hidden="true" />
                  <span>{t.common.light}</span>
                </TabsTrigger>
                <TabsTrigger value="dark">
                  <Moon className="size-3.5" aria-hidden="true" />
                  <span>{t.common.dark}</span>
                </TabsTrigger>
              </TabsList>
            </Tabs>

            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-2">
              <div className="inline-flex items-center gap-2 py-0.5 whitespace-nowrap">
                <Switch
                  id={autoRotateId}
                  checked={autoRotate}
                  disabled={!connected}
                  onCheckedChange={(checked) => void handleToggleAutoRotate(checked)}
                />
                <Label
                  htmlFor={autoRotateId}
                  className="cursor-pointer font-normal text-muted-foreground hover:text-foreground"
                >
                  {t.header.autoRotate}
                </Label>
              </div>

              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={controlsLocked || items.length === 0}
                onClick={openTunerDialog}
              >
                <SlidersHorizontal className="size-4" aria-hidden="true" />
                <span>{t.header.featherTuner}</span>
              </Button>

              <Button
                type="button"
                size="sm"
                variant="default"
                disabled={controlsLocked}
                onClick={() => openImportDialog()}
              >
                <Plus className="size-4" aria-hidden="true" />
                <span>{t.header.import}</span>
              </Button>
            </div>
          </header>

          <main className="flex-1 p-4 md:px-6 md:py-5">
            {partialLoadError && !loadError && (
              <div
                role="alert"
                className="mb-4 flex items-center justify-between gap-3 rounded-xl border border-destructive/30 bg-destructive/10 px-4 py-2.5 text-sm text-foreground"
              >
                <span>{t.errors.partialLoadFailed}</span>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={loading}
                  onClick={() => void boot()}
                >
                  <RefreshCw className="size-3.5" aria-hidden="true" />
                  <span>{t.common.retry}</span>
                </Button>
              </div>
            )}
            {loading && items.length === 0 ? (
              <div className="gallery-grid">
                {Array.from({ length: 6 }).map((_, idx) => (
                  <Skeleton key={idx} className="aspect-video w-full rounded-xl" />
                ))}
              </div>
            ) : loadError ? (
              <div className="flex flex-col items-center justify-center gap-3 py-16 text-center text-muted-foreground">
                <p className="m-0 text-sm">{t.errors[loadError]}</p>
                <Button type="button" variant="outline" onClick={() => void boot()}>
                  <RefreshCw className="size-4" aria-hidden="true" />
                  <span>{t.common.retry}</span>
                </Button>
              </div>
            ) : items.length === 0 ? (
              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  if (connected) setEmptyDragging(true);
                }}
                onDragLeave={() => setEmptyDragging(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setEmptyDragging(false);
                  if (!connected) return;
                  const files = Array.from(e.dataTransfer?.files ?? []).filter(isImageFile);
                  if (files.length === 0) {
                    showToast(t.import.pickImagesError, true);
                    return;
                  }
                  openImportDialog(files);
                }}
                className={cn(
                  'mx-auto mt-8 flex max-w-md flex-col items-center justify-center gap-3.5 rounded-2xl border border-dashed px-6 py-12 text-center transition-colors',
                  emptyDragging ? 'border-primary bg-accent' : 'border-border bg-card/60',
                )}
              >
                <div className="flex size-12 items-center justify-center rounded-xl bg-secondary text-primary">
                  <ImagePlus className="size-6" aria-hidden="true" />
                </div>
                <div className="flex flex-col gap-1.5">
                  <h1 className="m-0 text-base font-semibold text-foreground">{t.empty.title}</h1>
                  <p className="m-0 text-sm text-muted-foreground">{t.empty.description}</p>
                </div>
                <Button
                  type="button"
                  variant="default"
                  disabled={!connected}
                  onClick={() => openImportDialog()}
                >
                  <Plus className="size-4" aria-hidden="true" />
                  <span>{t.empty.action}</span>
                </Button>
              </div>
            ) : (
              <section aria-label={t.gallery.listAria} className="gallery-grid">
                {items.map((item, idx) => (
                  <GalleryCard
                    key={item.id}
                    src={item.thumb}
                    isLightActive={item.id === activeLightId}
                    isDarkActive={item.id === activeDarkId}
                    targetMode={previewMode}
                    deferred={idx >= PAGE_SIZE}
                    disabled={controlsLocked}
                    onSelect={() => void handleSelectWallpaper(item.id, previewMode)}
                    onSelectBoth={() => void handleSelectWallpaper(item.id, 'both')}
                    onRequestDelete={() => openDeleteDialog(item)}
                  />
                ))}
              </section>
            )}
          </main>

          {importMounted && (
            <ImportDialog
              open={importOpen}
              initialFiles={droppedFiles}
              targetMode={previewMode}
              featherConfig={feather.activeConfig}
              callTool={callTool}
              onOpenChange={(next) => {
                setImportOpen(next);
                if (!next) setDroppedFiles([]);
              }}
              onBatchImported={({
                items: addedItems,
                activeLightId: nextLight,
                activeDarkId: nextDark,
                feather: nextFeather,
                appliedMode,
              }) => {
                applyFeatherPayload(nextFeather);
                setItems((prev) => {
                  const existing = new Set(prev.map((item) => item.id));
                  const unique = addedItems.filter((item) => !existing.has(item.id));
                  return unique.length > 0 ? [...prev, ...unique] : prev;
                });
                const appliedFirst =
                  nextLight !== undefined && addedItems.some((it) => it.id === nextLight);
                if (nextLight !== undefined) setActiveLightId(nextLight);
                if (nextDark !== undefined) setActiveDarkId(nextDark);
                if (appliedMode !== 'none' || appliedFirst) selectSeqRef.current++;

                const multi = addedItems.length > 1;
                const msg = t.toast;
                if (appliedMode === 'both' || (appliedMode === 'none' && appliedFirst)) {
                  showToast(multi ? msg.importedBothBatch : msg.importedBothSingle);
                } else if (appliedMode === 'light') {
                  showToast(multi ? msg.importedLightBatch : msg.importedLightSingle);
                } else if (appliedMode === 'dark') {
                  showToast(multi ? msg.importedDarkBatch : msg.importedDarkSingle);
                } else {
                  showToast(multi ? msg.importedOnlyBatch : msg.importedOnlySingle);
                }
              }}
            />
          )}

          {tunerMounted && (
            <FeatherTunerDialog
              open={tunerOpen}
              initialMode={previewMode}
              activeLightId={activeLightId}
              activeDarkId={activeDarkId}
              items={items}
              feather={feather}
              callTool={callTool}
              onOpenChange={setTunerOpen}
              onFeatherUpdated={applyFeatherPayload}
              onToast={(msg) => showToast(msg)}
            />
          )}

          {deleteMounted && (
            <DeleteConfirmDialog
              open={deleteTarget !== null}
              thumbSrc={deleteTarget?.thumb ?? deleteThumb}
              deleting={deleting}
              onOpenChange={(next) => {
                if (!next) setDeleteTarget(null);
              }}
              onConfirm={() => void handleConfirmDelete()}
            />
          )}

          <div
            role="status"
            aria-live="polite"
            className={cn(
              'pointer-events-none fixed bottom-4 left-1/2 z-[70] -translate-x-1/2 rounded-full px-4 py-2 text-sm font-medium shadow-lg transition-all duration-150',
              toast.tone === 'error'
                ? 'bg-destructive text-destructive-foreground'
                : 'bg-foreground text-background',
              toast.visible ? 'translate-y-0 opacity-100' : 'translate-y-2 opacity-0',
            )}
          >
            {toast.text}
          </div>
        </div>
      </TooltipProvider>
    </I18nContext>
  );
}
