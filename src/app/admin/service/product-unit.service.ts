import { Injectable } from '@angular/core';
import { from, Observable } from 'rxjs';
import { map } from 'rxjs/operators';
import { SupabaseService } from 'src/app/shared/service/supabase/supabase.service';
import { throwOnError } from 'src/app/shared/service/supabase/supabase.util';
import { ProductUnit } from '../models/product-unit';

/** One row of the `product_unit` table. */
interface ProductUnitRow {
  id: string;
  name: string;
  unit: string;
  multiple: number;
  multiple_with: string;
  read_only: boolean;
  is_active: boolean;
}

@Injectable({
  providedIn: 'root'
})
export class ProductUnitService {

  constructor(private supabase: SupabaseService) { }

  getProductUnitList<T>(): Observable<T[]> {
    return from(
      this.supabase.from('product_unit').select('*')
    ).pipe(
      map(result => (throwOnError(result) as ProductUnitRow[]).map(toProductUnit) as unknown as T[])
    );
  }

  addNewProductUnit<T>(unit: ProductUnit): Observable<boolean> {
    return from(
      this.supabase.from('product_unit').insert({
        name: unit.name,
        unit: unit.unit,
        multiple: unit.multiple,
        multiple_with: unit.multipleWith,
        read_only: unit.readOnly,
        is_active: unit.isActive,
        created_date: new Date().toISOString(),
      })
    ).pipe(
      map(result => {
        throwOnError(result);
        return true;
      })
    );
  }

  deleteProductUnit<T>(unit: ProductUnit): Observable<boolean> {
    return from(
      this.supabase.from('product_unit').delete().eq('id', unit.id)
    ).pipe(
      map(result => {
        throwOnError(result);
        return true;
      })
    );
  }

  updateProductUnit<T>(unitId: string, unit: ProductUnit): Observable<T | null> {
    return from(
      this.supabase.from('product_unit')
        .update({
          name: unit.name,
          unit: unit.unit,
          multiple: unit.multiple,
          multiple_with: unit.multipleWith,
          read_only: unit.readOnly,
          is_active: unit.isActive,
          modified_date: new Date().toISOString(),
        })
        .eq('id', unitId)
        .select()
        .single()
    ).pipe(
      map(result => toProductUnit(throwOnError(result) as ProductUnitRow) as unknown as T)
    );
  }
}

function toProductUnit(row: ProductUnitRow): ProductUnit {
  return Object.assign(new ProductUnit(), {
    id: row.id,
    name: row.name,
    unit: row.unit,
    multiple: row.multiple,
    multipleWith: row.multiple_with,
    readOnly: row.read_only,
    isActive: row.is_active,
  });
}
