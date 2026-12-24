import { BUILTIN } from "./builtin.js";
import { COLORS, type ColorName, contrast, isDark, type Mode, type Palette } from "./theme.js";

const channels = (hex: string) => [1, 3, 5].map((at) => Number.parseInt(hex.slice(at, at + 2), 16));

/** `share` of `b` in `a`, from 0 to 1. */
function mix(a: string, b: string, share: number): string {
  const [x, y] = [channels(a), channels(b)];
  return `#${x
    .map((c, i) =>
      Math.round(c + ((y[i] as number) - c) * share)
        .toString(16)
        .padStart(2, "0"),
    )
    .join("")}`;
}

/** The first shade of a color, going toward black or white, that is good enough. */
function shade(color: string, toward: string, good: (shade: string) => boolean): string {
  for (let step = 0; step < 20; step += 1) {
    const tried = mix(color, toward, step / 20);
    if (good(tried)) return tried;
  }
  return toward;
}

const WHITE = "#ffffff";
const BLACK = "#000000";
/** Words on a color that somebody chose. */
export const on = (color: string) => (contrast(WHITE, color) >= 4.5 ? WHITE : BLACK);

const HEX = /^#[0-9a-f]{6}$/i;
const isHex = (value: unknown): value is string => typeof value === "string" && HEX.test(value);

/** What is late or on time looks the same in every company, so the server leaves these to the app. */
const STATUS = ["danger", "dangerSoft", "warning", "warningSoft", "success", "successSoft"] as const;
type Shades = Omit<Palette, (typeof STATUS)[number]>;
const SHADES = COLORS.filter(
  (name): name is keyof Shades => !(STATUS as readonly ColorName[]).includes(name),
);

/** What a company chose, and the whole palette that a server from 8041a59 on works out from it. */
export interface CompanyColors {
  main: string;
  menu?: string;
  palette?: Record<Mode, Shades>;
}

/** Reads them from the server's `brand`. A palette is taken whole or not at all. */
export function colorsOf(brand: unknown): CompanyColors | null {
  const { mainColor, menuColor, palette } = (brand ?? {}) as Record<string, unknown>;
  if (!isHex(mainColor)) return null;
  const shades = (mode: Mode): Shades | undefined => {
    const given = (palette as Partial<Record<Mode, Record<string, unknown>>> | null | undefined)?.[mode];
    if (!given || !SHADES.every((name) => isHex(given[name]))) return undefined;
    return Object.fromEntries(SHADES.map((name) => [name, given[name]])) as Shades;
  };
  const [light, dark] = [shades("light"), shades("dark")];
  return {
    main: mainColor,
    ...(isHex(menuColor) && { menu: menuColor }),
    ...(light && dark && { palette: { light, dark } }),
  };
}

/** The app's colors for a company. */
export function dress(own: Palette, mode: Mode, { main, palette }: CompanyColors): Palette {
  if (!palette) return inColor(own, mode, main);
  const all = { ...own, ...palette[mode] };
  // The server checked its palette against the app's own status colors. A theme's may not be readable on it.
  const plain = BUILTIN.colors[mode] as Palette;
  for (const name of ["danger", "warning", "success"] as const) {
    const soft = `${name}Soft` as const;
    const readable =
      [all.surface, all.background].every((back) => contrast(all[name], back) >= 4.5) &&
      contrast(all.text, all[soft]) >= 4.5 &&
      contrast(all.link, all[soft]) >= 3;
    if (readable) continue;
    all[name] = plain[name];
    all[soft] = plain[soft];
  }
  return all;
}

/** The band on the page before sign-in, in the very color chosen, as on the server's own sign-in page. */
export function bandOf(palette: Palette, colors: CompanyColors | null): [band: string, words: string] {
  if (!colors?.palette) return [palette.nav, palette.onNav];
  const band = colors.menu ?? colors.main;
  return [band, on(band)];
}

/**
 * For a server that doesn't work the palette out: one in a company's main color: the bar at the top, the buttons and the links. A company picks its color
 * for a logo, not for text, so each use takes the nearest shade that can be read, and at night one that
 * doesn't light up the cab.
 */
export function inColor(palette: Palette, mode: Mode, color: string): Palette {
  if (!HEX.test(color)) return palette;
  const { surface, background, warningSoft } = palette;
  const nav = mode === "dark" ? shade(color, BLACK, (one) => contrast(one, BLACK) <= 1.8) : color;
  const onNav = on(nav);
  const muted = mix(onNav, nav, 0.2);
  // What a page is on says which way its colors stand out, not what the mode is called.
  const away = isDark(surface) ? WHITE : BLACK;
  const accent = shade(
    color,
    away,
    (one) => contrast(one, surface) >= 3 && contrast(one, background) >= 3 && contrast(on(one), one) >= 4.5,
  );
  const link = shade(
    color,
    away,
    (one) =>
      contrast(one, surface) >= 4.5 && contrast(one, background) >= 4.5 && contrast(one, warningSoft) >= 3,
  );
  return {
    ...palette,
    nav,
    onNav,
    onNavMuted: contrast(muted, nav) >= 4.5 ? muted : onNav,
    button: accent,
    onButton: on(accent),
    accent,
    onAccent: on(accent),
    link,
  };
}
