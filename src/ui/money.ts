const DOLLARS = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });
/** "$1,234.50", or "−$20.00" */
export const money = (amount: number): string => DOLLARS.format(amount).replace("-", "−");

/** What was typed as a number above zero, up to a million: "$1,234.5" is 1234.5. */
function numberOf(typed: string, decimals: number): number | undefined {
  const said = typed.replace(/[$,\s]/g, "");
  const [, rest = ""] = said.split(".");
  if (!/^(\d+\.?\d*|\.\d+)$/.test(said) || rest.length > decimals) return undefined;
  const number = Number(said);
  return number > 0 && number <= 1_000_000 ? number : undefined;
}
export const amountOf = (typed: string) => numberOf(typed, 2);
/** Pumps print three decimals. */
export const gallonsOf = (typed: string) => (Number(typed) > 100_000 ? undefined : numberOf(typed, 3));
