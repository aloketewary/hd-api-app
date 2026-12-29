import { Injectable } from '@angular/core';
import { environment } from 'src/environments/environment';
import { passwordLinkError } from '../../core/auth/password-link';
import { functionErrorMessage } from '../../core/function-error';
import { SupabaseService } from '../../core/supabase.service';

export interface PlatformTenant {
  id: string;
  slug: string;
  name: string;
  status: 'active' | 'suspended';
  createdAt: string;
  adminEmail: string | null;
  userCount: number;
}

export type SubscriptionStatus = 'trialing' | 'active' | 'past_due' | 'canceled';

export const SUBSCRIPTION_STATUSES: readonly SubscriptionStatus[] = ['trialing', 'active', 'past_due', 'canceled'];

export interface PlatformPlan {
  code: string;
  name: string;
  /** Null means unlimited. */
  maxUsers: number | null;
  isActive: boolean;
  subscriberCount: number;
}

export interface PlatformSubscription {
  slug: string;
  name: string;
  tenantStatus: 'active' | 'suspended';
  planCode: string;
  planName: string;
  maxUsers: number | null;
  userCount: number;
  status: SubscriptionStatus;
  trialEndsAt: string | null;
  currentPeriodEnd: string | null;
  notes: string | null;
  updatedAt: string;
}

export interface SubscriptionUpdate {
  planCode: string;
  status: SubscriptionStatus;
  trialEndsAt: string | null;
  currentPeriodEnd: string | null;
  notes: string | null;
}

export interface PlatformAdmin {
  userId: string;
  email: string;
  isSuper: boolean;
  isYou: boolean;
  createdAt: string;
  addedByEmail: string | null;
  /** Null until the invited person has signed in once. */
  lastSignInAt: string | null;
}

export interface CreateTenantRequest {
  name: string;
  slug: string;
  adminEmail: string;
  adminFullName: string;
}

/**
 * Calls behind the platform (super admin) pages. Every call is checked again in the database:
 * the platform_* functions and the create-tenant Edge Function refuse anyone not in public.platform_admins.
 */
@Injectable({
  providedIn: 'root'
})
export class PlatformService {
  constructor(private supabase: SupabaseService) {}

  /**
   * True when a session exists and its user is a platform admin.
   */
  async isPlatformAdmin(): Promise<boolean> {
    const { data: sessionData } = await this.supabase.getSession();
    if (!sessionData.session) {
      return false;
    }
    const { data, error } = await this.supabase.rpc('is_platform_admin');
    if (error) {
      throw error;
    }
    return data === true;
  }

  /**
   * Signs in and keeps the session only for a platform admin.
   * @throws an Error with a user-facing message when the credentials or the access are wrong
   */
  async signIn(email: string, password: string): Promise<void> {
    const { error } = await this.supabase.signIn(email, password);
    if (error) {
      throw error;
    }
    if (!(await this.isPlatformAdmin())) {
      await this.supabase.signOut();
      throw new Error('This account is not a platform admin.');
    }
  }

  /**
   * Emails a link to /platform/set-password, for a forgotten password or an invitation that expired.
   * Succeeds for unknown emails too, so the caller must not say whether the email has an account.
   * @throws an Error with a sentence to show when the request is refused or fails
   */
  async sendPasswordLink(email: string): Promise<void> {
    const { error } = await this.supabase.sendPasswordReset(email, `${environment.APP_BASE_URL}/platform/set-password`);
    if (error) {
      throw passwordLinkError(error);
    }
  }

  async signOut(): Promise<void> {
    const { error } = await this.supabase.signOut();
    if (error) {
      throw error;
    }
  }

  async listTenants(): Promise<PlatformTenant[]> {
    const { data, error } = await this.supabase.rpc('platform_list_tenants');
    if (error) {
      throw error;
    }
    return ((data ?? []) as any[]).map(row => ({
      id: row.id,
      slug: row.slug,
      name: row.name,
      status: row.status === 'suspended' ? 'suspended' : 'active',
      createdAt: row.created_at,
      adminEmail: row.admin_email ?? null,
      userCount: Number(row.user_count ?? 0)
    }));
  }

