import { Injectable, inject } from '@angular/core';
import { functionErrorMessage } from '../../../core/function-error';
import { SupabaseService } from '../../../core/supabase.service';

export interface RoleOption {
  id: string;
  name: string;
  description: string;
  isSystem: boolean;
}

export interface TenantUser {
  id: string;
  email: string;
  fullName: string;
  roleId: string;
  enabled: boolean;
  createdAt: string;
}

export interface CreateUserRequest {
  email: string;
  fullName: string;
  roleId: string;
}

/** Thrown when a change matched no row: the database hides users the caller may not change. */
export const NOT_ALLOWED = 'NOT_ALLOWED';

/**
 * People of the signed-in user's workspace. Row level security decides who can see and change whom.
 * Creating a user goes through the create-user Edge Function, because it also creates the sign-in account.
 */
@Injectable({ providedIn: 'root' })
export class UsersService {
  private readonly supabase = inject(SupabaseService);

  async list(): Promise<TenantUser[]> {
    const { data, error } = await this.supabase
      .from('users')
      .select('id, email, full_name, role_id, enabled, created_at')
      .order('created_at', { ascending: true });
    if (error) {
      throw error;
    }
    return (data ?? []).map(row => ({
      id: row.id,
      email: row.email,
      fullName: row.full_name,
      roleId: row.role_id,
      enabled: row.enabled,
      createdAt: row.created_at
    }));
  }

  /**
   * Every role of the workspace, the locked Admin role first.
   */
  async roles(): Promise<RoleOption[]> {
    const { data, error } = await this.supabase
      .from('roles')
      .select('id, name, description, is_system')
      .order('is_system', { ascending: false })
      .order('name', { ascending: true });
    if (error) {
      throw error;
    }
    return (data ?? []).map(row => ({
      id: row.id,
      name: row.name,
      description: row.description,
      isSystem: row.is_system
    }));
  }

  /**
   * Creates the user and emails an invitation.
   * @throws an Error carrying the function's message, such as "That email already belongs to an account."
   */
  async create(request: CreateUserRequest): Promise<void> {
    const { error } = await this.supabase.client.functions.invoke('create-user', { body: request });
    if (error) {
      throw new Error(await functionErrorMessage(error, 'The user could not be created. Try again.'));
    }
  }

  async setRole(userId: string, roleId: string): Promise<void> {
    await this.update(userId, { role_id: roleId });
  }

  async setEnabled(userId: string, enabled: boolean): Promise<void> {
    await this.update(userId, { enabled });
  }

  private async update(userId: string, changes: Record<string, unknown>): Promise<void> {
    const { data, error } = await this.supabase.from('users').update(changes).eq('id', userId).select('id');
    if (error) {
      throw error;
    }
    if (!data || data.length === 0) {
      throw new Error(NOT_ALLOWED);
    }
  }
}

/**
 * User-facing text for a failed role or status change.
 */
export function changeErrorMessage(error: unknown): string {
  const message = String((error as { message?: unknown } | null)?.message ?? '');
  const code = (error as { code?: unknown } | null)?.code;
  if (/change this admin/i.test(message)) {
    return 'Change this admin\'s role first (give them a lower role or hand the Admin role to someone else). Then you can disable them.';
  }
  if (/at least one enabled admin/i.test(message)) {
    return 'Every workspace needs at least one enabled admin.';
  }
  if (message === NOT_ALLOWED) {
    return 'You cannot change this user. They may have more access than you, or this may be your own account.';
  }
  if (code === '42501' || /row-level security/i.test(message)) {
    return 'You can only give a role that has no more access than your own.';
  }
  return 'The change could not be saved. Try again.';
}
