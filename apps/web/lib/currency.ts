/**
 * Normalizes stored ISO-4217 currency codes (e.g. "GHS") to the user-facing
 * Ghana Cedi symbol ("GH₵") everywhere in UI components.
 *
 * Keep ISO "GHS" for Paystack API payloads, database writes, and JSON-LD `priceCurrency`.
 */
export function formatCurrencySymbol(currency?: string | null): string {
  if (!currency) return 'GH₵';
  const normalized = currency.trim().toUpperCase();
  if (
    normalized === 'GHS' ||
    normalized === 'GHC' ||
    normalized === 'GH₵' ||
    normalized === 'GH¢' ||
    normalized === '₵'
  ) {
    return 'GH₵';
  }
  return currency.trim();
}
