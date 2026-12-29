/** Sentences for the check constraints a form can trip, keyed by constraint name. */
const CONSTRAINT_MESSAGES: Record<string, string> = {
  product_variants_sale_within_selling: 'The sale price cannot be above the selling price.',
  parties_phone_format: 'Enter a 10-digit phone number. A +91 in front is fine.'
};

/**
 * A plain sentence for errors the database raises without a message of its own, or null when the error is something else.
 * - 22003 (numeric overflow): a price, amount or quantity is larger than the column holds.
 * - 23514 (check violation) of a constraint listed above.
 */
export function databaseErrorMessage(error: unknown): string | null {
  const code = (error as { code?: unknown } | null)?.code;
  const message = String((error as { message?: unknown } | null)?.message ?? '');
  if (code === '22003') {
    return 'A number is too large. Check the prices, amounts and quantities.';
  }
  if (code === '23514') {
    const name = /violates check constraint "([^"]+)"/.exec(message)?.[1];
    return (name && CONSTRAINT_MESSAGES[name]) || null;
  }
  return null;
}
