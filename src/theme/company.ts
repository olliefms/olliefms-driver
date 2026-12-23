import { contrast, isDark, type Mode, type Palette } from "./theme.js";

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
const on = (color: string) => (contrast(WHITE, color) >= 4.5 ? WHITE : BLACK);

/**
 * A palette in a company's main color: the bar at the top, the buttons and the links. A company picks its color
 * for a logo, not for text, so each use takes the nearest shade that can be read, and at night one that
 * doesn't light up the cab.
 */
export function inColor(palette: Palette, mode: Mode, color: string): Palette {
  if (!/^#[0-9a-f]{6}$/i.test(color)) return palette;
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
    accent,
    onAccent: on(accent),
    link,
  };
}
