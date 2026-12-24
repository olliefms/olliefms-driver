import { describe, expect, it } from "vitest";
import { BUILTIN } from "../src/theme/builtin.js";
import { bandOf, colorsOf, dress, inColor } from "../src/theme/company.js";
import { contrast, type Mode, type Palette, parseTheme } from "../src/theme/theme.js";
// What the server (8041a59) answers for four companies.
import answers from "./palettes.json" with { type: "json" };

const url = "https://fleet.example.com/themes/acme/theme.json";
const parse = (more: object = {}) => parseTheme({ format: 1, name: "Acme", ...more }, url);

/** Holds a palette to the rules for a theme, and its buttons to the same. */
const readable = (mode: Mode, { button, onButton, ...rest }: Palette) => {
  if (contrast(button, onButton) < 4.5) throw new Error("onButton on button");
  return parse({ colors: { [mode]: rest } });
};

it("measures contrast as WCAG does", () => {
  expect(contrast("#000000", "#ffffff")).toBeCloseTo(21, 5);
  expect(contrast("#767676", "#ffffff")).toBeCloseTo(4.54, 2);
});

it("the built-in theme passes its own checks", () => {
  for (const mode of ["light", "dark"] as const)
    expect(readable(mode, BUILTIN.colors[mode] as Palette).colors).toEqual({ [mode]: BUILTIN.colors[mode] });
});

describe("a theme", () => {
  it("falls back to the built-in values for what it leaves out", () => {
    expect(parse()).toEqual({ ...BUILTIN, name: "Acme", publisher: undefined });
    const { colors } = parse({ colors: { light: { accent: "#7A1FA2" } } });
    expect(colors.light?.accent).toBe("#7a1fa2");
    expect(colors.light?.text).toBe(BUILTIN.colors.light?.text);
    expect(colors.dark).toBeUndefined();
  });

  it("finds its files beside theme.json", () => {
    const theme = parse({
      brand: { name: "Acme Trucking", logo: "img/logo.svg" },
      font: { family: "Acme Sans", files: [{ src: "acme.woff2", weight: "300 900" }] },
    });
    expect(theme.brand.logo).toBe("https://fleet.example.com/themes/acme/img/logo.svg");
    expect(theme.font?.files).toEqual([
      { src: "https://fleet.example.com/themes/acme/acme.woff2", weight: "300 900", style: "normal" },
    ]);
  });

  it.each([
    [{ format: 2 }, "format must be 1"],
    [{ name: undefined }, "name is missing"],
    [{ script: "alert(1)" }, 'unknown entry, "script"'],
    [{ brand: { logo: "https://elsewhere.example/logo.svg" } }, "own folder"],
    [{ brand: { logo: "../other/logo.svg" } }, "own folder"],
    [{ brand: { logo: "..%2fother/logo.html" } }, "own folder"],
    [{ brand: { logo: "..%2fother/logo.svg" } }, "own folder"],
    [{ brand: { logo: "javascript:alert(1)//.svg" } }, "own folder"],
    [{ colors: { light: { accent: "red" } } }, "must be a color"],
    [{ colors: { light: { accent: "#fff;background:url(x)" } } }, "must be a color"],
    [{ colors: { light: { nope: "#ffffff" } } }, 'unknown entry, "nope"'],
    [{ colors: { light: { text: "#cccccc" } } }, "text on background is too hard to read"],
    [{ colors: { light: { accent: "#ffffff", onAccent: "#000000" } } }, "accent on surface"],
    [{ font: { family: 'x"; color: red' } }, "letters, digits"],
    [{ font: { family: "X", files: [{ src: "x.woff2", weight: "bold" }] } }, "weight"],
    [{ radius: 99 }, "radius"],
    [{ navigation: "bottom" }, "side, top"],
  ])("is refused for %j", (more, reason) => {
    expect(() => parse(more)).toThrow(reason);
  });

  it("says everything that is wrong at once", () => {
    expect(() => parse({ radius: -1, density: "airy" })).toThrow(/density.*radius/);
  });
});

