/** Dials a number. What comes after "ext." is dialed once the call is answered. */
export function dial(number: string): string {
  const [, main = number, extension] =
    /^(.*?\d.*?)\s*(?:extension|ext\.?|x|#)\s*(\d+)\s*$/i.exec(number) ?? [];
  return `tel:${main.replace(/[^+\d]/g, "")}${extension ? `,${extension}` : ""}`;
}
