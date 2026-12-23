const DOLLARS = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });
/** "$1,234.50", or "−$20.00" */
export const money = (amount: number): string => DOLLARS.format(amount).replace("-", "−");

/** What was typed as an amount: "1,234.5" is 1234.5. Undefined where it isn't one above zero, or has fractions of a cent. */
export function amountOf(typed: string): number | undefined {
  const said = typed.replace(/[$,\s]/g, "");
  return /^(\d{1,7}(\.\d{0,2})?|\.\d{1,2})$/.test(said) && Number(said) > 0 ? Number(said) : undefined;
}
