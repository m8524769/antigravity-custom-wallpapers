import { cn } from 'cn';
import { Moon, Sun } from 'lucide-react';
import { useEffect, useId, useMemo, useRef, useState } from 'react';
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
import { Input } from '#components/ui/input';
import { Label } from '#components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '#components/ui/select';
import { Slider } from '#components/ui/slider';
import { Tabs, TabsList, TabsTrigger } from '#components/ui/tabs';
import {
  FeatherError,
  TARGET_H,
  TARGET_W,
  THUMB_H,
  THUMB_W,
  buildColVeilGradient,
  computeWorstContrast,
  decodeDataUrlImage,
  encodeFeatheredChat,
  releaseCanvas,
  renderFeatheredToCanvas,
} from '#lib/feather';
import { useT } from '#lib/i18n';
import {
  type CurveType,
  type FeatherModeConfig,
  type FeatherPair,
  type FeatherState,
  type PreviewLayout,
  type PreviewMode,
  type WallpaperItem,
  cloneMode,
  clonePair,
  computeModeSig,
  pairsEqual,
} from '#lib/types';

type ApplyStage = 'idle' | 'column' | 'single' | 'batch';

interface FeatherTunerDialogProps {
  open: boolean;
  initialMode: PreviewMode;
  activeLightId: string | null;
  activeDarkId: string | null;
  items: WallpaperItem[];
  feather: FeatherState;
  callTool: (
    name: string,
    args: Record<string, unknown>,
  ) => Promise<{ isError?: boolean; structuredContent?: Record<string, unknown> }>;
  onOpenChange: (open: boolean) => void;
  onFeatherUpdated: (feather: unknown) => void;
  onToast: (message: string) => void;
}

interface SliderRowProps {
  label: string;
  valueText: string;
  value: number;
  min: number;
  max: number;
  step: number;
  disabled: boolean;
  onChange: (value: number) => void;
}

function SliderRow({
  label,
  valueText,
  value,
  min,
  max,
  step,
  disabled,
  onChange,
}: SliderRowProps) {
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-center justify-between gap-2 text-sm select-none">
        <span className="text-muted-foreground">{label}</span>
        <output className="font-semibold tabular-nums text-foreground">{valueText}</output>
      </div>
      <Slider
        value={[value]}
        min={min}
        max={max}
        step={step}
        disabled={disabled}
        aria-label={label}
        onValueChange={([next]) => {
          if (typeof next === 'number') onChange(next);
        }}
      />
    </div>
  );
}

