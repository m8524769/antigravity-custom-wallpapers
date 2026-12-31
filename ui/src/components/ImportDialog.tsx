import { cn } from 'cn';
import { Check, Loader2, Plus, RotateCcw, Upload, X } from 'lucide-react';
import {
  type KeyboardEvent,
  type PointerEvent,
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
} from 'react';
import { Button } from '#components/ui/button';
import { Checkbox } from '#components/ui/checkbox';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '#components/ui/dialog';
import { Label } from '#components/ui/label';
import { Tabs, TabsList, TabsTrigger } from '#components/ui/tabs';
import { Tooltip, TooltipContent, TooltipTrigger } from '#components/ui/tooltip';
import {
  FeatherError,
  MAX_FULL_BYTES,
  MAX_THUMB_BYTES,
  TARGET_H,
  TARGET_W,
  THUMB_H,
  THUMB_W,
  decodeImageFile,
  encodeFeatheredChat,
  encodeWebpBase64,
  generateUploadId,
  isImageFile,
  releaseCanvas,
  renderCroppedCanvas,
} from '#lib/feather';
import { useT } from '#lib/i18n';
import type { ApplyMode, AssetName, FeatherPair, PreviewMode, WallpaperItem } from '#lib/types';

const TARGET_ASPECT = TARGET_W / TARGET_H;

type CropAxis = 'none' | 'x' | 'y';

interface QueuedFile {
  key: string;
  file: File;
  previewUrl: string;
  status: 'pending' | 'processing' | 'done' | 'error';
  error?: string;
  focalX: number;
  focalY: number;
  aspect?: number;
}

function getCropAxis(aspect?: number): CropAxis {
  if (!aspect) return 'none';
  if (aspect > TARGET_ASPECT * 1.01) return 'x';
  if (aspect < TARGET_ASPECT / 1.01) return 'y';
  return 'none';
}

const clamp01 = (n: number) => Math.min(1, Math.max(0, n));

interface CropPreviewFrameProps {
  entry: QueuedFile;
  compact?: boolean;
  disabled: boolean;
  className?: string;
  onAspect: (key: string, aspect: number) => void;
  onFocalChange: (key: string, focalX: number, focalY: number) => void;
  onRemove: (key: string) => void;
}

