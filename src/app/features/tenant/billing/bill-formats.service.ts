import { Injectable, inject } from '@angular/core';
import { SupabaseService } from '../../../core/supabase.service';
import { ResolvedFormats, resolveFormats } from './bill-formats';
/** The formats a location stores, as ids. Use `resolveFormats` to turn them into formats. */
export interface LocationFormats {
  id: string;
  name: string;
  isActive: boolean;
  formatIds: string[];
  defaultId: string;
}
/**
 * Which bill formats each location offers. Reads the locations table, which row level security limits to the locations the
 * person may use. Writing goes through a database function that needs settings.manage.
 */
@Injectable({ providedIn: 'root' })
export class BillFormatsService {
  private readonly supabase = inject(SupabaseService);
  async list(): Promise<LocationFormats[]> {
    const { data, error } = await this.supabase
      .from('locations')
      .select('id, name, is_active, bill_formats, default_bill_format')
      .order('is_active', { ascending: false })
      .order('name', { ascending: true });
    if (error) {
      throw error;
    }
    return (data ?? []).map(row => ({
      id: row.id,
      name: row.name,
      isActive: row.is_active === true,
      formatIds: Array.isArray(row.bill_formats) ? row.bill_formats : [],
      defaultId: row.default_bill_format ?? ''
    }));
  }
  /** What one location offers. A location that cannot be read offers the A4 invoice only. */
  async forLocation(locationId: string): Promise<ResolvedFormats> {
    const { data, error } = await this.supabase
      .from('locations')
      .select('bill_formats, default_bill_format')
      .eq('id', locationId)
      .maybeSingle();
    if (error) {
      throw error;
    }
    return resolveFormats(data?.bill_formats, data?.default_bill_format);
  }
  async save(locationId: string, formatIds: string[], defaultId: string): Promise<void> {
    const { error } = await this.supabase.rpc('set_location_bill_formats', {
      p_location_id: locationId,
      p_formats: formatIds,
      p_default: defaultId
    });
    if (error) {
      throw error;
    }
  }
}
