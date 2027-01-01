import type { CurveType, FeatherModeConfig, PreviewMode } from './types';

export type FeatherErrorCode =
  | 'canvasUnavailable'
  | 'webpUnsupported'
  | 'encodeFailed'
  | 'readFailed'
  | 'tooLarge'
  | 'decodeFailed'
  | 'invalidDimensions';

export class FeatherError extends Error {
  readonly code: FeatherErrorCode;

  constructor(code: FeatherErrorCode) {
    super(code);
    this.code = code;
  }
}

export const TARGET_W = 2720;
export const TARGET_H = 1530;
export const THUMB_W = 640;
export const THUMB_H = 360;
export const MAX_FULL_BYTES = 2.6 * 1024 * 1024;
export const MAX_THUMB_BYTES = 250 * 1024;

interface DecodedImage {
  source: CanvasImageSource;
  width: number;
  height: number;
  close: () => void;
}

const previewImgCache = new Map<string, HTMLImageElement>();

export function isImageFile(file: File): boolean {
  return file.type.startsWith('image/') || /\.(png|jpe?g|webp|avif|bmp|gif|jfif)$/i.test(file.name);
}

export function generateUploadId(): string {
  return crypto.randomUUID().replace(/-/g, '');
}

function evalCurve(t: number, curve: CurveType): number {
  if (t <= 0) return 0;
  if (t >= 1) return 1;
  if (curve === 'cubic') return t * t * (3 - 2 * t);
  if (curve === 'cosine') return 0.5 * (1 - Math.cos(Math.PI * t));
  if (curve === 'linear') return t;
  return t * t * t * (t * (t * 6 - 15) + 10);
}

type Layer1Config = Pick<FeatherModeConfig, 'rOuter' | 'rInner' | 'fadeMax' | 'curve' | 'blurPx'>;

function createWeightMask(width: number, cfg: Layer1Config, forAlpha: boolean): HTMLCanvasElement {
  const mask = document.createElement('canvas');
  mask.width = width;
  mask.height = 1;
  const mctx = mask.getContext('2d');
  if (!mctx) throw new FeatherError('canvasUnavailable');
  const imgData = mctx.createImageData(width, 1);
  const data = imgData.data;
  const span = Math.max(0.01, cfg.rInner - cfg.rOuter);
  for (let x = 0; x < width; x++) {
    const u = x / (width - 1);
    const d = Math.min(u, 1 - u);
    const t = Math.min(1, Math.max(0, (d - cfg.rOuter) / span));
    const s = evalCurve(t, cfg.curve);
    const alpha = forAlpha ? Math.round(255 * (1 - cfg.fadeMax * s)) : Math.round(255 * s);
    const idx = x * 4;
    data[idx] = 255;
    data[idx + 1] = 255;
    data[idx + 2] = 255;
    data[idx + 3] = alpha;
  }
  mctx.putImageData(imgData, 0, 0);
  return mask;
}

export function releaseCanvas(canvas: HTMLCanvasElement): void {
  canvas.width = 0;
  canvas.height = 0;
}

export function renderFeatheredToCanvas(
  source: CanvasImageSource,
  width: number,
  height: number,
  cfg: Layer1Config,
  targetCanvas: HTMLCanvasElement,
  blurScale = 1,
): void {
  const ctx = targetCanvas.getContext('2d');
  if (!ctx) throw new FeatherError('canvasUnavailable');
  ctx.clearRect(0, 0, width, height);
  ctx.globalCompositeOperation = 'source-over';
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(source, 0, 0, width, height);

  const blurPx = cfg.blurPx * blurScale;
  if (blurPx > 0.25) {
    const blurCanvas = document.createElement('canvas');
    blurCanvas.width = width;
    blurCanvas.height = height;
    const blurMask = createWeightMask(width, cfg, false);
    try {
      const bctx = blurCanvas.getContext('2d');
      if (bctx) {
        const pad = Math.ceil(blurPx * 2);
        bctx.filter = `blur(${blurPx.toFixed(2)}px)`;
        bctx.drawImage(source, -pad, -pad, width + pad * 2, height + pad * 2);
        bctx.drawImage(source, 0, 0, width, height);
        bctx.filter = 'none';
        bctx.globalCompositeOperation = 'destination-in';
        bctx.imageSmoothingEnabled = false;
        bctx.drawImage(blurMask, 0, 0, width, 1, 0, 0, width, height);
        ctx.drawImage(blurCanvas, 0, 0);
      }
    } finally {
      releaseCanvas(blurMask);
      releaseCanvas(blurCanvas);
    }
  }

  const alphaMask = createWeightMask(width, cfg, true);
  try {
    ctx.globalCompositeOperation = 'destination-in';
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(alphaMask, 0, 0, width, 1, 0, 0, width, height);
    ctx.globalCompositeOperation = 'source-over';
  } finally {
    releaseCanvas(alphaMask);
  }
}