function CropPreviewFrame({
  entry,
  compact = false,
  disabled,
  className,
  onAspect,
  onFocalChange,
  onRemove,
}: CropPreviewFrameProps) {
  const t = useT();
  const dragRef = useRef<{
    pointerId: number;
    startClient: number;
    startFocal: number;
    maxPan: number;
    axis: 'x' | 'y';
  } | null>(null);
  const [panning, setPanning] = useState(false);

  const axis = getCropAxis(entry.aspect);
  const canPan = axis !== 'none' && !disabled && entry.status !== 'done';
  const isShifted = Math.abs(entry.focalX - 0.5) > 0.005 || Math.abs(entry.focalY - 0.5) > 0.005;

  const setAxisFocal = (next: number) => {
    const clamped = clamp01(next);
    if (axis === 'y') onFocalChange(entry.key, entry.focalX, clamped);
    else if (axis === 'x') onFocalChange(entry.key, clamped, entry.focalY);
  };

  const handlePointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (!canPan || e.button !== 0 || !entry.aspect) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const maxPan =
      axis === 'y'
        ? rect.width / entry.aspect - rect.height
        : rect.height * entry.aspect - rect.width;
    if (maxPan <= 1) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    dragRef.current = {
      pointerId: e.pointerId,
      startClient: axis === 'y' ? e.clientY : e.clientX,
      startFocal: axis === 'y' ? entry.focalY : entry.focalX,
      maxPan,
      axis,
    };
    setPanning(true);
  };

  const handlePointerMove = (e: PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    if (!canPan) {
      dragRef.current = null;
      setPanning(false);
      return;
    }
    const client = drag.axis === 'y' ? e.clientY : e.clientX;
    setAxisFocal(drag.startFocal - (client - drag.startClient) / drag.maxPan);
  };

  const endPan = (e: PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    dragRef.current = null;
    setPanning(false);
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (!canPan) return;
    const step = 0.05;
    const cur = axis === 'y' ? entry.focalY : entry.focalX;
    const decKey = axis === 'y' ? 'ArrowUp' : 'ArrowLeft';
    const incKey = axis === 'y' ? 'ArrowDown' : 'ArrowRight';
    if (e.key === decKey) {
      e.preventDefault();
      setAxisFocal(cur - step);
    } else if (e.key === incKey) {
      e.preventDefault();
      setAxisFocal(cur + step);
    } else if (e.key === 'Home') {
      e.preventDefault();
      setAxisFocal(0);
    } else if (e.key === 'End') {
      e.preventDefault();
      setAxisFocal(1);
    }
  };

  return (
    <div
      className={cn(
        'relative aspect-video overflow-hidden border bg-secondary',
        compact ? 'rounded-lg' : 'rounded-xl',
        className,
      )}
    >
      <div
        tabIndex={canPan ? 0 : undefined}
        role={canPan ? 'slider' : undefined}
        aria-label={canPan ? (axis === 'y' ? t.import.cropAriaY : t.import.cropAriaX) : undefined}
        aria-orientation={canPan ? (axis === 'y' ? 'vertical' : 'horizontal') : undefined}
        aria-valuemin={canPan ? 0 : undefined}
        aria-valuemax={canPan ? 100 : undefined}
        aria-valuenow={
          canPan ? Math.round((axis === 'y' ? entry.focalY : entry.focalX) * 100) : undefined
        }
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={endPan}
        onPointerCancel={endPan}
        onLostPointerCapture={endPan}
        onDoubleClick={() => {
          if (canPan) onFocalChange(entry.key, 0.5, 0.5);
        }}
        onKeyDown={handleKeyDown}
        className={cn(
          'h-full w-full outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring',
          canPan && 'touch-none select-none',
          canPan && (panning ? 'cursor-grabbing' : 'cursor-grab'),
        )}
      >
        <img
          src={entry.previewUrl}
          alt=""
          draggable={false}
          style={{ objectPosition: `${entry.focalX * 100}% ${entry.focalY * 100}%` }}
          onLoad={(e) => {
            const { naturalWidth, naturalHeight } = e.currentTarget;
            if (naturalWidth > 0 && naturalHeight > 0) {
              onAspect(entry.key, naturalWidth / naturalHeight);
            }
          }}
          className={cn(
            'block h-full w-full object-cover transition-opacity',
            entry.status === 'processing' && 'opacity-70',
          )}
        />
      </div>

      {entry.status === 'processing' && (
        <div className="absolute inset-0 flex items-center justify-center bg-black/45 text-white">
          <Loader2 className="size-5 animate-spin" aria-hidden="true" />
        </div>
      )}

      {entry.status === 'done' && (
        <div
          className={cn(
            'absolute inline-flex items-center justify-center rounded-full bg-primary text-primary-foreground shadow',
            compact ? 'top-1.5 right-1.5 size-6' : 'top-2 right-2 size-7',
          )}
        >
          <Check className="size-3.5 stroke-[2.5]" aria-hidden="true" />
        </div>
      )}

      {canPan && isShifted && (
        <Tooltip>
          <TooltipTrigger asChild>
            <button
              type="button"
              aria-label={t.import.cropResetAria}
              onClick={() => onFocalChange(entry.key, 0.5, 0.5)}
              className={cn(
                'absolute inline-flex cursor-pointer items-center justify-center rounded-full bg-black/65 text-white transition-colors hover:bg-primary',
                compact ? 'top-1.5 left-1.5 size-6' : 'top-2 left-2 size-7',
              )}
            >
              <RotateCcw className={compact ? 'size-3.5' : 'size-4'} aria-hidden="true" />
            </button>
          </TooltipTrigger>
          <TooltipContent sideOffset={6}>{t.import.cropResetAria}</TooltipContent>
        </Tooltip>
      )}

      {!disabled && entry.status !== 'done' && (
        <Tooltip>
          <TooltipTrigger asChild>
            <button
              type="button"
              aria-label={t.import.removeAria(entry.file.name)}
              onClick={() => onRemove(entry.key)}
              className={cn(
                'absolute inline-flex cursor-pointer items-center justify-center rounded-full bg-black/65 text-white transition-colors hover:bg-destructive',
                compact ? 'top-1.5 right-1.5 size-6' : 'top-2 right-2 size-7',
              )}
            >
              <X className={compact ? 'size-3.5' : 'size-4'} aria-hidden="true" />
            </button>
          </TooltipTrigger>
          <TooltipContent sideOffset={6}>{t.import.removeTooltip}</TooltipContent>
        </Tooltip>
      )}

      <span
        className={cn(
          'pointer-events-none absolute truncate bg-black/65 text-white select-none',
          compact
            ? 'right-1.5 bottom-1.5 left-1.5 rounded px-1.5 py-0.5 text-[11px]'
            : 'right-2 bottom-2 left-2 rounded-md px-2.5 py-1 text-center text-xs',
        )}
      >
        {entry.file.name}
      </span>
    </div>
  );
}

