/**
 * Formats an integer poisha amount as a BDT string with 2 decimal places (e.g., "1,659.50").
 */
export function formatPoishaAsBdt(poisha: number): string {
  const bdt = poisha / 100;
  return bdt.toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

/**
 * Formats a whole BDT integer with thousands separators (e.g., "1,585").
 */
export function formatWholeBdt(bdt: number): string {
  return bdt.toLocaleString('en-US', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  });
}
