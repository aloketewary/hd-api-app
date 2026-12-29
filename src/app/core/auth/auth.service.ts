import { Injectable, computed, inject, signal } from '@angular/core';
import { environment } from 'src/environments/environment';
import { SupabaseService } from '../supabase.service';
import { LocationContext } from '../tenant/location-context.service';
import { TenantService } from '../tenant/tenant.service';
import { passwordLinkError } from './password-link';

/**
 * The signed-in person, as the tenant sees them.
 */
export interface Profile {
  id: string;
  email: string;
  fullName: string;
  roleId: string;
  roleName: string;
  tenantId: string;
  /** Permission codes of the user's role, such as products.manage. */
  permissions: string[];
}

/**
 * The signed-in account belongs to another workspace than the one in the URL, or to none, or is disabled.
 */
export class TenantMismatchError extends Error {
  constructor() {
    super('This account does not belong to this workspace.');
    this.name = 'TenantMismatchError';
  }
}

/**
 * Sign-in state for tenant pages. A session counts only when its users row belongs to the tenant in the URL:
 * row level security shows a user only the rows of its own enabled tenant, so the profile it can read names that tenant.
 * What a user may do comes from the permissions of their role, which the workspace admin edits.
 */
@Injectable({ providedIn: 'root' })
export class AuthService {
  private readonly supabase = inject(SupabaseService);
  private readonly tenants = inject(TenantService);
  private readonly locations = inject(LocationContext);

  readonly profile = signal<Profile | null>(null);
  readonly permissions = computed(() => new Set(this.profile()?.permissions ?? []));
  private loading: Promise<Profile | null> | null = null;

  constructor() {
    this.supabase.onAuthStateChange(event => {
      if (event === 'SIGNED_OUT') {
        this.clear();
      }
    });
  }

  /**
   * True when the signed-in user's role carries the permission.
   */
  can(permission: string): boolean {
    return this.permissions().has(permission);
  }

  /**
   * Reads the stored Supabase session once and loads the profile.
   * @returns the profile, or null when nobody is signed in to this workspace
   */
  load(): Promise<Profile | null> {
    if (!this.loading) {
      this.loading = this.readSession();
    }
    return this.loading;
  }

  /**
   * Signs in with email and password.
   * @throws the Supabase error for wrong credentials, or TenantMismatchError when the account is not a member of this workspace
   */
  async signIn(email: string, password: string): Promise<Profile> {
    const { data, error } = await this.supabase.signIn(email, password);
    if (error) {
      throw error;
    }
    try {
      const profile = await this.readProfile(data.user.id);
      this.profile.set(profile);
      this.loading = Promise.resolve(profile);
      return profile;
    } catch (profileError) {
      if (profileError instanceof TenantMismatchError) {
        await this.supabase.signOut();
      }
      throw profileError;
    }
  }

  /**
   * Emails the person a link to this workspace's set-password page. The same link serves a forgotten password
   * and an invitation that expired, because opening it confirms the email and signs the person in.
   * Supabase answers the same for emails it does not know, so the caller must not say whether the email exists.
   * @throws an Error with a sentence to show when the request is refused or fails
   */
  async sendPasswordLink(email: string): Promise<void> {
    const slug = this.tenants.current()?.slug;
    if (!slug) {
      throw new Error('Open your workspace address first, then ask for a new link.');
    }
    const { error } = await this.supabase.sendPasswordReset(email, `${environment.APP_BASE_URL}/${slug}/setup/set-password`);
    if (error) {
      throw passwordLinkError(error);
    }
  }

  /**
   * Saves the signed-in person's own name. Goes through update_my_profile because the users table refuses edits to your own row.
   * @throws the database error, whose message is a sentence to show
   */
  async updateFullName(fullName: string): Promise<void> {
    const { error } = await this.supabase.rpc('update_my_profile', { p_full_name: fullName });
    if (error) {
      throw error;
    }
    const saved = fullName.trim();
    this.profile.update(profile => (profile ? { ...profile, fullName: saved } : profile));
  }
  /**
   * Changes the password after checking the current one, so a borrowed open session cannot lock the owner out.
   * @throws an Error with a sentence to show
   */
  async changePassword(currentPassword: string, newPassword: string): Promise<void> {
    const email = this.profile()?.email;
    if (!email) {
      throw new Error('Sign in again to change your password.');
    }
    const check = await this.supabase.signIn(email, currentPassword);
    if (check.error) {
      throw check.error.status === 400 ? new Error('Your current password is not right.') : check.error;
    }
    const { error } = await this.supabase.updatePassword(newPassword);
    if (error) {
      throw error;
    }
  }
  async signOut(): Promise<void> {
    await this.supabase.signOut();
    this.clear();
  }

  private async readSession(): Promise<Profile | null> {
    const { data } = await this.supabase.getSession();
    if (!data.session) {
      return null;
    }
    try {
      const profile = await this.readProfile(data.session.user.id);
      this.profile.set(profile);
      return profile;
    } catch (error) {
      this.profile.set(null);
      if (error instanceof TenantMismatchError) {
        // One browser holds one Supabase session. A session of another workspace counts as signed out here.
        await this.supabase.signOut();
      } else {
        console.error('Could not load the profile.', error);
      }
      return null;
    }
  }

  private async readProfile(userId: string): Promise<Profile> {
    const { data, error } = await this.supabase.rpc('my_profile');
    if (error) {
      throw error;
    }
    const active = this.tenants.current()?.id;
    if (!data || data.id !== userId || !active || data.tenantId !== active) {
      throw new TenantMismatchError();
    }
    return {
      id: data.id,
      email: data.email,
      fullName: data.fullName,
      roleId: data.roleId,
      roleName: data.roleName,
      tenantId: data.tenantId,
      permissions: Array.isArray(data.permissions) ? data.permissions : []
    };
  }

  private clear(): void {
    this.profile.set(null);
    this.locations.reset();
    this.loading = null;
  }
}
