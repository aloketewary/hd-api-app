/**
 * The Edge Functions reply with { error: "..." } on failure. Supabase wraps that response in the error's context.
 * @returns the function's own message, or the fallback when the reply cannot be read
 */
export async function functionErrorMessage(error: unknown, fallback: string): Promise<string> {
  const context = (error as { context?: unknown } | null)?.context;
  if (context && typeof (context as Response).json === 'function') {
    try {
      const body = await (context as Response).json();
      if (typeof body?.error === 'string' && body.error) {
        return body.error;
      }
    } catch {
      return fallback;
    }
  }
  return fallback;
}
