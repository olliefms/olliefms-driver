import { readJson } from "../config.js";
import { BUILTIN } from "./builtin.js";
import { bandOf, type CompanyColors, dress } from "./company.js";
import { COLORS, type Mode, parseTheme, type Theme } from "./theme.js";

/** What a person picked on their account page, for this browser. */
export type Appearance = "system" | Mode;
const APPEARANCE_KEY = "olliefms-driver.appearance";

export function appearance(): Appearance {
  try {
    const kept = localStorage.getItem(APPEARANCE_KEY);
    return kept === "light" || kept === "dark" ? kept : "system";
  } catch {
    return "system"; // a browser that blocks storage still gets a readable page
  }
}

/** The colours to use: the theme's only ones, else what the person or their system asks for. */
export function modeFor(theme: Theme, wanted: Appearance, systemDark: boolean): Mode {
  if (!theme.colors.light) return "dark";
  if (!theme.colors.dark) return "light";
  return wanted === "system" ? (systemDark ? "dark" : "light") : wanted;
}

const systemDark = matchMedia("(prefers-color-scheme: dark)");

let shown: Mode = "light";
const painted = new Set<() => void>();
export const shownMode = () => shown;
export function onPaint(listener: () => void): () => void {
  painted.add(listener);
  return () => painted.delete(listener);
}

/** The colors of the company whose driver is signed in, or whose address this is. */
let company: CompanyColors | null = null;
/** Whether the page has the band instead of the top bar. The phone's own bar goes on from either. */
let banded = false;

function paint(theme: Theme) {
  const mode = modeFor(theme, appearance(), systemDark.matches);
  const own = theme.colors[mode];
  const palette = own && company ? dress(own, mode, company) : own;
  const root = document.documentElement;
  for (const color of COLORS)
    root.style.setProperty(
      `--${color.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)}`,
      palette?.[color] ?? "",
    );
  const [band = "", words = ""] = palette ? bandOf(palette, company) : [];
  root.style.setProperty("--band", band);
  root.style.setProperty("--on-band", words);
  root.style.colorScheme = mode;
  shown = mode;
  document
    .querySelector('meta[name="theme-color"]')
    ?.setAttribute("content", banded ? band : (palette?.nav ?? ""));
  for (const listener of painted) listener();
}

export function setCompanyColors(theme: Theme, colors: CompanyColors | null) {
  if (JSON.stringify(colors) === JSON.stringify(company)) return;
  company = colors;
  paint(theme);
}

export function setBanded(theme: Theme, on: boolean) {
  banded = on;
  paint(theme);
}

export function setAppearance(theme: Theme, wanted: Appearance) {
  if (wanted === "system") localStorage.removeItem(APPEARANCE_KEY);
  else localStorage.setItem(APPEARANCE_KEY, wanted);
  paint(theme);
}

/** Puts a theme on the page: colours, corners, spacing, font, icon and install details. */
export function applyTheme(theme: Theme) {
  const root = document.documentElement;
  root.style.setProperty("--radius", `${theme.radius}px`);
  if (theme.font) {
    root.style.setProperty("--font", `"${theme.font.family}", system-ui, sans-serif`);
    for (const { src, weight, style } of theme.font.files) {
      const face = new FontFace(theme.font.family, `url("${src}")`, { weight, style, display: "swap" });
      document.fonts.add(face);
      face.load().catch(() => console.warn(`The theme's font could not be loaded: ${src}`));
    }
  }
  if (theme.brand.icon) {
    document.querySelector('link[rel="icon"]')?.setAttribute("href", theme.brand.icon);
    document.querySelector('link[rel="apple-touch-icon"]')?.setAttribute("href", theme.brand.icon);
  }
  if (theme.brand.manifest)
    document.querySelector('link[rel="manifest"]')?.setAttribute("href", theme.brand.manifest);
  document.title = theme.brand.name;
  paint(theme);
  systemDark.addEventListener("change", () => paint(theme));
  addEventListener("storage", (e) => {
    if (e.key === APPEARANCE_KEY || e.key === null) paint(theme);
  });
}

/** Loads the install's theme, or the built-in one with the reason when it can't be used. */
export async function loadTheme(url: string | undefined): Promise<{ theme: Theme; problem?: string }> {
  if (!url) return { theme: BUILTIN };
  try {
    return { theme: parseTheme(await readJson(url, "theme.json"), url) };
  } catch (e) {
    const problem = e instanceof Error ? e.message : String(e);
    console.error(`The theme at ${url} was not used: ${problem}`);
    return { theme: BUILTIN, problem };
  }
}
