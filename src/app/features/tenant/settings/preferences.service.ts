import { Injectable, inject } from '@angular/core';
import { SupabaseService } from '../../../core/supabase.service';
import { TenantService } from '../../../core/tenant/tenant.service';

const USED_FOR = 'PREFERENCE';

/**
 * Workspace preferences: display formats, the details printed on bills, and defaults. They are PREFERENCE rows of configs,
 * which the whole workspace can read and only people with settings.manage can change. The database checks the values of
 * the keys the Settings page uses.
 */
@Injectable({ providedIn: 'root' })
export class PreferencesService {
  private readonly supabase = inject(SupabaseService);
  private readonly tenants = inject(TenantService);

  /** The preferences of the open workspace, as the app loaded them. */
  current(): Record<string, string> {
    return this.tenants.current()?.preferences ?? {};
  }

  /**
   * Saves several preferences. An empty value removes the row, so the default shows again. Reads the workspace afterwards,
   * which applies the new formats to the page that is open.
   * @throws the Supabase error, whose message is a sentence for a refused value
   */
  async save(values: Record<string, string>): Promise<void> {
    const tenantId = this.tenants.current()?.id;
    if (!tenantId) {
      throw new Error('No workspace is open.');
    }
    const keep = Object.entries(values).filter(([, value]) => value.trim() !== '');
    const drop = Object.entries(values).filter(([, value]) => value.trim() === '').map(([key]) => key);
    if (keep.length > 0) {
      const { error } = await this.supabase
        .from('configs')
        .upsert(
          keep.map(([key, value]) => ({ tenant_id: tenantId, used_for: USED_FOR, key, value: value.trim(), is_active: true })),
          { onConflict: 'tenant_id,used_for,key' }
        );
      if (error) {
        throw error;
      }
    }
    if (drop.length > 0) {
      const { error } = await this.supabase.from('configs').delete().eq('used_for', USED_FOR).in('key', drop);
      if (error) {
        throw error;
      }
    }
    await this.tenants.refreshCurrent();
  }
}

/** User-facing text for a failed preferences save. */
export function preferencesErrorMessage(error: unknown): string {
  const code = (error as { code?: unknown } | null)?.code;
  const message = String((error as { message?: unknown } | null)?.message ?? '');
  if (code === '42501' || /row-level security/i.test(message)) {
    return 'You are not allowed to change the settings.';
  }
  if (code === '23514') {
    return 'One of the values is not allowed. Check the fields and try again.';
  }
  return 'The settings could not be saved. Try again.';
}
