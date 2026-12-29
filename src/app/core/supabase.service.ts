import { Injectable } from '@angular/core';
import { AuthChangeEvent, createClient, Session, SupabaseClient } from '@supabase/supabase-js';
import { environment } from 'src/environments/environment';

/**
 * The one Supabase client of the app.
 */
@Injectable({ providedIn: 'root' })
export class SupabaseService {
  readonly client: SupabaseClient = createClient(environment.SUPABASE_URL, environment.SUPABASE_ANON_KEY);

  get auth() {
    return this.client.auth;
  }

  from(table: string) {
    return this.client.from(table);
  }

  rpc(fn: string, args?: Record<string, unknown>) {
    return this.client.rpc(fn, args);
  }

  signIn(email: string, password: string) {
    return this.client.auth.signInWithPassword({ email, password });
  }

  signOut() {
    return this.client.auth.signOut();
  }

  getSession() {
    return this.client.auth.getSession();
  }

  /** Sets the password of the signed-in user, such as an invited person choosing their first one. */
  updatePassword(password: string) {
    return this.client.auth.updateUser({ password });
  }

  /** Emails a link that signs the person in to choose a new password. Succeeds for unknown emails too. */
  sendPasswordReset(email: string, redirectTo: string) {
    return this.client.auth.resetPasswordForEmail(email, { redirectTo });
  }

  onAuthStateChange(callback: (event: AuthChangeEvent, session: Session | null) => void) {
    return this.client.auth.onAuthStateChange(callback);
  }
}
