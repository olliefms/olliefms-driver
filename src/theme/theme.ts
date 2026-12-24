import { BUILTIN } from "./builtin.js";

// The office app's theme format, version 1, so that one theme serves both apps. A theme is data:
// nothing in it is ever run, or read as markup or a style sheet. Its density and menu don't apply here.

export const THEME_FORMAT = 1;

export const COLORS = [
  "background",
  "surface",
  "sunken",
  "text",
  "textMuted",
  "border",
  "control",
  "button",
  "onButton",
  "accent",
  "onAccent",
  "accentSoft",
  "link",
  "nav",
  "onNav",
  "onNavMuted",
  "navField",
  "navActive",
  "onNavActive",
  "danger",
  "dangerSoft",
  "warning",
  "warningSoft",
  "success",
  "successSoft",
] as const;
/** Those that a theme sets. */
const THEMED = COLORS.filter((name) => name !== "button" && name !== "onButton");
export type ColorName = (typeof COLORS)[number];
export type Palette = Record<ColorName, string>;
export type Mode = "light" | "dark";

export interface Theme {
  /** What the theme itself is called, shown on the About screen. */
  name: string;
  publisher?: string;
  version?: string;
  brand: { name: string; logo?: string; logoDark?: string; icon?: string; manifest?: string };
  /** At least one of the two. With one, the app always uses it. */
  colors: Partial<Record<Mode, Palette>>;
  font?: { family: string; files: { src: string; weight: string; style: string }[] };
  radius: number;
  density: "comfortable" | "compact";
  navigation: "side" | "top";
}

/** Colour pairs that carry text or meaning, and the contrast each needs (WCAG 2.2 AA). */
const PAIRS: [front: ColorName, back: ColorName, ratio: number][] = [
  ["text", "background", 4.5],
  ["text", "surface", 4.5],
  ["text", "sunken", 4.5],
  ["text", "accentSoft", 4.5],
  ["textMuted", "background", 4.5],
  ["textMuted", "surface", 4.5],
  ["textMuted", "sunken", 4.5],
  ["link", "background", 4.5],
  ["link", "surface", 4.5],
  ["onAccent", "accent", 4.5],
  ["onNav", "nav", 4.5],
  ["onNav", "navField", 4.5],
  ["onNavMuted", "nav", 4.5],
  ["onNavActive", "navActive", 4.5],
  ["danger", "dangerSoft", 4.5],
  ["danger", "surface", 4.5],
  ["warning", "warningSoft", 4.5],
  ["warning", "surface", 4.5],
  ["success", "successSoft", 4.5],
  ["success", "surface", 4.5],
  ["control", "surface", 3],
  ["control", "background", 3],
  ["accent", "surface", 3],
  ["link", "warningSoft", 3],
];

