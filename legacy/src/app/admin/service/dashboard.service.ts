import { Injectable } from '@angular/core';
import { from, Observable } from 'rxjs';
import { map } from 'rxjs/operators';
import { SupabaseService } from 'src/app/shared/service/supabase/supabase.service';

@Injectable({
  providedIn: 'root'
})
export class DashboardService {

  constructor(private supabase: SupabaseService) { }

  /**
   * Row counts for each table, run in parallel.
   * CONFIG and PRODUCT are the keys the admin dashboard reads.
   */
  getDashboardInfo<T>(): Observable<T> {
    const countRows = (table: string) =>
      this.supabase.from(table).select('*', { count: 'exact', head: true });
    return from(Promise.all([
      countRows('configs'),
      countRows('products'),
      countRows('users'),
      countRows('product_unit'),
    ])).pipe(
      map(([configs, products, users, units]) => {
        const count = (result: { count: number | null; error: { message: string } | null }) => {
          if (result.error) {
            throw result.error;
          }
          return result.count ?? 0;
        };
        return {
          CONFIG: count(configs),
          PRODUCT: count(products),
          USER: count(users),
          PRODUCT_UNIT: count(units),
        } as unknown as T;
      })
    );
  }
}
