// v0.6: themes. `colors` is mutated in place by applyTheme() (components read it at render
// time; the app re-mounts its screens when the appearance changes).

export type ThemeName = "dark" | "light" | "midnight";
export type StoryFont = "system" | "serif" | "monospace";
export type VnLayout = "classic" | "side" | "compact";

export interface AppearanceSettings {
  theme: ThemeName;
  /** Accent color (#rrggbb); "" = the theme's own. */
  accent: string;
  /** Story / chat text size multiplier (0.8-1.6). */
  textScale: number;
  storyFont: StoryFont;
  vnLayout: VnLayout;
}

export const DEFAULT_APPEARANCE: AppearanceSettings = { theme: "dark", accent: "", textScale: 1, storyFont: "system", vnLayout: "classic" };

type Palette = {
  bg: string;
  panel: string;
  panelAlt: string;
  border: string;
  text: string;
  muted: string;
  gold: string;
  cyan: string;
  lime: string;
  red: string;
  action: string;
};

export const PALETTES: Record<ThemeName, Palette> = {
  dark: { bg: "#15110d", panel: "#221b14", panelAlt: "#2c2319", border: "#4a3b2a", text: "#efe6d8", muted: "#a8998a", gold: "#d9b25f", cyan: "#6fc6d6", lime: "#9ccc65", red: "#e57373", action: "#8fb3ff" },
  light: { bg: "#f6f1e8", panel: "#ffffff", panelAlt: "#ece4d6", border: "#cdbfa8", text: "#2a2118", muted: "#6f6253", gold: "#9a6b12", cyan: "#1f7a8c", lime: "#4f7f1f", red: "#c0392b", action: "#2f5fb3" },
  midnight: { bg: "#0d1117", panel: "#161b22", panelAlt: "#1f2630", border: "#30363d", text: "#e6edf3", muted: "#8b949e", gold: "#e3b341", cyan: "#58a6ff", lime: "#7ee787", red: "#ff7b72", action: "#a5b4fc" },
};

export const ACCENTS = ["#d9b25f", "#6fc6d6", "#e57399", "#9ccc65", "#b39ddb", "#ff8a65"];

export const colors: Palette = { ...PALETTES.dark };

export const isHexColor = (c: string) => /^#[0-9a-f]{6}$/i.test(c.trim());

/** Colors for an appearance (pure). */
export function paletteFor(a: Pick<AppearanceSettings, "theme" | "accent">): Palette {
  const base = PALETTES[a.theme] ?? PALETTES.dark;
  return { ...base, gold: isHexColor(a.accent) ? a.accent.trim() : base.gold };
}

export function applyTheme(a: AppearanceSettings): void {
  Object.assign(colors, paletteFor(a));
}

export const isLightTheme = (a: Pick<AppearanceSettings, "theme">) => a.theme === "light";

export const fontFamilyFor = (f: StoryFont): string | undefined => (f === "serif" ? "serif" : f === "monospace" ? "monospace" : undefined);

export const clampScale = (n: number) => Math.max(0.8, Math.min(1.6, Number.isFinite(n) ? n : 1));

export const spacing = (n: number) => n * 4;