export function FeatherTunerDialog({
  open,
  initialMode,
  activeLightId,
  activeDarkId,
  items,
  feather,
  callTool,
  onOpenChange,
  onFeatherUpdated,
  onToast,
}: FeatherTunerDialogProps) {
  const t = useT();

  const applyAllId = useId();
  const canvasRef = useRef<HTMLCanvasElement>(null);

  const [mode, setMode] = useState<PreviewMode>(initialMode);
  const [layout, setLayout] = useState<PreviewLayout>('normal');
  const [presetId, setPresetId] = useState(feather.activePresetId);
  const [draft, setDraft] = useState<FeatherPair>(() => clonePair(feather.activeConfig));
  const [applyAll, setApplyAll] = useState(false);
  const [creatingPreset, setCreatingPreset] = useState(false);
  const [newPresetName, setNewPresetName] = useState('');
  const [busy, setBusy] = useState(false);
  const [applyStage, setApplyStage] = useState<ApplyStage>('idle');
  const [error, setError] = useState('');

  useEffect(() => {
    if (open) {
      setMode(initialMode);
      setPresetId(feather.activePresetId);
      setDraft(clonePair(feather.activeConfig));
      setApplyAll(false);
      setCreatingPreset(false);
      setNewPresetName('');
      setApplyStage('idle');
      setError('');
    }
  }, [open]);

  const selectedPreset = useMemo(
    () => feather.presets.find((p) => p.id === presetId) || feather.presets[0],
    [feather.presets, presetId],
  );
  const isCustomPreset = !selectedPreset.builtin;
  const dirtyPreset = !pairsEqual(draft, {
    light: selectedPreset.light,
    dark: selectedPreset.dark,
  });
  const cfg = draft[mode];
  const { rOuter, rInner, fadeMax, curve, blurPx } = cfg;
  const centerVis = Math.round((1 - cfg.fadeMax) * (1 - cfg.colOpacity) * 100);
  const worstContrast = computeWorstContrast(mode, cfg);
  const colVeilBg = useMemo(() => buildColVeilGradient(mode, cfg), [mode, cfg]);

  const activeItem = useMemo(() => {
    const preferredId = mode === 'light' ? activeLightId : activeDarkId;
    return items.find((i) => i.id === preferredId) || items[0] || null;
  }, [items, mode, activeLightId, activeDarkId]);
  const activeThumb = activeItem?.thumb ?? '';

  useEffect(() => {
    if (!open || !activeThumb) return;
    let cancelled = false;
    const raf = window.requestAnimationFrame(() => {
      void decodeDataUrlImage(activeThumb)
        .then((img) => {
          if (cancelled || !canvasRef.current) return;
          renderFeatheredToCanvas(
            img,
            THUMB_W,
            THUMB_H,
            { rOuter, rInner, fadeMax, curve, blurPx },
            canvasRef.current,
            THUMB_W / TARGET_W,
          );
        })
        .catch(() => {});
    });
    return () => {
      cancelled = true;
      window.cancelAnimationFrame(raf);
    };
  }, [open, activeThumb, rOuter, rInner, fadeMax, curve, blurPx]);

  function updateCfg(patch: Partial<FeatherModeConfig>, changed?: 'rOuter' | 'rInner') {
    setDraft((prev) => {
      const next = clonePair(prev);
      const cur = { ...next[mode], ...patch };
      if (changed === 'rOuter' && cur.rInner < cur.rOuter + 0.02) {
        cur.rInner = Math.min(0.5, Math.round((cur.rOuter + 0.02) * 10000) / 10000);
      } else if (changed === 'rInner' && cur.rOuter > cur.rInner - 0.02) {
        cur.rOuter = Math.max(0, Math.round((cur.rInner - 0.02) * 10000) / 10000);
      }
      next[mode] = cur;
      return next;
    });
  }

  async function handleSaveNewPreset() {
    const trimmed = newPresetName.trim();
    if (!trimmed || busy) return;
    setBusy(true);
    setError('');
    try {
      const res = await callTool('save_preset', {
        name: trimmed,
        light: draft.light,
        dark: draft.dark,
      });
      const sc = res.structuredContent;
      if (res.isError || typeof sc?.presetId !== 'string') {
        throw new Error(t.tuner.presetCreateFailed);
      }
      onFeatherUpdated(sc.feather);
      setPresetId(sc.presetId);
      setCreatingPreset(false);
      setNewPresetName('');
      onToast(t.tuner.presetCreated(trimmed));
    } catch (err) {
      setError(err instanceof Error ? err.message : t.tuner.presetCreateFailed);
    } finally {
      setBusy(false);
    }
  }

  async function handleUpdatePreset() {
    if (!isCustomPreset || busy) return;
    setBusy(true);
    setError('');
    try {
      const res = await callTool('save_preset', {
        id: selectedPreset.id,
        name: selectedPreset.name,
        light: draft.light,
        dark: draft.dark,
      });
      if (res.isError) throw new Error(t.tuner.presetUpdateFailed);
      onFeatherUpdated(res.structuredContent?.feather);
      onToast(t.tuner.presetUpdated(selectedPreset.name));
    } catch (err) {
      setError(err instanceof Error ? err.message : t.tuner.presetUpdateFailed);
    } finally {
      setBusy(false);
    }
  }

  async function handleDeletePreset() {
    if (!isCustomPreset || busy) return;
    setBusy(true);
    setError('');
    try {
      const res = await callTool('delete_preset', { id: selectedPreset.id });
      if (res.isError) throw new Error(t.tuner.presetDeleteFailed);
      onFeatherUpdated(res.structuredContent?.feather);
      setPresetId('default');
      onToast(t.tuner.presetDeleted(selectedPreset.name));
    } catch (err) {
      setError(err instanceof Error ? err.message : t.tuner.presetDeleteFailed);
    } finally {
      setBusy(false);
    }
  }

  async function rebakeSetModes(
    setId: string,
    modes: Array<{ mode: PreviewMode; cfg: FeatherModeConfig; sig: string }>,
  ) {
    const srcRes = await callTool('get_source', { id: setId });
    const dataUrl =
      typeof srcRes.structuredContent?.dataUrl === 'string' ? srcRes.structuredContent.dataUrl : '';
    if (srcRes.isError || !dataUrl) throw new Error(t.tuner.readSourceFailed);

    const img = new Image();
    img.src = dataUrl;
    await img.decode();
    const homeCanvas = document.createElement('canvas');
    homeCanvas.width = TARGET_W;
    homeCanvas.height = TARGET_H;
    try {
      const ctx = homeCanvas.getContext('2d');
      if (!ctx) throw new FeatherError('canvasUnavailable');
      ctx.drawImage(img, 0, 0, TARGET_W, TARGET_H);
      for (let i = 0; i < modes.length; i++) {
        const entry = modes[i];
        const chatBase64 = await encodeFeatheredChat(homeCanvas, entry.cfg);
        const updRes = await callTool('update_chat', {
          id: setId,
          mode: entry.mode,
          data: chatBase64,
          signature: entry.sig,
          reload: i === modes.length - 1,
        });
        if (updRes.isError) throw new Error(t.tuner.writeChatFailed);
        onFeatherUpdated(updRes.structuredContent?.feather);
      }
    } finally {
      releaseCanvas(homeCanvas);
    }
  }

  async function handleApply() {
    if (busy) return;
    setBusy(true);
    setError('');
    setApplyStage('column');
    try {
      const colRes = await callTool('apply_feather', {
        activePresetId: presetId,
        light: draft.light,
        dark: draft.dark,
      });
      if (colRes.isError) throw new Error(t.tuner.saveConfigFailed);
      const latestFeather = colRes.structuredContent?.feather as FeatherState | undefined;
      onFeatherUpdated(latestFeather);

      const nextSigL = computeModeSig(draft.light);
      const nextSigD = computeModeSig(draft.dark);
      const bakedMap = latestFeather?.bakedBySet ?? feather.bakedBySet;

      const bySet = new Map<
        string,
        Array<{ mode: PreviewMode; cfg: FeatherModeConfig; sig: string }>
      >();
      const enqueue = (setId: string | null, targetMode: PreviewMode) => {
        if (!setId) return;
        const nextSig = targetMode === 'light' ? nextSigL : nextSigD;
        const baked = bakedMap[setId];
        if (baked && baked[targetMode] === nextSig) return;
        const list = bySet.get(setId) ?? [];
        if (list.some((x) => x.mode === targetMode)) return;
        list.push({ mode: targetMode, cfg: draft[targetMode], sig: nextSig });
        bySet.set(setId, list);
      };

      if (applyAll) {
        const allIds = new Set([...items.map((item) => item.id), ...Object.keys(bakedMap)]);
        for (const id of allIds) {
          enqueue(id, 'light');
          enqueue(id, 'dark');
        }
      } else {
        const lightTarget = activeLightId ?? items[0]?.id ?? null;
        const darkTarget = activeDarkId ?? items[0]?.id ?? null;
        enqueue(lightTarget, 'light');
        enqueue(darkTarget, 'dark');
      }

      const entries = Array.from(bySet.entries());
      for (let i = 0; i < entries.length; i++) {
        const [setId, modes] = entries[i];
        setApplyStage(entries.length > 1 ? 'batch' : 'single');
        await rebakeSetModes(setId, modes);
      }

      setBusy(false);
      setApplyStage('idle');
      onOpenChange(false);
      onToast(applyAll ? t.tuner.appliedAll : t.tuner.appliedCurrent);
    } catch (err) {
      setBusy(false);
      setApplyStage('idle');
      const msg =
        err instanceof FeatherError
          ? t.errors[err.code]
          : err instanceof Error && err.message
            ? err.message
            : t.tuner.applyFailed;
      setError(msg);
    }
  }

  const applyButtonLabel =
    applyStage === 'column'
      ? t.tuner.updatingColumn
      : applyStage === 'single'
        ? t.tuner.bakingSingle
        : applyStage === 'batch'
          ? t.tuner.bakingBatch
          : t.tuner.applyBtn;

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!busy) onOpenChange(next);
      }}
    >
      <DialogContent
        className="flex max-h-[calc(100dvh-24px)] flex-col gap-0 overflow-hidden p-0 overscroll-contain sm:max-w-[960px]"
        showCloseButton={!busy}
        onInteractOutside={(e) => {
          if (busy) e.preventDefault();
        }}
        onEscapeKeyDown={(e) => {
          if (busy) e.preventDefault();
        }}
      >
        <DialogHeader className="border-b px-5 py-4 pr-11 text-left">
          <DialogTitle>{t.tuner.title}</DialogTitle>
          <DialogDescription>{t.tuner.description}</DialogDescription>
        </DialogHeader>

        <div className="grid grid-cols-1 gap-5 overflow-y-auto p-5 md:grid-cols-[minmax(0,1.15fr)_minmax(320px,0.95fr)] md:items-start">
          {/* Left: 1:1 calibrated mock-chat preview */}
          <div className="flex flex-col gap-2.5 md:sticky md:top-0">
            <div className="flex flex-wrap items-center justify-between gap-2 text-sm text-muted-foreground">
              <div className="flex flex-col gap-0.5 tabular-nums">
                <span>{t.tuner.centerVisibility(centerVis)}</span>
                <span
                  className={cn(
                    'inline-flex items-center gap-1.5 text-xs',
                    worstContrast.grade === 'low' ? 'text-destructive' : 'text-muted-foreground',
                  )}
                >
                  <span>{t.tuner.minContrast(worstContrast.ratio.toFixed(1))}</span>
                  <span
                    className={cn(
                      'rounded px-1.5 py-0.5 text-[10px] leading-none font-semibold',
                      worstContrast.grade === 'low'
                        ? 'bg-destructive/15 text-destructive'
                        : 'bg-secondary text-foreground',
                    )}
                  >
                    {worstContrast.grade === 'low' ? t.tuner.contrastLow : worstContrast.grade}
                  </span>
                </span>
              </div>
              <Tabs value={layout} onValueChange={(v) => setLayout(v as PreviewLayout)}>
                <TabsList aria-label={t.tuner.layoutAria}>
                  <TabsTrigger value="normal">{t.tuner.layoutNormal}</TabsTrigger>
                  <TabsTrigger value="narrow">{t.tuner.layoutNarrow}</TabsTrigger>
                  <TabsTrigger value="wide">{t.tuner.layoutWide}</TabsTrigger>
                </TabsList>
              </Tabs>
            </div>

            <div className="flex items-center justify-center rounded-xl border bg-card p-2">
              <div
                className={cn(
                  'relative overflow-hidden rounded-lg border select-none',
                  mode === 'dark' ? 'bg-[#070708]' : 'bg-white',
                  layout === 'narrow'
                    ? 'aspect-[1.25/1] h-[min(340px,60vw)] max-w-full'
                    : layout === 'wide'
                      ? 'aspect-video w-full max-h-[360px]'
                      : 'aspect-[1.53/1] w-full max-h-[360px]',
                )}
              >
                <canvas
                  ref={canvasRef}
                  width={THUMB_W}
                  height={THUMB_H}
                  className="block h-full w-full object-cover object-center"
                />

                <div
                  style={{ background: colVeilBg }}
                  className={cn(
                    'pointer-events-none absolute top-0 bottom-0 flex flex-col justify-between transition-[left,width] duration-150',
                    layout === 'narrow'
                      ? 'left-[6.5%] w-[63%] px-[5.5%] py-2.5'
                      : layout === 'wide'
                        ? 'left-[31.8%] w-[36.4%] px-[6%] py-2.5'
                        : 'left-[29.4%] w-[41.2%] px-[6%] py-2.5',
                  )}
                >
                  <div
                    className={cn(
                      'flex flex-col gap-2 text-[10px] leading-[1.45]',
                      mode === 'dark' ? 'text-white' : 'text-[#0a0a0c]',
                    )}
                  >
                    <div
                      className={cn(
                        'max-w-[82%] self-end rounded-lg border px-2 py-1 font-medium',
                        mode === 'dark'
                          ? 'border-white/10 bg-[#222328]/90'
                          : 'border-zinc-900/10 bg-white/88',
                      )}
                    >
                      {t.tuner.mockUserMsg}
                    </div>
                    <p className="m-0 opacity-95">{t.tuner.mockAssistantMsg}</p>
                    <pre
                      className={cn(
                        'm-0 overflow-hidden rounded-md border px-2 py-1 font-mono text-[9px]',
                        mode === 'dark'
                          ? 'border-white/10 bg-white/5'
                          : 'border-zinc-900/10 bg-zinc-900/5',
                      )}
                    >
                      {`const fade = smootherstep(t);\napplyFeather({ rOuter, rInner });`}
                    </pre>
                  </div>

                  <div
                    className={cn(
                      'flex h-5 items-center rounded-md border px-2 text-[9px]',
                      mode === 'dark'
                        ? 'border-white/12 bg-[#1e1f24]/92 text-zinc-400'
                        : 'border-zinc-900/10 bg-white/90 text-zinc-500',
                    )}
                  >
                    Ask anything...
                  </div>
                </div>

                <div
                  aria-hidden="true"
                  className={cn(
                    'pointer-events-none absolute top-2 right-2 h-[34%] rounded-md border shadow-sm',
                    layout === 'wide' ? 'w-[13%]' : 'w-[16%]',
                    mode === 'dark'
                      ? 'border-white/10 bg-[#1c1d22]/88'
                      : 'border-zinc-900/10 bg-white/86',
                  )}
                />
              </div>
            </div>

            <p className="m-0 text-xs text-muted-foreground">{t.tuner.applyHint}</p>
          </div>

          {/* Right: Preset manager + 7 controls */}
          <div className="flex flex-col gap-3.5">
            <div className="flex flex-wrap items-center gap-2">
              <Select
                value={presetId}
                disabled={busy}
                onValueChange={(nextId) => {
                  setPresetId(nextId);
                  const found = feather.presets.find((p) => p.id === nextId);
                  if (found) setDraft(clonePair({ light: found.light, dark: found.dark }));
                  setCreatingPreset(false);
                  setError('');
                }}
              >
                <SelectTrigger size="sm" className="min-w-0 flex-1" aria-label={t.tuner.presetAria}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent position="popper" className="z-[60]">
                  {feather.presets.map((p) => (
                    <SelectItem key={p.id} value={p.id}>
                      {p.builtin ? t.tuner.defaultPresetOption : p.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={busy}
                onClick={() => {
                  setCreatingPreset((prev) => !prev);
                  setNewPresetName('');
                  setError('');
                }}
              >
                {t.tuner.presetNew}
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={busy || !isCustomPreset || !dirtyPreset}
                onClick={() => void handleUpdatePreset()}
              >
                {t.tuner.presetUpdate}
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="hover:border-destructive/60 hover:text-destructive"
                disabled={busy || !isCustomPreset}
                onClick={() => void handleDeletePreset()}
              >
                {t.common.delete}
              </Button>
            </div>

            {creatingPreset && (
              <div className="flex items-center gap-2">
                <Input
                  value={newPresetName}
                  maxLength={40}
                  disabled={busy}
                  autoFocus
                  placeholder={t.tuner.presetNamePlaceholder}
                  onChange={(e) => setNewPresetName(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      void handleSaveNewPreset();
                    }
                  }}
                />
                <Button
                  type="button"
                  size="sm"
                  variant="default"
                  disabled={busy || newPresetName.trim().length === 0}
                  onClick={() => void handleSaveNewPreset()}
                >
                  {t.common.save}
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={busy}
                  onClick={() => {
                    setCreatingPreset(false);
                    setNewPresetName('');
                  }}
                >
                  {t.common.cancel}
                </Button>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2">
              <Tabs value={mode} onValueChange={(v) => setMode(v === 'dark' ? 'dark' : 'light')}>
                <TabsList aria-label={t.tuner.modeAria}>
                  <TabsTrigger value="light" disabled={busy}>
                    <Sun className="size-3.5" aria-hidden="true" />
                    <span>{t.tuner.lightParams}</span>
                  </TabsTrigger>
                  <TabsTrigger value="dark" disabled={busy}>
                    <Moon className="size-3.5" aria-hidden="true" />
                    <span>{t.tuner.darkParams}</span>
                  </TabsTrigger>
                </TabsList>
              </Tabs>
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={busy}
                onClick={() => {
                  const dst: PreviewMode = mode === 'light' ? 'dark' : 'light';
                  setDraft((prev) => ({ ...prev, [dst]: cloneMode(prev[mode]) }));
                  onToast(dst === 'dark' ? t.tuner.copiedToDark : t.tuner.copiedToLight);
                }}
              >
                {mode === 'light' ? t.tuner.copyToDark : t.tuner.copyToLight}
              </Button>
            </div>

            <section className="flex flex-col gap-3 rounded-xl border bg-card p-3.5">
              <h2 className="m-0 text-sm font-semibold text-foreground">{t.tuner.layer1Title}</h2>
              <SliderRow
                label={t.tuner.rOuter}
                valueText={`${Math.round(cfg.rOuter * 100)}%`}
                value={Math.round(cfg.rOuter * 100)}
                min={0}
                max={30}
                step={1}
                disabled={busy}
                onChange={(v) => updateCfg({ rOuter: v / 100 }, 'rOuter')}
              />
              <SliderRow
                label={t.tuner.rInner}
                valueText={`${Math.round(cfg.rInner * 100)}%`}
                value={Math.round(cfg.rInner * 100)}
                min={10}
                max={50}
                step={1}
                disabled={busy}
                onChange={(v) => updateCfg({ rInner: v / 100 }, 'rInner')}
              />
              <SliderRow
                label={t.tuner.fadeMax}
                valueText={`${Math.round(cfg.fadeMax * 100)}%`}
                value={Math.round(cfg.fadeMax * 100)}
                min={0}
                max={95}
                step={1}
                disabled={busy}
                onChange={(v) => updateCfg({ fadeMax: v / 100 })}
              />
              <div className="flex items-center justify-between gap-2 text-sm">
                <span className="text-muted-foreground">{t.tuner.curveLabel}</span>
                <Select
                  value={cfg.curve}
                  disabled={busy}
                  onValueChange={(v) => updateCfg({ curve: v as CurveType })}
                >
                  <SelectTrigger size="sm" className="w-[164px]" aria-label={t.tuner.curveLabel}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent position="popper" className="z-[60]">
                    <SelectItem value="quintic">{t.tuner.curveQuintic}</SelectItem>
                    <SelectItem value="cubic">{t.tuner.curveCubic}</SelectItem>
                    <SelectItem value="cosine">{t.tuner.curveCosine}</SelectItem>
                    <SelectItem value="linear">{t.tuner.curveLinear}</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <SliderRow
                label={t.tuner.blurPx}
                valueText={`${Math.round(cfg.blurPx)} px`}
                value={Math.round(cfg.blurPx)}
                min={0}
                max={24}
                step={1}
                disabled={busy}
                onChange={(v) => updateCfg({ blurPx: Math.round(v) })}
              />
            </section>

            <section className="flex flex-col gap-3 rounded-xl border bg-card p-3.5">
              <h2 className="m-0 text-sm font-semibold text-foreground">{t.tuner.layer2Title}</h2>
              <SliderRow
                label={t.tuner.colRamp}
                valueText={`${Number((cfg.colRamp * 100).toFixed(1))}%`}
                value={Number((cfg.colRamp * 100).toFixed(1))}
                min={2}
                max={40}
                step={0.5}
                disabled={busy}
                onChange={(v) => updateCfg({ colRamp: Math.round((v / 100) * 10000) / 10000 })}
              />
              <SliderRow
                label={t.tuner.colOpacity}
                valueText={`${Math.round(cfg.colOpacity * 100)}%`}
                value={Math.round(cfg.colOpacity * 100)}
                min={0}
                max={95}
                step={1}
                disabled={busy}
                onChange={(v) => updateCfg({ colOpacity: v / 100 })}
              />
            </section>

            {error && (
              <p role="alert" className="m-0 text-sm text-destructive">
                {error}
              </p>
            )}
          </div>
        </div>

        <DialogFooter className="flex-row flex-wrap items-center justify-between gap-3 border-t px-5 py-3.5 sm:justify-between">
          <div className="flex flex-wrap items-center gap-3">
            <div className="flex items-center gap-2">
              <Checkbox
                id={applyAllId}
                checked={applyAll}
                disabled={busy}
                onCheckedChange={(v) => setApplyAll(v === true)}
              />
              <Label
                htmlFor={applyAllId}
                className="cursor-pointer font-normal text-muted-foreground"
              >
                {t.tuner.applyAll}
              </Label>
            </div>
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={busy || !dirtyPreset}
              onClick={() => {
                setDraft(clonePair({ light: selectedPreset.light, dark: selectedPreset.dark }));
                setError('');
              }}
            >
              {t.tuner.resetPreset}
            </Button>
          </div>
          <div className="ml-auto flex items-center gap-2">
            <Button
              type="button"
              variant="outline"
              disabled={busy}
              onClick={() => onOpenChange(false)}
            >
              {t.common.cancel}
            </Button>
            <Button
              type="button"
              variant="default"
              disabled={busy}
              onClick={() => void handleApply()}
            >
              {applyButtonLabel}
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
