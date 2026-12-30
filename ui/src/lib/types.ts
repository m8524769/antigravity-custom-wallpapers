export type PreviewMode = 'light' | 'dark';
export type SelectMode = 'light' | 'dark' | 'both';
export type ApplyMode = 'none' | 'light' | 'dark' | 'both';
export type CurveType = 'quintic' | 'cubic' | 'cosine' | 'linear';
export type PreviewLayout = 'normal' | 'narrow' | 'wide';
export type AssetName = 'home' | 'thumb' | 'chat-light' | 'chat-dark';

export interface WallpaperItem {
  id: string;
  thumb: string;
}

export interface FeatherModeConfig {
  rOuter: number;
  rInner: number;
  fadeMax: number;
  curve: CurveType;
  blurPx: number;
  colRamp: number;
  colOpacity: number;
}

export interface FeatherPair {
  light: FeatherModeConfig;
  dark: FeatherModeConfig;
}

interface FeatherPreset {
  id: string;
  name: string;
  builtin?: boolean;
  light: FeatherModeConfig;
  dark: FeatherModeConfig;
}

export interface FeatherState {
  activePresetId: string;
  activeConfig: FeatherPair;
  layer1Signatures: { light: string; dark: string };
  presets: FeatherPreset[];
  bakedBySet: Record<string, { light: string; dark: string }>;
}

const DEFAULT_FEATHER: FeatherPair = {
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

export const INITIAL_FEATHER_STATE: FeatherState = {
  activePresetId: 'default',
  activeConfig: { light: { ...DEFAULT_FEATHER.light }, dark: { ...DEFAULT_FEATHER.dark } },
  layer1Signatures: {
    light: '0.06|0.35|0.68|quintic|3',
    dark: '0.06|0.35|0.64|quintic|3',
  },
  presets: [
    {
      id: 'default',
      name: 'Soft Glow',
      builtin: true,
      light: { ...DEFAULT_FEATHER.light },
      dark: { ...DEFAULT_FEATHER.dark },
    },
  ],
  bakedBySet: {},
};

export const cloneMode = (c: FeatherModeConfig): FeatherModeConfig => ({ ...c });
export const clonePair = (p: FeatherPair): FeatherPair => ({
  light: cloneMode(p.light),
  dark: cloneMode(p.dark),
});

export function computeModeSig(c: FeatherModeConfig): string {
  const r4 = (n: number) => Math.round(n * 10000) / 10000;
  return `${r4(c.rOuter)}|${r4(c.rInner)}|${r4(c.fadeMax)}|${c.curve}|${Math.round(c.blurPx)}`;
}

export function pairsEqual(a: FeatherPair, b: FeatherPair): boolean {
  for (const mode of ['light', 'dark'] as const) {
    const x = a[mode];
    const y = b[mode];
    if (
      Math.abs(x.rOuter - y.rOuter) > 1e-4 ||
      Math.abs(x.rInner - y.rInner) > 1e-4 ||
      Math.abs(x.fadeMax - y.fadeMax) > 1e-4 ||
      x.curve !== y.curve ||
      Math.round(x.blurPx) !== Math.round(y.blurPx) ||
      Math.abs(x.colRamp - y.colRamp) > 1e-4 ||
      Math.abs(x.colOpacity - y.colOpacity) > 1e-4
    ) {
      return false;
    }
  }
  return true;
}