export function buildColVeilGradient(mode: PreviewMode, cfg: FeatherModeConfig): string {
  const rgb = mode === 'light' ? '255,255,255' : '7,7,8';
  const peak = cfg.colOpacity;
  const edge = peak >= 0.02 ? Math.max(0, peak - 0.01) : peak;
  const rampPct = cfg.colRamp * 100;
  const steps = [0, 0.125, 0.25, 0.375, 0.5, 0.625, 0.75, 0.875, 1];
  const stops: string[] = [];
  for (const t of steps) {
    const w = 0.5 * (1 - Math.cos(Math.PI * t));
    stops.push(`rgba(${rgb},${(edge * w).toFixed(3)}) ${(rampPct * t).toFixed(2)}%`);
  }
  stops.push(`rgba(${rgb},${peak.toFixed(3)}) 50%`);
  for (let i = steps.length - 1; i >= 0; i--) {
    const t = steps[i];
    const w = 0.5 * (1 - Math.cos(Math.PI * t));
    stops.push(`rgba(${rgb},${(edge * w).toFixed(3)}) ${(100 - rampPct * t).toFixed(2)}%`);
  }
  return `linear-gradient(to right, ${stops.join(', ')})`;
}

function srgbChannelToLinear(c: number): number {
  const s = Math.min(255, Math.max(0, c)) / 255;
  return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
}

function relativeLuminance(r: number, g: number, b: number): number {
  return (
    0.2126 * srgbChannelToLinear(r) +
    0.7152 * srgbChannelToLinear(g) +
    0.0722 * srgbChannelToLinear(b)
  );
}

const LIGHT_FG_LUMINANCE = relativeLuminance(10, 10, 12); // #0A0A0C
const DARK_FG_LUMINANCE = 1; // #FFFFFF

export type ContrastGrade = 'AAA' | 'AA' | 'low';

export function computeWorstContrast(
  mode: PreviewMode,
  cfg: Pick<FeatherModeConfig, 'fadeMax' | 'colOpacity'>,
): { ratio: number; grade: ContrastGrade } {
  const alpha = Math.min(255, Math.max(0, Math.round(255 * (1 - cfg.fadeMax)))) / 255;
  const transmittance = Math.min(1, Math.max(0, alpha * (1 - cfg.colOpacity)));
  let bgLum: number;
  let fgLum: number;
  if (mode === 'light') {
    const worst = (1 - transmittance) * 255;
    bgLum = relativeLuminance(worst, worst, worst);
    fgLum = LIGHT_FG_LUMINANCE;
  } else {
    const r = transmittance * 255 + (1 - transmittance) * 7;
    const g = transmittance * 255 + (1 - transmittance) * 7;
    const b = transmittance * 255 + (1 - transmittance) * 8;
    bgLum = relativeLuminance(r, g, b);
    fgLum = DARK_FG_LUMINANCE;
  }
  const hi = Math.max(bgLum, fgLum);
  const lo = Math.min(bgLum, fgLum);
  const raw = (hi + 0.05) / (lo + 0.05);
  const ratio = Math.floor(raw * 10) / 10;
  const grade: ContrastGrade = ratio >= 7 ? 'AAA' : ratio >= 4.5 ? 'AA' : 'low';
  return { ratio, grade };
}

