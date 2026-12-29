/**
 * Turns the Supabase error of a password-link request into an Error with a sentence to show.
 * The technical reason goes to the console only.
 */
export function passwordLinkError(error: { status?: number; message: string }): Error {
  if (error.status === 429 || /rate limit/i.test(error.message)) {
    return new Error('Too many requests. Wait a minute and try again.');
  }
  console.error('Could not send the password link.', error);
  return new Error('The email could not be sent. Try again.');
}