describe("a company's main color", () => {
  const colors = [
    "#000000",
    "#ffffff",
    "#ffff00",
    "#0a7b55",
    "#c8102e",
    "#0033a0",
    "#ff6a13",
    "#777777",
    "#7fffd4",
  ];
  it.each(["light", "dark"] as Mode[])("can be read whatever it is, in %s", (mode) => {
    for (const color of colors) {
      const palette = inColor(BUILTIN.colors[mode] as Palette, mode, color);
      // The rules a theme is held to.
      expect(() => readable(mode, { ...palette, navField: palette.nav }), color).not.toThrow();
    }
  });
  it("is used as it is where it can be, and is darker at night", () => {
    const day = inColor(BUILTIN.colors.light as Palette, "light", "#c8102e");
    expect([day.nav, day.accent, day.link, day.onNav]).toEqual(["#c8102e", "#c8102e", "#c8102e", "#ffffff"]);
    const night = inColor(BUILTIN.colors.dark as Palette, "dark", "#ffff00");
    expect(contrast(night.nav, "#000000")).toBeLessThan(1.9);
    expect(night.accent).toBe("#ffff00");
  });
  it("changes nothing when it is no color", () => {
    const palette = BUILTIN.colors.light as Palette;
    expect(inColor(palette, "light", "red;}")).toBe(palette);
  });
});

describe("a company's palette", () => {
  const modes: Mode[] = ["light", "dark"];
  const own = (mode: Mode) => BUILTIN.colors[mode] as Palette;

  it("is painted as the server worked it out, and leaves late and on time alone", () => {
    for (const brand of Object.values(answers))
      for (const mode of modes) {
        const colors = colorsOf(brand);
        const palette = dress(own(mode), mode, colors as NonNullable<typeof colors>);
        expect(palette).toMatchObject(brand.palette[mode]);
        for (const name of [
          "danger",
          "dangerSoft",
          "warning",
          "warningSoft",
          "success",
          "successSoft",
        ] as const)
          expect(palette[name]).toBe(own(mode)[name]);
        expect(() => readable(mode, palette), `${brand.mainColor} ${mode}`).not.toThrow();
      }
  });

  it("keeps a yellow company's buttons yellow, with black words", () => {
    const { button, onButton } = dress(own("light"), "light", colorsOf(answers.yellow) as never);
    expect([button, onButton]).toEqual(["#ffd100", "#000000"]);
  });

  it("brings the app's own status colors where a theme's can't be read on it", () => {
    const theme = { ...own("light"), danger: "#ffb3a1", dangerSoft: "#4a2018" };
    const palette = dress(theme, "light", colorsOf(answers.red) as never);
    expect([palette.danger, palette.dangerSoft]).toEqual([own("light").danger, own("light").dangerSoft]);
  });

  it("is taken whole or not at all", () => {
    const { mainColor, palette } = answers.red;
    for (const broken of [
      undefined,
      null,
      "x",
      { light: palette.light },
      { ...palette, dark: { ...palette.dark, text: "red;}" } },
      { ...palette, light: { ...palette.light, button: undefined } },
    ])
      expect(colorsOf({ mainColor, palette: broken })).toEqual({ main: mainColor });
    expect(colorsOf({ mainColor: null, palette })).toBeNull();
    expect(colorsOf(null)).toBeNull();
    expect(dress(own("light"), "light", { main: mainColor })).toEqual(
      inColor(own("light"), "light", mainColor),
    );
  });

  it("the band before sign-in is the menu color, else the main one", () => {
    const nav = own("dark");
    expect(bandOf(nav, colorsOf(answers.red))).toEqual(["#1d2f66", "#ffffff"]);
    expect(bandOf(nav, colorsOf(answers.yellow))).toEqual(["#ffd100", "#000000"]);
    expect(bandOf(nav, { main: "#ffd100" })).toEqual([nav.nav, nav.onNav]);
    expect(bandOf(nav, null)).toEqual([nav.nav, nav.onNav]);
  });
});

it("a theme has one color for buttons and marks, as in the office app", () => {
  const { light } = parse({ colors: { light: { accent: "#7a1fa2" } } }).colors;
  expect([light?.button, light?.onButton]).toEqual(["#7a1fa2", "#ffffff"]);
  expect(() => parse({ colors: { light: { button: "#ffd100" } } })).toThrow('unknown entry, "button"');
});