function luminance(hex: string): number {
  const channel = (at: number) => {
    const c = Number.parseInt(hex.slice(at, at + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(1) + 0.7152 * channel(3) + 0.0722 * channel(5);
}

export function contrast(a: string, b: string): number {
  const [x, y] = [luminance(a), luminance(b)];
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

/** Whether a logo on this color should be the one for dark backgrounds. */
export const isDark = (hex: string) => luminance(hex) < 0.18;

type Raw = Record<string, unknown>;

/** Checks a parsed theme.json found at `url`. Throws one Error naming everything wrong with it. */
export function parseTheme(raw: unknown, url: string): Theme {
  const wrong: string[] = [];
  const object = (value: unknown, at: string, keys: readonly string[]): Raw => {
    if (value === undefined) return {};
    if (typeof value !== "object" || value === null || Array.isArray(value)) {
      wrong.push(`${at} must be an object`);
      return {};
    }
    for (const key of Object.keys(value))
      if (!keys.includes(key)) wrong.push(`${at} has an unknown entry, "${key}"`);
    return value as Raw;
  };
  const text = (value: unknown, at: string, max = 60): string | undefined => {
    if (value === undefined) return undefined;
    if (typeof value === "string" && value.trim() && value.length <= max) return value.trim();
    wrong.push(`${at} must be text of 1 to ${max} characters`);
    return undefined;
  };
  const oneOf = <T extends string>(value: unknown, at: string, options: readonly T[], otherwise: T): T => {
    if (value === undefined) return otherwise;
    if (options.includes(value as T)) return value as T;
    wrong.push(`${at} must be one of ${options.join(", ")}`);
    return otherwise;
  };
  // A file of the theme: beside theme.json or in a folder below it, of a kind the app expects.
  const folder = new URL(".", url).href;
  const file = (value: unknown, at: string, kinds: RegExp): string | undefined => {
    const path = text(value, at, 200);
    if (path === undefined) return undefined;
    const found = URL.canParse(path, url) ? new URL(path, url) : undefined;
    // An encoded slash passes for a name here and is a folder to the web server.
    const plain = found && !/%2f|%5c/i.test(found.pathname);
    if (plain && found.href.startsWith(folder) && !found.search && !found.hash && kinds.test(found.pathname))
      return found.href;
    wrong.push(`${at} must name a file in the theme's own folder, ending in ${kinds.source.slice(3, -2)}`);
    return undefined;
  };
  const IMAGE = /\.(svg|png|webp)$/;
  const FONT = /\.(woff2)$/;
  const MANIFEST = /\.(webmanifest|json)$/;

  const top = object(raw, "The theme", [
    "format",
    "name",
    "publisher",
    "version",
    "brand",
    "colors",
    "font",
    "radius",
    "density",
    "navigation",
  ]);
  if (top.format !== THEME_FORMAT) wrong.push(`format must be ${THEME_FORMAT}`);
  const name = text(top.name, "name");
  if (top.name === undefined) wrong.push("name is missing");

  const brand = object(top.brand, "brand", ["name", "logo", "logoDark", "icon", "manifest"]);
  const theme: Theme = {
    name: name ?? "",
    brand: { name: text(brand.name, "brand.name", 40) ?? BUILTIN.brand.name },
    colors: {},
    radius: BUILTIN.radius,
    density: oneOf(top.density, "density", ["comfortable", "compact"], BUILTIN.density),
    navigation: oneOf(top.navigation, "navigation", ["side", "top"], BUILTIN.navigation),
  };
  const publisher = text(top.publisher, "publisher");
  if (publisher) theme.publisher = publisher;
  const version = text(top.version, "version", 30);
  if (version) theme.version = version;
  for (const key of ["logo", "logoDark", "icon"] as const) {
    const found = file(brand[key], `brand.${key}`, IMAGE);
    if (found) theme.brand[key] = found;
  }
  const manifest = file(brand.manifest, "brand.manifest", MANIFEST);
  if (manifest) theme.brand.manifest = manifest;

  if (top.radius !== undefined) {
    if (typeof top.radius === "number" && top.radius >= 0 && top.radius <= 24) theme.radius = top.radius;
    else wrong.push("radius must be a number from 0 to 24");
  }

  if (top.font !== undefined) {
    const font = object(top.font, "font", ["family", "files"]);
    const family = text(font.family, "font.family", 40);
    if (font.family === undefined) wrong.push("font.family is missing");
    else if (family && !/^[\p{L}\p{N} -]+$/u.test(family))
      wrong.push("font.family may hold letters, digits, spaces and hyphens only");
    const files = Array.isArray(font.files) ? font.files : [];
    if (font.files !== undefined && !Array.isArray(font.files)) wrong.push("font.files must be a list");
    theme.font = { family: family ?? "", files: [] };
    files.forEach((entry, i) => {
      const at = `font.files[${i}]`;
      const f = object(entry, at, ["src", "weight", "style"]);
      const src = file(f.src, `${at}.src`, FONT);
      if (f.src === undefined) wrong.push(`${at}.src is missing`);
      const weight = f.weight === undefined ? "400" : String(f.weight);
      if (!/^[1-9]\d{0,2}( [1-9]\d{0,2})?$/.test(weight))
        wrong.push(`${at}.weight must be a weight such as 400, or a range such as "300 900"`);
      const style = oneOf(f.style, `${at}.style`, ["normal", "italic"], "normal");
      if (src) theme.font?.files.push({ src, weight, style });
    });
  }

  const colors = object(top.colors, "colors", ["light", "dark"]);
  for (const mode of ["light", "dark"] as const) {
    if (colors[mode] === undefined) continue;
    const given = object(colors[mode], `colors.${mode}`, THEMED);
    const palette = { ...(BUILTIN.colors[mode] as Palette) };
    let readable = true;
    for (const color of THEMED) {
      const value = given[color];
      if (value === undefined) continue;
      if (typeof value === "string" && /^#[0-9a-f]{6}$/i.test(value)) palette[color] = value.toLowerCase();
      else {
        wrong.push(`colors.${mode}.${color} must be a color such as #0e5a47`);
        readable = false;
      }
    }
    // The format has one color for both. Only a company's palette tells them apart.
    palette.button = palette.accent;
    palette.onButton = palette.onAccent;
    if (readable)
      for (const [front, back, needed] of PAIRS) {
        const ratio = contrast(palette[front], palette[back]);
        if (ratio < needed)
          wrong.push(
            `colors.${mode}: ${front} on ${back} is too hard to read (contrast ${(Math.floor(ratio * 100) / 100).toFixed(2)}, needs ${needed})`,
          );
      }
    theme.colors[mode] = palette;
  }
  if (!theme.colors.light && !theme.colors.dark) theme.colors = BUILTIN.colors;

  if (wrong.length) throw new Error(wrong.join("; "));
  return theme;
}