function canvasToWebpBlob(canvas: HTMLCanvasElement, quality: number): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (!blob || blob.type !== 'image/webp') {
          reject(new FeatherError('webpUnsupported'));
          return;
        }
        resolve(blob);
      },
      'image/webp',
      quality,
    );
  });
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const text = typeof reader.result === 'string' ? reader.result : '';
      const comma = text.indexOf(',');
      if (comma < 0) {
        reject(new FeatherError('encodeFailed'));
        return;
      }
      resolve(text.slice(comma + 1));
    };
    reader.onerror = () => reject(new FeatherError('readFailed'));
    reader.readAsDataURL(blob);
  });
}

export async function encodeWebpBase64(
  canvas: HTMLCanvasElement,
  initialQuality: number,
  maxBytes: number,
): Promise<string> {
  const qualities = [initialQuality, 0.86, 0.8, 0.72, 0.62].filter(
    (q, idx, arr) => idx === 0 || (q < initialQuality && arr.indexOf(q) === idx),
  );
  let blob = await canvasToWebpBlob(canvas, qualities[0]);
  for (let i = 1; i < qualities.length && blob.size > maxBytes; i++) {
    blob = await canvasToWebpBlob(canvas, qualities[i]);
  }
  if (blob.size > 3.9 * 1024 * 1024) throw new FeatherError('tooLarge');
  return blobToBase64(blob);
}

export async function encodeFeatheredChat(
  homeCanvas: HTMLCanvasElement,
  cfg: FeatherModeConfig,
): Promise<string> {
  const chatCanvas = document.createElement('canvas');
  chatCanvas.width = TARGET_W;
  chatCanvas.height = TARGET_H;
  try {
    renderFeatheredToCanvas(homeCanvas, TARGET_W, TARGET_H, cfg, chatCanvas, 1);
    return await encodeWebpBase64(chatCanvas, 0.92, MAX_FULL_BYTES);
  } finally {
    releaseCanvas(chatCanvas);
  }
}

export function decodeDataUrlImage(dataUrl: string): Promise<HTMLImageElement> {
  const cached = previewImgCache.get(dataUrl);
  if (cached && cached.complete && cached.naturalWidth > 0) return Promise.resolve(cached);
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      previewImgCache.set(dataUrl, img);
      if (previewImgCache.size > 24) {
        const firstKey = previewImgCache.keys().next().value;
        if (firstKey) previewImgCache.delete(firstKey);
      }
      resolve(img);
    };
    img.onerror = () => reject(new FeatherError('decodeFailed'));
    img.src = dataUrl;
  });
}

export async function decodeImageFile(file: File): Promise<DecodedImage> {
  try {
    const bitmap = await createImageBitmap(file);
    return {
      source: bitmap,
      width: bitmap.width,
      height: bitmap.height,
      close: () => bitmap.close(),
    };
  } catch {}
  const url = URL.createObjectURL(file);
  const img = new Image();
  img.src = url;
  try {
    await img.decode();
  } catch (err) {
    URL.revokeObjectURL(url);
    throw err;
  }
  return {
    source: img,
    width: img.naturalWidth,
    height: img.naturalHeight,
    close: () => URL.revokeObjectURL(url),
  };
}

export function renderCroppedCanvas(
  img: DecodedImage,
  width: number,
  height: number,
  bgColor: string,
  focalX = 0.5,
  focalY = 0.5,
): HTMLCanvasElement {
  if (!img.width || !img.height || img.width <= 0 || img.height <= 0) {
    throw new FeatherError('invalidDimensions');
  }
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new FeatherError('canvasUnavailable');
  ctx.fillStyle = bgColor;
  ctx.fillRect(0, 0, width, height);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';

  const targetAspect = width / height;
  const srcAspect = img.width / img.height;
  const fx = Math.min(1, Math.max(0, focalX));
  const fy = Math.min(1, Math.max(0, focalY));
  let sx = 0;
  let sy = 0;
  let sw = img.width;
  let sh = img.height;
  if (srcAspect > targetAspect) {
    sw = img.height * targetAspect;
    sx = (img.width - sw) * fx;
  } else if (srcAspect < targetAspect) {
    sh = img.width / targetAspect;
    sy = (img.height - sh) * fy;
  }
  ctx.drawImage(img.source, sx, sy, sw, sh, 0, 0, width, height);
  return canvas;
}
