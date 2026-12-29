import { Injectable } from '@angular/core';
import { SupabaseService } from '../../shared/service/supabase/supabase.service';

export interface PlatformTenant {
  id: string;
  slug: string;
  name: string;
  status: 'active' | 'suspended';
  createdAt: string;
  adminEmail: string | null;
  userCount: number;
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
      throw new Error(await functionErrorMessage(error));
    }
  }
}

/**
 * The Edge Function replies with { error: "..." } on failure. Supabase wraps that response in the error's context.
 */
export async function functionErrorMessage(error: unknown): Promise<string> {
  const fallback = 'The workspace could not be created. Try again.';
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
