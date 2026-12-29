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
  /** True when the person may use every location, including ones added later. */
  allLocations: boolean;
  /** The locations they may use when allLocations is false. */
  locationIds: string[];
}

export interface CreateUserRequest {
  email: string;
  fullName: string;
  roleId: string;
  /** Leave both out to give the person the inviter's own locations. */
  allLocations?: boolean;
  locationIds?: string[];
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
      .select('id, email, full_name, role_id, enabled, created_at, all_locations')
      .order('created_at', { ascending: true });
    if (error) {
      throw error;
    }
    const links = await this.supabase.from('user_locations').select('user_id, location_id');
    if (links.error) {
      throw links.error;
    }
    const byUser = new Map<string, string[]>();
    for (const link of links.data ?? []) {
      byUser.set(link.user_id, [...(byUser.get(link.user_id) ?? []), link.location_id]);
    }
    return (data ?? []).map(row => ({
      id: row.id,
      email: row.email,
      fullName: row.full_name,
      roleId: row.role_id,
      enabled: row.enabled,
      createdAt: row.created_at,
      allLocations: row.all_locations !== false,
      locationIds: byUser.get(row.id) ?? []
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

  /**
   * Sets which locations a person may use. Goes through set_user_locations, which checks that the caller may change this
   * person and may grant these locations.
   * @throws the database error, whose message is a sentence to show
   */
  async setLocations(userId: string, allLocations: boolean, locationIds: string[]): Promise<void> {
    const { error } = await this.supabase.rpc('set_user_locations', {
      p_user_id: userId,
      p_all_locations: allLocations,
      p_location_ids: allLocations ? null : locationIds
    });
    if (error) {
      throw error;
    }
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

/** The sentences the database gives for a refused location change, which are meant to be shown as they are. */
const LOCATION_SENTENCES = [
  'You can only give access to locations you have.',
  'You can only change people whose role has no more access than yours.',
  'You cannot change your own locations.',
  'That user no longer exists.',
  'Choose at least one location, or give access to all locations.',
  'That location is not in this workspace.'
];
/**
 * User-facing text for a failed location change.
 */
export function locationErrorMessage(error: unknown): string {
  const message = String((error as { message?: unknown } | null)?.message ?? '');
  return LOCATION_SENTENCES.find(sentence => message.includes(sentence)) ?? 'The locations could not be saved. Try again.';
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