  async setStatus(slug: string, status: 'active' | 'suspended'): Promise<void> {
    const { error } = await this.supabase.rpc('platform_set_tenant_status', { p_slug: slug, p_status: status });
    if (error) {
      throw error;
    }
  }

  /**
   * Creates the workspace and invites its admin, through the create-tenant Edge Function.
   * @throws an Error carrying the function's message, such as "That workspace address is already used."
   */
  async createTenant(request: CreateTenantRequest): Promise<void> {
    const { error } = await this.supabase.client.functions.invoke('create-tenant', { body: request });
    if (error) {
      throw new Error(await functionErrorMessage(error, 'The workspace could not be created. Try again.'));
    }
  }

  async listPlans(): Promise<PlatformPlan[]> {
    const { data, error } = await this.supabase.rpc('platform_list_plans');
    if (error) {
      throw error;
    }
    return ((data ?? []) as any[]).map(row => ({
      code: row.code,
      name: row.name,
      maxUsers: row.max_users === null || row.max_users === undefined ? null : Number(row.max_users),
      isActive: row.is_active === true,
      subscriberCount: Number(row.subscriber_count ?? 0)
    }));
  }

  async listSubscriptions(): Promise<PlatformSubscription[]> {
    const { data, error } = await this.supabase.rpc('platform_list_subscriptions');
    if (error) {
      throw error;
    }
    return ((data ?? []) as any[]).map(row => ({
      slug: row.slug,
      name: row.name,
      tenantStatus: row.tenant_status === 'suspended' ? 'suspended' : 'active',
      planCode: row.plan_code,
      planName: row.plan_name,
      maxUsers: row.max_users === null || row.max_users === undefined ? null : Number(row.max_users),
      userCount: Number(row.user_count ?? 0),
      status: (SUBSCRIPTION_STATUSES as readonly string[]).includes(row.status) ? row.status : 'trialing',
      trialEndsAt: row.trial_ends_at ?? null,
      currentPeriodEnd: row.current_period_end ?? null,
      notes: row.notes ?? null,
      updatedAt: row.updated_at
    }));
  }

  async setSubscription(slug: string, update: SubscriptionUpdate): Promise<void> {
    const { error } = await this.supabase.rpc('platform_set_subscription', {
      p_slug: slug,
      p_plan_code: update.planCode,
      p_status: update.status,
      p_trial_ends_at: update.trialEndsAt,
      p_current_period_end: update.currentPeriodEnd,
      p_notes: update.notes
    });
    if (error) {
      throw error;
    }
  }

  async listAdmins(): Promise<PlatformAdmin[]> {
    const { data, error } = await this.supabase.rpc('platform_list_admins');
    if (error) {
      throw error;
    }
    return ((data ?? []) as any[]).map(row => ({
      userId: row.user_id,
      email: row.email ?? '',
      isSuper: row.is_super === true,
      isYou: row.is_you === true,
      createdAt: row.created_at,
      addedByEmail: row.added_by_email ?? null,
      lastSignInAt: row.last_sign_in_at ?? null
    }));
  }

  async setAdminSuper(userId: string, isSuper: boolean): Promise<void> {
    const { error } = await this.supabase.rpc('platform_set_admin_super', { p_user_id: userId, p_super: isSuper });
    if (error) {
      throw error;
    }
  }

  /** Removes platform access only. The person's sign-in account stays. */
  async removeAdmin(userId: string): Promise<void> {
    const { error } = await this.supabase.rpc('platform_remove_admin', { p_user_id: userId });
    if (error) {
      throw error;
    }
  }

  /**
   * Invites a new platform admin by email, through the create-platform-admin Edge Function. Super admins only.
   * @throws an Error carrying the function's message, such as "That email already belongs to an account."
   */
  async createAdmin(email: string, isSuper: boolean): Promise<void> {
    const { error } = await this.supabase.client.functions.invoke('create-platform-admin', { body: { email, isSuper } });
    if (error) {
      throw new Error(await functionErrorMessage(error, 'The platform admin could not be added. Try again.'));
    }
  }
}
