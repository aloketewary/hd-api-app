import { Injectable, inject } from '@angular/core';
import { SupabaseService } from '../../../core/supabase.service';

export interface PermissionInfo {
  code: string;
  group: string;
  description: string;
}

export interface RoleRow {
  id: string;
  name: string;
  description: string;
  isSystem: boolean;
  permissions: string[];
  /** The largest discount, in percent of an item's price, a person with this role may give on a bill. */
  maxDiscountPct: number;
}

/**
 * Roles of the signed-in user's workspace. A role is a name plus a set of permissions from a fixed catalog.
 * Row level security decides who may change what: only roles.manage, never the locked Admin role,
 * and nobody can add a permission they do not hold themselves.
 */
@Injectable({ providedIn: 'root' })
export class RolesService {
  private readonly supabase = inject(SupabaseService);

  async permissions(): Promise<PermissionInfo[]> {
    const { data, error } = await this.supabase
      .from('permissions')
      .select('code, group_name, description')
      .order('sort_order', { ascending: true });
    if (error) {
      throw error;
    }
    return (data ?? []).map(row => ({ code: row.code, group: row.group_name, description: row.description }));
  }

  async list(): Promise<RoleRow[]> {
    const [roles, grants] = await Promise.all([
      this.supabase
        .from('roles')
        .select('id, name, description, is_system, max_discount_pct')
        .order('is_system', { ascending: false })
        .order('name', { ascending: true }),
      this.supabase.from('role_permissions').select('role_id, permission_code')
    ]);
    if (roles.error) {
      throw roles.error;
    }
    if (grants.error) {
      throw grants.error;
    }
    const byRole = new Map<string, string[]>();
    for (const grant of grants.data ?? []) {
      byRole.set(grant.role_id, [...(byRole.get(grant.role_id) ?? []), grant.permission_code]);
    }
    return (roles.data ?? []).map(row => ({
      id: row.id,
      name: row.name,
      description: row.description,
      isSystem: row.is_system,
      permissions: (byRole.get(row.id) ?? []).sort(),
      maxDiscountPct: Number(row.max_discount_pct ?? 0)
    }));
  }

  /**
   * Creates a role (roleId null) or updates one, with its permissions, in one step. A discount limit, when given, is
   * saved right after. The role keeps its old limit (0 for a new role, which allows no discount) if that second step fails.
   * @throws an Error whose message is a plain sentence, such as 'A role called "Cashier" already exists.'
   */
  async save(roleId: string | null, name: string, description: string, permissions: string[], maxDiscountPct: number | null = null): Promise<void> {
    const { data, error } = await this.supabase.rpc('save_role', {
      p_role_id: roleId,
      p_name: name,
      p_description: description,
      p_permissions: permissions
    });
    if (error) {
      throw error;
    }
    if (maxDiscountPct !== null) {
      const limit = await this.supabase.rpc('set_role_max_discount', { p_role_id: roleId ?? String(data), p_pct: maxDiscountPct });
      if (limit.error) {
        throw limit.error;
      }
    }
  }

  async remove(roleId: string): Promise<void> {
    const { data, error } = await this.supabase.from('roles').delete().eq('id', roleId).select('id');
    if (error) {
      throw error;
    }
    if (!data || data.length === 0) {
      throw new Error('This role cannot be deleted.');
    }
  }
}

/**
 * User-facing text for a failed role change. The save function raises plain sentences, which are shown as they are.
 */
export function roleErrorMessage(error: unknown): string {
  const message = String((error as { message?: unknown } | null)?.message ?? '');
  const code = (error as { code?: unknown } | null)?.code;
  if (code === '23503' || /violates foreign key/i.test(message)) {
    return 'This role is still given to people. Move them to another role first.';
  }
  if (code === 'P0001' && message) {
    return message;
  }
  if (message === 'This role cannot be deleted.') {
    return message;
  }
  return 'The role could not be saved. Try again.';
}
