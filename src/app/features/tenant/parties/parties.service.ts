import { Injectable, inject } from '@angular/core';
import { SupabaseService } from '../../../core/supabase.service';
import { databaseErrorMessage } from '../../../core/database-error';

export type PartyKindFilter = 'all' | 'customer' | 'contractor' | 'supplier';

export interface PartyRow {
  id: string;
  name: string;
  phone: string;
  email: string;
  gstin: string;
  address: string;
  city: string;
  notes: string;
  isCustomer: boolean;
  isContractor: boolean;
  isSupplier: boolean;
  isActive: boolean;
}

export interface SavePartyRequest {
  name: string;
  phone: string;
  email: string;
  gstin: string;
  address: string;
  city: string;
  notes: string;
  isCustomer: boolean;
  isContractor: boolean;
  isSupplier: boolean;
  isActive: boolean;
}

export interface PartyFilter {
  search: string;
  kind: PartyKindFilter;
  includeInactive: boolean;
  limit: number;
  offset: number;
}

export interface PartyPage {
  rows: PartyRow[];
  total: number;
}

/**
 * Customers, contractors and suppliers of the workspace. The database functions check who may read and write, and
 * validate the text, so a failed save comes back with a sentence meant for the person.
 */
@Injectable({ providedIn: 'root' })
export class PartiesService {
  private readonly supabase = inject(SupabaseService);

  async list(filter: PartyFilter): Promise<PartyPage> {
    const { data, error } = await this.supabase.rpc('list_parties', {
      p_search: filter.search,
      p_kind: filter.kind,
      p_include_inactive: filter.includeInactive,
      p_limit: filter.limit,
      p_offset: filter.offset
    });
    if (error) {
      throw error;
    }
    const rows = (data ?? []) as any[];
    return {
      rows: rows.map(row => ({
        id: row.id,
        name: row.name,
        phone: row.phone ?? '',
        email: row.email ?? '',
        gstin: row.gstin ?? '',
        address: row.address ?? '',
        city: row.city ?? '',
        notes: row.notes ?? '',
        isCustomer: row.is_customer === true,
        isContractor: row.is_contractor === true,
        isSupplier: row.is_supplier === true,
        isActive: row.is_active === true
      })),
      total: rows.length > 0 ? Number(rows[0].total_count) : 0
    };
  }

  /** Adds a party, or changes one when `partyId` is given. Returns the party's id. */
  async save(partyId: string | null, request: SavePartyRequest): Promise<string> {
    const { data, error } = await this.supabase.rpc('save_party', {
      p_party_id: partyId,
      p_name: request.name,
      p_phone: request.phone,
      p_email: request.email,
      p_gstin: request.gstin,
      p_address: request.address,
      p_city: request.city,
      p_notes: request.notes,
      p_is_customer: request.isCustomer,
      p_is_contractor: request.isContractor,
      p_is_supplier: request.isSupplier,
      p_is_active: request.isActive
    });
    if (error) {
      throw error;
    }
    return String(data);
  }
}

/** The database's own sentences (plain exceptions, code P0001) are shown as they are. */
export function partyErrorMessage(error: unknown, fallback = 'The contact could not be saved. Try again.'): string {
  const code = (error as { code?: unknown } | null)?.code;
  const message = String((error as { message?: unknown } | null)?.message ?? '');
  if (code === 'P0001' && message) {
    return message;
  }
  if (code === '42501' || /row-level security/i.test(message)) {
    return 'You are not allowed to change contacts.';
  }
  return databaseErrorMessage(error) ?? fallback;
}
