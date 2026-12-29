import { Injectable, inject } from '@angular/core';
import { SupabaseService } from '../../../core/supabase.service';

export interface UnitRow {
  id: string;
  name: string;
  symbol: string;
  /** The unit's name in the shop's own language, such as the local word for dozen. */
  localName: string | null;
  baseUnitId: string | null;
  factor: number | null;
}

export interface SaveUnitRequest {
  name: string;
  symbol: string;
  localName: string | null;
  baseUnitId: string | null;
  factor: number | null;
}

/**
 * Units of measure of the workspace. Read with products.view, changed with products.manage (row level security).
 */
@Injectable({ providedIn: 'root' })
export class UnitsService {
  private readonly supabase = inject(SupabaseService);

  async list(): Promise<UnitRow[]> {
    const { data, error } = await this.supabase
      .from('product_units')
      .select('id, name, symbol, local_name, base_unit_id, factor')
      .order('name', { ascending: true });
    if (error) {
      throw error;
    }
    return (data ?? []).map(row => ({
      id: row.id,
      name: row.name,
      symbol: row.symbol,
      localName: row.local_name ?? null,
      baseUnitId: row.base_unit_id,
      factor: row.factor === null ? null : Number(row.factor)
    }));
  }

  async create(request: SaveUnitRequest): Promise<void> {
    const { error } = await this.supabase.from('product_units').insert(this.toRow(request));
    if (error) {
      throw error;
    }
  }

  async update(unitId: string, request: SaveUnitRequest): Promise<void> {
    const { data, error } = await this.supabase.from('product_units').update(this.toRow(request)).eq('id', unitId).select('id');
    if (error) {
      throw error;
    }
    if (!data || data.length === 0) {
      throw new Error('You cannot change this unit.');
    }
  }

  async remove(unitId: string): Promise<void> {
    const { data, error } = await this.supabase.from('product_units').delete().eq('id', unitId).select('id');
    if (error) {
      throw error;
    }
    if (!data || data.length === 0) {
      throw new Error('You cannot delete this unit.');
    }
  }

  private toRow(request: SaveUnitRequest) {
    return {
      name: request.name,
      symbol: request.symbol,
      local_name: request.localName,
      base_unit_id: request.baseUnitId,
      factor: request.baseUnitId ? request.factor : null
    };
  }
}

/**
 * User-facing text for a failed unit change.
 */
export function unitErrorMessage(error: unknown): string {
  const code = (error as { code?: unknown } | null)?.code;
  const message = String((error as { message?: unknown } | null)?.message ?? '');
  if (code === '23505') {
    return 'A unit with this symbol already exists.';
  }
  if (code === '23503') {
    return 'This unit is used by products or by another unit. Change those first.';
  }
  if (code === '23514') {
    return 'Give a base unit and a factor above zero, or leave both empty.';
  }
  if (code === '42501') {
    return 'You are not allowed to change units.';
  }
  if (message.startsWith('You cannot')) {
    return message;
  }
  return 'The unit could not be saved. Try again.';
}
