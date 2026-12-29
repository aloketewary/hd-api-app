import { Injectable, inject } from '@angular/core';
import { SupabaseService } from '../../../../core/supabase.service';

/** Actions of the Stock tab of Settings that change stock rows, not preferences. */
@Injectable({ providedIn: 'root' })
export class StockRulesService {
  private readonly supabase = inject(SupabaseService);

  /**
   * Gives the saved default reorder level to every stock row that has no level yet.
   * @returns how many rows changed
   * @throws the database error, whose message is a sentence to show
   */
  async applyDefaultReorderLevel(): Promise<number> {
    const { data, error } = await this.supabase.rpc('apply_default_reorder_level');
    if (error) {
      throw error;
    }
    return Number(data ?? 0);
  }
}
