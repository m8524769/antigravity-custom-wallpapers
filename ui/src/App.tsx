import {
  App as McpApp,
  applyDocumentTheme,
  applyHostFonts,
  applyHostStyleVariables,
} from '@modelcontextprotocol/ext-apps/app-with-deps';
import { cn } from 'cn';
import { ImagePlus, Moon, Plus, RefreshCw, SlidersHorizontal, Sun } from 'lucide-react';
import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { DeleteConfirmDialog } from '@/components/DeleteConfirmDialog';
import { FeatherTunerDialog } from '@/components/FeatherTunerDialog';
import { GalleryCard } from '@/components/GalleryCard';
import { ImportDialog } from '@/components/ImportDialog';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Skeleton } from '@/components/ui/skeleton';
import { Switch } from '@/components/ui/switch';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { isImageFile } from '@/lib/feather';
import { I18nContext, MESSAGES, type Locale, resolveLocale } from '@/lib/i18n';
import {
  INITIAL_FEATHER_STATE,
  type FeatherState,
  type PreviewMode,
  type SelectMode,
  type WallpaperItem,
} from '@/lib/types';

const preInjectedTheme =
  typeof document !== 'undefined' ? document.documentElement.dataset.theme : undefined;
const initialSystemMode: PreviewMode =
  preInjectedTheme === 'dark' || preInjectedTheme === 'light'
    ? preInjectedTheme
    : typeof window !== 'undefined' && window.matchMedia('(prefers-color-scheme: dark)').matches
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
  const toastTimerRef = useRef<number | undefined>(undefined);

  const [locale, setLocale] = useState<Locale>(() => resolveLocale());
  const t = MESSAGES[locale];
  const tRef = useRef(t);
  tRef.current = t;

  const [hostReady, setHostReady] = useState(
    preInjectedTheme === 'dark' || preInjectedTheme === 'light',
  );
  const [connected, setConnected] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<'loadFailed' | 'connectFailed' | null>(null);
  const [items, setItems] = useState<WallpaperItem[]>([]);
  const [activeLightId, setActiveLightId] = useState<string | null>(null);
  const [activeDarkId, setActiveDarkId] = useState<string | null>(null);
  const [autoRotate, setAutoRotate] = useState(false);
  const [previewMode, setPreviewMode] = useState<PreviewMode>(initialSystemMode);
  const [feather, setFeather] = useState<FeatherState>(INITIAL_FEATHER_STATE);

  const [importOpen, setImportOpen] = useState(false);
  const [droppedFiles, setDroppedFiles] = useState<File[]>([]);
  const [emptyDragging, setEmptyDragging] = useState(false);
  const [tunerOpen, setTunerOpen] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<WallpaperItem | null>(null);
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

  const loadWallpapers = useCallback(
    async (hostMeta?: { hostTheme?: PreviewMode; hostBg?: string }) => {
      setLoading(true);
      setLoadError(null);
      try {
        const args: Record<string, unknown> = {};
        if (hostMeta?.hostTheme) args.hostTheme = hostMeta.hostTheme;
        if (hostMeta?.hostBg) args.hostBg = hostMeta.hostBg;
        const res = await callTool('list_items', args);
        const sc = res.structuredContent;
        if (res.isError || !Array.isArray(sc?.items)) {
          setLoadError('loadFailed');
          return;
        }
        setItems(sc.items as WallpaperItem[]);
        applyFeatherPayload(sc.feather);
        if (selectSeqRef.current === 0) {
          syncActiveFromPayload(sc);
        }
        if (toggleSeqRef.current === 0 && typeof sc.autoRotate === 'boolean') {
          setAutoRotate(sc.autoRotate);
        }
      } catch {
        setLoadError('loadFailed');
      } finally {
        setLoading(false);
      }
    },
    [applyFeatherPayload, callTool, syncActiveFromPayload],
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
      const bg = ctx.styles?.variables?.['--color-background-primary'];
      if (ctx.styles?.variables) applyHostStyleVariables(ctx.styles.variables);
      if (bg) document.documentElement.style.backgroundColor = bg;
      if (ctx.styles?.css?.fonts) applyHostFonts(ctx.styles.css.fonts);
      if (persist && (theme || bg)) {
        void callTool('sync_theme', {
          ...(theme ? { theme } : {}),
          ...(bg ? { bg } : {}),
        }).catch(() => {});
      }
    },
    [callTool],
  );

  const boot = useCallback(async () => {
    if (bootPromiseRef.current) return bootPromiseRef.current;
    const run = (async () => {
      setLoading(true);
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
          setConnected(true);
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
        showToast(tRef.current.toast.selectFailed, true);
        return;
      }
      syncActiveFromPayload(sc);
      showToast(
        mode === 'both'
          ? tRef.current.toast.setBoth
          : mode === 'light'
            ? tRef.current.toast.setLight
            : tRef.current.toast.setDark,
      );
    } catch {
      if (seq !== selectSeqRef.current) return;
      setActiveLightId(prevLight);
      setActiveDarkId(prevDark);
      showToast(tRef.current.toast.selectFailed, true);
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
        showToast(tRef.current.toast.saveSettingFailed, true);
        return;
      }
      setAutoRotate(nextAuto);
      showToast(nextAuto ? tRef.current.toast.autoRotateOn : tRef.current.toast.autoRotateOff);
    } catch {
      if (seq !== toggleSeqRef.current) return;
      setAutoRotate(previous);
      showToast(tRef.current.toast.saveSettingFailed, true);
    }
  }

  async function handleConfirmDelete() {
    if (!deleteTarget || deleting) return;
    setDeleting(true);
    try {
      const res = await callTool('delete_item', { id: deleteTarget.id });
      if (res.isError) throw new Error(tRef.current.toast.deleteFailed);
      const sc = res.structuredContent;
      selectSeqRef.current++;
      setItems((prev) => prev.filter((item) => item.id !== deleteTarget.id));
      syncActiveFromPayload(sc);
      applyFeatherPayload(sc?.feather);
      setDeleteTarget(null);
      showToast(tRef.current.toast.deleted);
    } catch {
      showToast(tRef.current.toast.deleteFailed, true);
    } finally {
      setDeleting(false);
    }
  }

  const controlsLocked = loading || deleting;

  return (
    <I18nContext value={t}>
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
              disabled={!connected || controlsLocked || items.length === 0}
              onClick={() => setTunerOpen(true)}
            >
              <SlidersHorizontal className="size-4" aria-hidden="true" />
              <span>{t.header.featherTuner}</span>
            </Button>

            <Button
              type="button"
              size="sm"
              variant="default"
              disabled={!connected || controlsLocked}
              onClick={() => {
                setDroppedFiles([]);
                setImportOpen(true);
              }}
            >
              <Plus className="size-4" aria-hidden="true" />
              <span>{t.header.import}</span>
            </Button>
          </div>
        </header>

        <main className="flex-1 p-4 md:px-6 md:py-5">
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
                setEmptyDragging(true);
              }}
              onDragLeave={() => setEmptyDragging(false)}
              onDrop={(e) => {
                e.preventDefault();
                setEmptyDragging(false);
                const files = Array.from(e.dataTransfer?.files ?? []).filter(isImageFile);
                if (files.length === 0) {
                  showToast(t.import.pickImagesError, true);
                  return;
                }
                setDroppedFiles(files);
                setImportOpen(true);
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
                onClick={() => {
                  setDroppedFiles([]);
                  setImportOpen(true);
                }}
              >
                <Plus className="size-4" aria-hidden="true" />
                <span>{t.empty.action}</span>
              </Button>
            </div>
          ) : (
            <section aria-label={t.gallery.listAria} className="gallery-grid">
              {items.map((item) => (
                <GalleryCard
                  key={item.id}
                  src={item.thumb}
                  isLightActive={item.id === activeLightId}
                  isDarkActive={item.id === activeDarkId}
                  targetMode={previewMode}
                  disabled={controlsLocked}
                  onSelect={() => void handleSelectWallpaper(item.id, previewMode)}
                  onSelectBoth={() => void handleSelectWallpaper(item.id, 'both')}
                  onRequestDelete={() => setDeleteTarget(item)}
                />
              ))}
            </section>
          )}
        </main>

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
            setItems((prev) => [...prev, ...addedItems]);
            const appliedFirst =
              nextLight !== undefined && addedItems.some((it) => it.id === nextLight);
            if (nextLight !== undefined) setActiveLightId(nextLight);
            if (nextDark !== undefined) setActiveDarkId(nextDark);
            if (appliedMode !== 'none' || appliedFirst) selectSeqRef.current++;

            const multi = addedItems.length > 1;
            const msg = tRef.current.toast;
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

        <DeleteConfirmDialog
          open={deleteTarget !== null}
          thumbSrc={deleteTarget?.thumb ?? ''}
          deleting={deleting}
          onOpenChange={(next) => {
            if (!next) setDeleteTarget(null);
          }}
          onConfirm={() => void handleConfirmDelete()}
        />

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
    </I18nContext>
  );
}
