// v0.6: themes (v0.7.0: palettes). `colors` is mutated in place by applyTheme() (components read it at render
// time; the app re-mounts its screens when the appearance changes).

// v0.7.0: purple + OLED black default, presets and a fully custom palette (JSON import/export).
export type ThemeName = "oledPurple" | "dark" | "light" | "midnight" | "custom";
export const THEME_PRESETS = ["oledPurple", "dark", "light", "midnight"] as const;
export type StoryFont = "system" | "serif" | "monospace";
export type VnLayout = "classic" | "side" | "compact";

/** The editable colors of the "custom" theme. */
export interface CustomPalette {
  primary: string;
  secondary: string;
  background: string;
  surface: string;
  text: string;
  userBubble: string;
  aiBubble: string;
}
export const CUSTOM_KEYS = ["primary", "secondary", "background", "surface", "text", "userBubble", "aiBubble"] as const;

export interface AppearanceSettings {
  theme: ThemeName;
  /** Accent color (#rrggbb); "" = the theme's own. Ignored by the custom theme (it has its own primary). */
  accent: string;
  /** Story / chat text size multiplier (0.8-1.6). */
  textScale: number;
  storyFont: StoryFont;
  vnLayout: VnLayout;
  /** v0.7.0: the user picked a theme by hand (else the default theme follows app updates). */
  themeChosen: boolean;
  custom: CustomPalette;
}

export type Palette = {
  bg: string;
  panel: string;
  panelAlt: string;
  border: string;
  text: string;
  muted: string;
  gold: string; // primary accent (historical name)
  cyan: string; // secondary accent
  lime: string;
  red: string;
  action: string;
  userBubble: string;
  aiBubble: string;
  onAccent: string; // text on primary buttons
};

export const PALETTES: Record<Exclude<ThemeName, "custom">, Palette> = {
  oledPurple: { bg: "#000000", panel: "#0d0c11", panelAlt: "#17151e", border: "#2a2636", text: "#ece9f5", muted: "#9d96ae", gold: "#8b5cf6", cyan: "#a78bfa", lime: "#86efac", red: "#f87171", action: "#c4b5fd", userBubble: "#2a1d4f", aiBubble: "#121018", onAccent: "#ffffff" },
  dark: { bg: "#15110d", panel: "#221b14", panelAlt: "#2c2319", border: "#4a3b2a", text: "#efe6d8", muted: "#a8998a", gold: "#d9b25f", cyan: "#6fc6d6", lime: "#9ccc65", red: "#e57373", action: "#8fb3ff", userBubble: "#3a2e1f", aiBubble: "#221b14", onAccent: "#1b140c" },
  light: { bg: "#f6f1e8", panel: "#ffffff", panelAlt: "#ece4d6", border: "#cdbfa8", text: "#2a2118", muted: "#6f6253", gold: "#9a6b12", cyan: "#1f7a8c", lime: "#4f7f1f", red: "#c0392b", action: "#2f5fb3", userBubble: "#e8dcc4", aiBubble: "#ffffff", onAccent: "#ffffff" },
  midnight: { bg: "#0d1117", panel: "#161b22", panelAlt: "#1f2630", border: "#30363d", text: "#e6edf3", muted: "#8b949e", gold: "#e3b341", cyan: "#58a6ff", lime: "#7ee787", red: "#ff7b72", action: "#a5b4fc", userBubble: "#1c2a44", aiBubble: "#161b22", onAccent: "#0d1117" },
};

export const DEFAULT_CUSTOM: CustomPalette = {
  primary: PALETTES.oledPurple.gold,
  secondary: PALETTES.oledPurple.cyan,
  background: PALETTES.oledPurple.bg,
  surface: PALETTES.oledPurple.panel,
  text: PALETTES.oledPurple.text,
  userBubble: PALETTES.oledPurple.userBubble,
  aiBubble: PALETTES.oledPurple.aiBubble,
};

export const DEFAULT_APPEARANCE: AppearanceSettings = {
  theme: "oledPurple",
  accent: "",
  textScale: 1,
  storyFont: "system",
  vnLayout: "classic",
  themeChosen: false,
  custom: DEFAULT_CUSTOM,
};

export const ACCENTS = ["#8b5cf6", "#d9b25f", "#6fc6d6", "#e57399", "#9ccc65", "#ff8a65"];

export const colors: Palette = { ...PALETTES.oledPurple };

export const isHexColor = (c: string) => /^#[0-9a-f]{6}$/i.test(c.trim());

