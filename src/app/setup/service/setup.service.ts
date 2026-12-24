import { Injectable } from '@angular/core';
import { environment } from 'src/environments/environment';
import { SupabaseService } from '../../shared/service/supabase/supabase.service';

export interface BeginSetupRequest {
  setupCode: string;
  companyName: string;
  adminFullName: string;
  adminEmail: string;
}

export interface SignUpAdminResult {
  needsConfirmation: boolean;
  alreadyRegistered: boolean;
}

const ALREADY_REGISTERED_CODES = ['user_already_exists', 'email_exists'];
const SETUP_CONFIRM_PATH = '/setup';

/**
 * Wraps the first-run setup calls: status, begin, admin sign-up, sign-in, and completion.
 */
@Injectable({
  providedIn: 'root'
})
export class SetupService {
  // Only a true result is cached. A false result or an error is always read again.
  private setupCompleted = false;

  constructor(private supabase: SupabaseService) {}

  /**
   * Reads Setup Status from the database. Returns the cached value once it is true.
   * @throws the Supabase error when the status cannot be read
   */
  async getStatus(): Promise<boolean> {
    if (this.setupCompleted) {
      return true;
    }
    const { data, error } = await this.supabase.rpc('get_setup_status');
    if (error) {
      throw error;
    }
    const completed = data === true;
    if (completed) {
      this.setupCompleted = true;
    }
    return completed;
  }

  /**
   * Checks the Setup Code and stores the Pending Setup in the database.
   * @throws the Supabase error when the database rejects the request
   */
  async beginSetup(request: BeginSetupRequest): Promise<void> {
    const { error } = await this.supabase.rpc('begin_setup', {
      p_setup_code: request.setupCode,
      p_company_name: request.companyName,
      p_admin_fullname: request.adminFullName,
      p_admin_email: request.adminEmail
    });
    if (error) {
      throw error;
    }
  }

  /**
   * Creates the admin account in Supabase Auth. The confirmation link returns to `${APP_BASE_URL}/setup`.
   * @throws when APP_BASE_URL is empty, or when Supabase Auth returns an error other than "already registered"
   */
  async signUpAdmin(email: string, password: string): Promise<SignUpAdminResult> {
    if (!environment.APP_BASE_URL) {
      throw new Error('App base URL is not configured');
    }
    const { data, error } = await this.supabase.client.auth.signUp({
      email,
      password,
      options: {
        emailRedirectTo: `${environment.APP_BASE_URL}${SETUP_CONFIRM_PATH}`
      }
    });
    if (error) {
      if (ALREADY_REGISTERED_CODES.includes(error.code)) {
        return { needsConfirmation: false, alreadyRegistered: true };
      }
      throw error;
    }
    // Supabase returns a user with no identities when the email is already registered.
    const alreadyRegistered = data.user?.identities?.length === 0;
    return {
      needsConfirmation: data.session === null,
      alreadyRegistered
    };
  }

  /**
   * Signs in the admin on the confirmation link when no session exists.
   * @throws the Supabase error when the sign-in fails
   */
  async signInAdmin(email: string, password: string): Promise<void> {
    const { error } = await this.supabase.signIn(email, password);
    if (error) {
      throw error;
    }
  }

  /**
   * Creates the admin user row and role link for the signed-in session.
   * @throws the Supabase error when the database rejects the request
   */
  async completeSetup(): Promise<void> {
    const { error } = await this.supabase.rpc('complete_setup');
    if (error) {
      throw error;
    }
  }

  /**
   * Records locally that setup has completed, so later checks skip the database.
   */
  markCompleted(): void {
    this.setupCompleted = true;
  }
}
