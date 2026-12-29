import { Injectable } from '@angular/core';
import { from, Observable } from 'rxjs';
import { map } from 'rxjs/operators';
import { SupabaseService } from 'src/app/shared/service/supabase/supabase.service';
import { throwOnError } from 'src/app/shared/service/supabase/supabase.util';
import { AppConfigModel } from '../models/app-config.model';

/** One row of the `configs` table. */
interface ConfigRow {
  id: string;
  key: string;
  value: any;
  used_for: string;
  is_active: boolean;
  created_by: string;
  created_date: string;
  modified_by: string;
  modified_date: string;
}

@Injectable({
  providedIn: 'root'
})
export class ConfigService {

  constructor(private supabase: SupabaseService) { }

  getConfigList<T>(usedFor: string): Observable<T[]> {
    return from(
      this.supabase.from('configs').select('*').eq('used_for', usedFor)
    ).pipe(
      map(result => (throwOnError(result) as ConfigRow[]).map(toConfigModel) as unknown as T[])
    );
  }

  addNewConfig<T>(config: AppConfigModel): Observable<boolean> {
    return from(
      this.supabase.from('configs').insert({
        key: config.key,
        value: config.value,
        is_active: config.isActive,
        used_for: config.usedFor,
        created_date: new Date().toISOString(),
      })
    ).pipe(
      map(result => {
        throwOnError(result);
        return true;
      })
    );
  }

  deleteConfig<T>(config: AppConfigModel): Observable<boolean> {
    return from(
      this.supabase.from('configs').delete().eq('id', config.id)
    ).pipe(
      map(result => {
        throwOnError(result);
        return true;
      })
    );
  }

  updateConfig<T>(configId: string, config: AppConfigModel): Observable<T | null> {
    return from(
      this.supabase.from('configs')
        .update({
          key: config.key,
          value: config.value,
          is_active: config.isActive,
          used_for: config.usedFor,
          modified_date: new Date().toISOString(),
        })
        .eq('id', configId)
        .select()
        .single()
    ).pipe(
      map(result => toConfigModel(throwOnError(result) as ConfigRow) as unknown as T)
    );
  }
}

function toConfigModel(row: ConfigRow): AppConfigModel {
  return Object.assign(new AppConfigModel(), {
    id: row.id,
    key: row.key,
    value: row.value,
    usedFor: row.used_for,
    isActive: row.is_active,
  });
}