interface ImportDialogProps {
  open: boolean;
  initialFiles: File[];
  targetMode: PreviewMode;
  featherConfig: FeatherPair;
  callTool: (
    name: string,
    args: Record<string, unknown>,
  ) => Promise<{ isError?: boolean; structuredContent?: Record<string, unknown> }>;
  onOpenChange: (open: boolean) => void;
  onBatchImported: (result: {
    items: WallpaperItem[];
    activeLightId?: string | null;
    activeDarkId?: string | null;
    feather?: unknown;
    appliedMode: ApplyMode;
  }) => void;
}

function fileFingerprint(file: File): string {
  return `${file.name}::${file.size}::${file.lastModified}`;
}

export function ImportDialog({
  open,
  initialFiles,
  targetMode,
  featherConfig,
  callTool,
  onOpenChange,
  onBatchImported,
}: ImportDialogProps) {
  const t = useT();
  const tRef = useRef(t);
  tRef.current = t;

  const inputId = useId();
  const applyId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const urlsRef = useRef<Set<string>>(new Set());

  const [queue, setQueue] = useState<QueuedFile[]>([]);
  const [dragging, setDragging] = useState(false);
  const [applyNow, setApplyNow] = useState(false);
  const [applyTarget, setApplyTarget] = useState<'current' | 'both'>('current');
  const [uploading, setUploading] = useState(false);
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState('');

  const revokeAllUrls = useCallback(() => {
    for (const url of urlsRef.current) {
      URL.revokeObjectURL(url);
    }
    urlsRef.current.clear();
  }, []);

  const appendFiles = useCallback(
    (files: File[], replace = false) => {
      const valid: File[] = [];
      let skippedInvalid = false;
      for (const f of files) {
        if (isImageFile(f)) valid.push(f);
        else skippedInvalid = true;
      }
      if (skippedInvalid) {
        setError(tRef.current.import.skippedNonImages);
      } else {
        setError('');
      }
      if (valid.length === 0) {
        if (replace) {
          revokeAllUrls();
          setQueue((prev) => (prev.length === 0 ? prev : []));
        }
        return;
      }
      setQueue((prev) => {
        const base = replace ? [] : prev;
        if (replace) {
          for (const item of prev) {
            URL.revokeObjectURL(item.previewUrl);
            urlsRef.current.delete(item.previewUrl);
          }
        }
        const seen = new Set(base.map((q) => fileFingerprint(q.file)));
        const next = [...base];
        for (const file of valid) {
          const fp = fileFingerprint(file);
          if (seen.has(fp)) continue;
          seen.add(fp);
          const previewUrl = URL.createObjectURL(file);
          urlsRef.current.add(previewUrl);
          next.push({
            key: `${fp}::${next.length}`,
            file,
            previewUrl,
            status: 'pending',
            focalX: 0.5,
            focalY: 0.5,
          });
        }
        return next;
      });
    },
    [revokeAllUrls],
  );

  const removeQueued = useCallback((key: string) => {
    setQueue((prev) => {
      const target = prev.find((q) => q.key === key);
      if (target) {
        URL.revokeObjectURL(target.previewUrl);
        urlsRef.current.delete(target.previewUrl);
      }
      return prev.filter((q) => q.key !== key);
    });
    setError('');
  }, []);

  const recordAspect = useCallback((key: string, aspect: number) => {
    setQueue((prev) => {
      const idx = prev.findIndex((q) => q.key === key);
      if (idx < 0 || prev[idx].aspect === aspect) return prev;
      const next = [...prev];
      next[idx] = { ...prev[idx], aspect };
      return next;
    });
  }, []);

  const updateFocal = useCallback((key: string, focalX: number, focalY: number) => {
    setQueue((prev) => {
      const idx = prev.findIndex((q) => q.key === key);
      if (idx < 0 || (prev[idx].focalX === focalX && prev[idx].focalY === focalY)) return prev;
      const next = [...prev];
      next[idx] = { ...prev[idx], focalX, focalY };
      return next;
    });
  }, []);

  useEffect(() => {
    if (open) {
      setApplyNow(false);
      setApplyTarget('current');
      setProgress(0);
      setError('');
      appendFiles(initialFiles, true);
    } else {
      revokeAllUrls();
      setQueue((prev) => (prev.length === 0 ? prev : []));
      setProgress(0);
      setError('');
    }
  }, [open, initialFiles, appendFiles, revokeAllUrls]);

  useEffect(() => {
    return () => revokeAllUrls();
  }, [revokeAllUrls]);

  async function stageAsset(uploadId: string, name: AssetName, data: string): Promise<void> {
    const res = await callTool('stage_asset', { uploadId, name, data });
    if (res.isError) throw new Error(tRef.current.import.stageFailed);
  }

  async function processAndCommitFile(
    file: File,
    applyMode: ApplyMode,
    focalX: number,
    focalY: number,
  ): Promise<{
    item: WallpaperItem;
    activeLightId?: string | null;
    activeDarkId?: string | null;
    feather?: unknown;
  }> {
    const uploadId = generateUploadId();
    const decoded = await decodeImageFile(file);
    let homeCanvas: HTMLCanvasElement | null = null;
    let thumbCanvas: HTMLCanvasElement | null = null;
    try {
      try {
        homeCanvas = renderCroppedCanvas(decoded, TARGET_W, TARGET_H, '#070708', focalX, focalY);
        thumbCanvas = renderCroppedCanvas(
          { source: homeCanvas, width: TARGET_W, height: TARGET_H, close: () => {} },
          THUMB_W,
          THUMB_H,
          '#070708',
        );
      } finally {
        decoded.close();
      }

      const homeData = await encodeWebpBase64(homeCanvas, 0.92, MAX_FULL_BYTES);
      await stageAsset(uploadId, 'home', homeData);

      const thumbData = await encodeWebpBase64(thumbCanvas, 0.86, MAX_THUMB_BYTES);
      await stageAsset(uploadId, 'thumb', thumbData);

      const lightChatData = await encodeFeatheredChat(homeCanvas, featherConfig.light);
      await stageAsset(uploadId, 'chat-light', lightChatData);

      const darkChatData = await encodeFeatheredChat(homeCanvas, featherConfig.dark);
      await stageAsset(uploadId, 'chat-dark', darkChatData);

      const commitRes = await callTool('commit_import', { uploadId, applyMode });
      const sc = commitRes.structuredContent;
      const item = sc?.item as WallpaperItem | undefined;
      if (commitRes.isError || !item?.id) throw new Error(tRef.current.import.commitFailed);
      return {
        item,
        activeLightId:
          typeof sc?.activeLightId === 'string' || sc?.activeLightId === null
            ? (sc.activeLightId as string | null)
            : undefined,
        activeDarkId:
          typeof sc?.activeDarkId === 'string' || sc?.activeDarkId === null
            ? (sc.activeDarkId as string | null)
            : undefined,
        feather: sc?.feather,
      };
    } catch (err) {
      void callTool('discard_import', { uploadId }).catch(() => {});
      throw err;
    } finally {
      if (thumbCanvas) releaseCanvas(thumbCanvas);
      if (homeCanvas) releaseCanvas(homeCanvas);
    }
  }

  async function handleSubmit() {
    const pendingEntries = queue.filter((q) => q.status !== 'done');
    if (uploading || pendingEntries.length === 0) return;

    const desiredApplyMode: ApplyMode = applyNow
      ? applyTarget === 'both'
        ? 'both'
        : targetMode
      : 'none';

    setUploading(true);
    setError('');
    setProgress(0);

    const importedItems: WallpaperItem[] = [];
    let latestActiveLightId: string | null | undefined;
    let latestActiveDarkId: string | null | undefined;
    let latestFeather: unknown;
    let appliedLast = false;
    const failedNames: string[] = [];

    for (let i = 0; i < pendingEntries.length; i++) {
      const entry = pendingEntries[i];
      const isLast = i === pendingEntries.length - 1;
      setQueue((prev) =>
        prev.map((q) =>
          q.key === entry.key ? { ...q, status: 'processing', error: undefined } : q,
        ),
      );
      try {
        const stepApply: ApplyMode = isLast ? desiredApplyMode : 'none';
        const res = await processAndCommitFile(entry.file, stepApply, entry.focalX, entry.focalY);
        importedItems.push(res.item);
        if (res.activeLightId !== undefined) latestActiveLightId = res.activeLightId;
        if (res.activeDarkId !== undefined) latestActiveDarkId = res.activeDarkId;
        if (res.feather !== undefined) latestFeather = res.feather;
        if (isLast && stepApply !== 'none') appliedLast = true;

        setQueue((prev) => prev.map((q) => (q.key === entry.key ? { ...q, status: 'done' } : q)));
      } catch (err) {
        const msg =
          err instanceof FeatherError
            ? tRef.current.errors[err.code]
            : err instanceof Error && err.message
              ? err.message
              : tRef.current.import.genericFailed;
        failedNames.push(entry.file.name);
        setQueue((prev) =>
          prev.map((q) => (q.key === entry.key ? { ...q, status: 'error', error: msg } : q)),
        );
      }
      setProgress(Math.round(((i + 1) / pendingEntries.length) * 100));
    }

    if (!appliedLast && desiredApplyMode !== 'none' && importedItems.length > 0) {
      const lastGood = importedItems[importedItems.length - 1];
      try {
        const selRes = await callTool('select_item', { id: lastGood.id, mode: desiredApplyMode });
        const sc = selRes.structuredContent;
        if (!selRes.isError) {
          if (typeof sc?.activeLightId === 'string' || sc?.activeLightId === null) {
            latestActiveLightId = sc.activeLightId as string | null;
          }
          if (typeof sc?.activeDarkId === 'string' || sc?.activeDarkId === null) {
            latestActiveDarkId = sc.activeDarkId as string | null;
          }
          appliedLast = true;
        }
      } catch {}
    }

    setUploading(false);

    if (importedItems.length > 0) {
      onBatchImported({
        items: importedItems,
        activeLightId: latestActiveLightId,
        activeDarkId: latestActiveDarkId,
        feather: latestFeather,
        appliedMode: appliedLast ? desiredApplyMode : 'none',
      });
    }

    if (failedNames.length === 0) {
      onOpenChange(false);
    } else {
      setQueue((prev) => {
        const next: QueuedFile[] = [];
        for (const item of prev) {
          if (item.status === 'done') {
            URL.revokeObjectURL(item.previewUrl);
            urlsRef.current.delete(item.previewUrl);
          } else {
            next.push(item);
          }
        }
        return next;
      });
      setError(tRef.current.import.partialFailed(failedNames));
    }
  }

  const pendingCount = queue.filter((q) => q.status !== 'done').length;
  const singleAxis =
    queue.length === 1 && queue[0].status !== 'done' ? getCropAxis(queue[0].aspect) : 'none';
  const hasBatchPannable =
    queue.length > 1 && queue.some((q) => q.status !== 'done' && getCropAxis(q.aspect) !== 'none');

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!uploading) onOpenChange(next);
      }}
    >
      <DialogContent
        className="flex max-h-[calc(100dvh-24px)] flex-col gap-0 overflow-hidden p-0 overscroll-contain sm:max-w-[640px]"
        showCloseButton={!uploading}
        onInteractOutside={(e) => {
          if (uploading) e.preventDefault();
        }}
        onEscapeKeyDown={(e) => {
          if (uploading) e.preventDefault();
        }}
      >
        <DialogHeader className="border-b px-5 py-4 pr-11 text-left">
          <DialogTitle>{t.import.title}</DialogTitle>
          <DialogDescription>{t.import.description}</DialogDescription>
        </DialogHeader>

        <div
          onDragOver={(e) => {
            e.preventDefault();
            if (!uploading) setDragging(true);
          }}
          onDragLeave={(e) => {
            if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
              setDragging(false);
            }
          }}
          onDrop={(e) => {
            e.preventDefault();
            setDragging(false);
            if (uploading) return;
            const files = Array.from(e.dataTransfer?.files ?? []);
            if (files.length > 0) appendFiles(files);
          }}
          className="flex flex-col gap-4 overflow-y-auto p-5"
        >
          <input
            ref={inputRef}
            id={inputId}
            type="file"
            accept="image/*"
            multiple
            disabled={uploading}
            className="sr-only"
            onChange={(e) => {
              const files = Array.from(e.target.files ?? []);
              if (files.length > 0) appendFiles(files);
              e.target.value = '';
            }}
          />

          {queue.length === 0 ? (
            <label
              htmlFor={inputId}
              className={cn(
                'group flex aspect-video flex-col items-center justify-center gap-2.5 rounded-xl border border-dashed bg-secondary text-muted-foreground transition-colors select-none',
                uploading ? 'cursor-not-allowed opacity-60' : 'cursor-pointer',
                dragging
                  ? 'border-primary bg-accent text-foreground'
                  : 'border-border hover:border-primary hover:bg-accent hover:text-foreground',
              )}
            >
              <Upload className="size-7" aria-hidden="true" />
              <span className="text-sm font-medium">{t.import.dropHint}</span>
              <span className="text-xs text-muted-foreground">{t.import.formatsHint}</span>
            </label>
          ) : queue.length === 1 ? (
            <div className="flex flex-col gap-2.5">
              <CropPreviewFrame
                entry={queue[0]}
                disabled={uploading}
                className={dragging ? 'border-primary ring-2 ring-primary/30' : 'border-border'}
                onAspect={recordAspect}
                onFocalChange={updateFocal}
                onRemove={removeQueued}
              />
              <div className="flex flex-wrap items-center justify-between gap-2">
                {singleAxis !== 'none' && !uploading && (
                  <span className="text-xs text-muted-foreground">
                    {singleAxis === 'y' ? t.import.cropHintY : t.import.cropHintX}
                  </span>
                )}
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="ml-auto"
                  disabled={uploading}
                  onClick={() => inputRef.current?.click()}
                >
                  <Plus className="size-4" aria-hidden="true" />
                  <span>{t.import.addMoreFull}</span>
                </Button>
              </div>
            </div>
          ) : (
            <div className="flex flex-col gap-2">
              <div
                className={cn(
                  'grid grid-cols-2 gap-3 rounded-xl p-0.5 transition-colors sm:grid-cols-3',
                  dragging && 'ring-2 ring-primary/40',
                )}
              >
                {queue.map((entry) => (
                  <CropPreviewFrame
                    key={entry.key}
                    entry={entry}
                    compact
                    disabled={uploading}
                    className={
                      entry.status === 'error'
                        ? 'border-destructive'
                        : entry.status === 'done'
                          ? 'border-primary'
                          : 'border-border'
                    }
                    onAspect={recordAspect}
                    onFocalChange={updateFocal}
                    onRemove={removeQueued}
                  />
                ))}

                {!uploading && (
                  <label
                    htmlFor={inputId}
                    className="flex aspect-video cursor-pointer flex-col items-center justify-center gap-1 rounded-lg border border-dashed border-border bg-secondary/60 text-xs text-muted-foreground transition-colors select-none hover:border-primary hover:bg-accent hover:text-foreground"
                  >
                    <Plus className="size-5" aria-hidden="true" />
                    <span>{t.import.addMoreShort}</span>
                  </label>
                )}
              </div>
              {hasBatchPannable && !uploading && (
                <span className="text-xs text-muted-foreground">{t.import.cropHintBatch}</span>
              )}
            </div>
          )}

          {uploading && (
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-secondary">
              <div
                className="h-full rounded-full bg-primary transition-[width] duration-200"
                style={{ width: `${Math.max(8, progress)}%` }}
              />
            </div>
          )}

          {error && (
            <p role="alert" className="m-0 text-sm text-destructive">
              {error}
            </p>
          )}
        </div>

        <DialogFooter className="flex-row flex-wrap items-center justify-between gap-3 border-t px-5 py-3.5 sm:justify-between">
          <div className="flex flex-wrap items-center gap-3">
            <div className="flex items-center gap-2">
              <Checkbox
                id={applyId}
                checked={applyNow}
                disabled={uploading}
                onCheckedChange={(v) => setApplyNow(v === true)}
              />
              <Label htmlFor={applyId} className="cursor-pointer font-normal text-muted-foreground">
                {t.import.applyAfter}
              </Label>
            </div>
            {applyNow && (
              <Tabs
                value={applyTarget}
                onValueChange={(v) => setApplyTarget(v === 'both' ? 'both' : 'current')}
              >
                <TabsList aria-label={t.import.applyTargetAria} className="h-7">
                  <TabsTrigger value="current" disabled={uploading} className="px-2 text-xs">
                    {targetMode === 'light' ? t.import.onlyLight : t.import.onlyDark}
                  </TabsTrigger>
                  <TabsTrigger value="both" disabled={uploading} className="px-2 text-xs">
                    {t.import.bothModes}
                  </TabsTrigger>
                </TabsList>
              </Tabs>
            )}
          </div>
          <div className="ml-auto flex items-center gap-2">
            <Button
              type="button"
              variant="outline"
              disabled={uploading}
              onClick={() => onOpenChange(false)}
            >
              {t.common.cancel}
            </Button>
            <Button
              type="button"
              variant="default"
              disabled={uploading || pendingCount === 0}
              onClick={() => void handleSubmit()}
            >
              {uploading
                ? t.import.submitting
                : pendingCount > 1
                  ? t.import.submitBatch
                  : t.import.submitSingle}
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