function rgb(hexColor: string): [number, number, number] {
  const n = Number.parseInt(hexColor.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
const toHex = (c: number[]) => `#${c.map((v) => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, "0")).join("")}`;

/** Linear blend of two hex colors (t = 0 → a, 1 → b). */
export function mix(a: string, b: string, t: number): string {
  const x = rgb(a);
  const y = rgb(b);
  return toHex(x.map((v, i) => v + (y[i] - v) * t));
}

/** Relative luminance 0..1 (WCAG). */
export function luminance(hexColor: string): number {
  const [r, g, b] = rgb(hexColor).map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** Black or white, whichever reads better on `bg`. */
export const readableOn = (bg: string) => (luminance(bg) > 0.4 ? "#111111" : "#ffffff");

/** Fills missing / invalid custom colors from the default. */
export function normalizeCustom(c: Partial<CustomPalette> | undefined): CustomPalette {
  const out = { ...DEFAULT_CUSTOM };
  for (const k of CUSTOM_KEYS) {
    const v = c?.[k];
    if (typeof v === "string" && isHexColor(v)) out[k] = v.trim().toLowerCase();
  }
  return out;
}

/** Full palette from the 7 custom colors. */
export function customPalette(c: CustomPalette): Palette {
  const light = luminance(c.background) > 0.5;
  const base = light ? PALETTES.light : PALETTES.oledPurple;
  return {
    ...base,
    bg: c.background,
    panel: c.surface,
    panelAlt: mix(c.surface, c.text, 0.07),
    border: mix(c.surface, c.text, 0.18),
    text: c.text,
    muted: mix(c.text, c.background, 0.38),
    gold: c.primary,
    cyan: c.secondary,
    action: mix(c.secondary, c.text, 0.35),
    userBubble: c.userBubble,
    aiBubble: c.aiBubble,
    onAccent: readableOn(c.primary),
  };
}

/** Colors for an appearance (pure). */
export function paletteFor(a: Pick<AppearanceSettings, "theme" | "accent"> & { custom?: Partial<CustomPalette> }): Palette {
  if (a.theme === "custom") return customPalette(normalizeCustom(a.custom));
  const base = PALETTES[a.theme as Exclude<ThemeName, "custom">] ?? PALETTES.oledPurple;
  if (!isHexColor(a.accent)) return { ...base };
  const accent = a.accent.trim();
  return { ...base, gold: accent, onAccent: readableOn(accent) };
}

export function applyTheme(a: AppearanceSettings): void {
  Object.assign(colors, paletteFor(a));
}

/**
 * v0.7.0 migration of the persisted appearance: users who never picked a theme (old default
 * "dark" without an accent) move to the new purple + OLED black default; explicit choices stay.
 */
export function migrateAppearance(saved: Partial<AppearanceSettings> | undefined): AppearanceSettings {
  const merged: AppearanceSettings = { ...DEFAULT_APPEARANCE, ...(saved ?? {}) };
  merged.custom = normalizeCustom(saved?.custom);
  const theme = saved?.theme;
  const valid = theme === "custom" || (typeof theme === "string" && theme in PALETTES);
  const chosen = !!saved?.themeChosen || (valid && theme !== "dark" && theme !== DEFAULT_APPEARANCE.theme) || (!!saved?.accent && isHexColor(saved.accent));
  if (!chosen || !valid) {
    merged.theme = DEFAULT_APPEARANCE.theme;
    merged.accent = "";
  }
  merged.themeChosen = chosen && valid;
  return merged;
}

export interface PaletteFile {
  format: "waidrin-palette";
  version: 1;
  name: string;
  colors: CustomPalette;
}

export function exportPalette(c: CustomPalette, name = "custom"): string {
  const file: PaletteFile = { format: "waidrin-palette", version: 1, name, colors: normalizeCustom(c) };
  return JSON.stringify(file, null, 2);
}

/** Parses an exported palette (or a bare object with the 7 colors). Throws when nothing valid is in it. */
export function importPalette(text: string): CustomPalette {
  const raw = JSON.parse(text) as Partial<PaletteFile> & Partial<CustomPalette>;
  const src = (raw && typeof raw === "object" && raw.colors && typeof raw.colors === "object" ? raw.colors : raw) as Partial<CustomPalette>;
  const valid = CUSTOM_KEYS.filter((k) => typeof src?.[k] === "string" && isHexColor(src[k] as string));
  if (valid.length === 0) throw new Error("no colors");
  return normalizeCustom(src);
}

/** The custom palette that reproduces a preset (to start editing from it). */
export function customFromPreset(name: Exclude<ThemeName, "custom">): CustomPalette {
  const p = PALETTES[name];
  return { primary: p.gold, secondary: p.cyan, background: p.bg, surface: p.panel, text: p.text, userBubble: p.userBubble, aiBubble: p.aiBubble };
}

export const isLightTheme = (a: Pick<AppearanceSettings, "theme"> & { custom?: Partial<CustomPalette> }) =>
  a.theme === "light" || (a.theme === "custom" && luminance(normalizeCustom(a.custom).background) > 0.5);

export const fontFamilyFor = (f: StoryFont): string | undefined => (f === "serif" ? "serif" : f === "monospace" ? "monospace" : undefined);

export const clampScale = (n: number) => Math.max(0.8, Math.min(1.6, Number.isFinite(n) ? n : 1));

export const spacing = (n: number) => n * 4;

/** HSL (h 0-360, s/l 0-1) → #rrggbb, for the simple color picker. */
export function hsl(h: number, s: number, l: number): string {
  const k = (n: number) => (n + h / 30) % 12;
  const a = s * Math.min(l, 1 - l);
  const f = (n: number) => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
  return toHex([f(0) * 255, f(8) * 255, f(4) * 255]);
}

/** Swatches of the picker: 12 hues × shades, plus grays. */
export function pickerSwatches(): { hues: string[][]; grays: string[] } {
  const shades = [0.12, 0.25, 0.4, 0.55, 0.7, 0.85];
  const hues = Array.from({ length: 12 }, (_, i) => shades.map((l) => hsl(i * 30, 0.85, l)));
  const grays = [0, 0.04, 0.08, 0.13, 0.2, 0.35, 0.55, 0.75, 0.9, 1].map((l) => toHex([l * 255, l * 255, l * 255]));
  return { hues, grays };
}
