import { Injectable, inject } from '@angular/core';
import { SupabaseService } from '../../../core/supabase.service';
import { databaseErrorMessage } from '../../../core/database-error';

export interface BillingSettings {
  gstin: string;
  /** 1 to 12. The financial year starts on the first day of this month. */
  fyStartMonth: number;
  timezone: string;
  /** Sales wanted each month, or null for none. */
  monthlySalesTarget: number | null;
}

/** The GST number, financial year start and time zone of the workspace. Read and changed with settings.manage. */
@Injectable({ providedIn: 'root' })
export class BillingSettingsService {
  private readonly supabase = inject(SupabaseService);

  async load(): Promise<BillingSettings> {
    const { data, error } = await this.supabase.rpc('get_billing_settings');
    if (error) {
      throw error;
    }
    const row = (Array.isArray(data) ? data[0] : data) ?? {};
    return { gstin: row.gstin ?? '', fyStartMonth: Number(row.fy_start_month ?? 4), timezone: row.timezone ?? 'Asia/Kolkata',
      monthlySalesTarget: row.monthly_sales_target === null || row.monthly_sales_target === undefined ? null : Number(row.monthly_sales_target) };
  }

  /**
   * Saves only the fields given. The database function takes every field, so the rest are read fresh first. Two tabs of the
   * Settings page can then save in turn without one writing back what the other has just changed.
   */
  async savePartial(changes: Partial<BillingSettings>): Promise<BillingSettings> {
    const next = { ...(await this.load()), ...changes };
    await this.save(next);
    return next;
  }

  async save(settings: BillingSettings): Promise<void> {
    const { error } = await this.supabase.rpc('save_billing_settings', {
      p_gstin: settings.gstin,
      p_fy_start_month: settings.fyStartMonth,
      p_timezone: settings.timezone,
      p_monthly_sales_target: settings.monthlySalesTarget
    });
    if (error) {
      throw error;
    }
  }
}

/** The database's own sentences (plain exceptions, code P0001) are shown as they are. */
export function billingSettingsErrorMessage(error: unknown): string {
  const code = (error as { code?: unknown } | null)?.code;
  const message = String((error as { message?: unknown } | null)?.message ?? '');
  if (code === 'P0001' && message) {
    return message;
  }
  return databaseErrorMessage(error) ?? 'The settings could not be saved. Try again.';
}

export const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

const FALLBACK_ZONES = ['Asia/Kolkata', 'Asia/Dubai', 'Asia/Kathmandu', 'Asia/Dhaka', 'Asia/Colombo', 'Asia/Singapore', 'Europe/London', 'America/New_York'];

/** Time zone names the browser knows, for the suggestions list. The database checks the name again when it is saved. */
export function timeZoneNames(): string[] {
  const supported = (Intl as unknown as { supportedValuesOf?: (key: string) => string[] }).supportedValuesOf;
  const names = typeof supported === 'function' ? supported('timeZone') : FALLBACK_ZONES;
  return names.includes('UTC') ? names : [...names, 'UTC'];
}
