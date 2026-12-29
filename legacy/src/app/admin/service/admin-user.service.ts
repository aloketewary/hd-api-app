import { Injectable } from '@angular/core';
import { from, Observable } from 'rxjs';
import { map } from 'rxjs/operators';
import { PageableResponse } from 'src/app/shared/model/pageable-response';
import { UserProfile } from 'src/app/shared/model/user-profile';
import { SupabaseService } from 'src/app/shared/service/supabase/supabase.service';
import { firstOf, pageRange, throwOnError } from 'src/app/shared/service/supabase/supabase.util';

interface RoleRef {
  id: string;
  name: string;
}

/**
 * One row of the `users` table with its roles. The password column is never selected.
 */
interface UserRow {
  id: string;
  email: string;
  fullname: string;
  enabled: boolean;
  user_roles: Array<{ roles: RoleRef | RoleRef[] | null }>;
}

@Injectable({
  providedIn: 'root'
})
export class AdminUserService {

  constructor(private supabase: SupabaseService) { }

  /**
   * @param params `page` (0-based) and `size` for the page to load
   */
  getUsersList<T>(params: {}): Observable<PageableResponse<T>> {
    const { page = 0, size = 10 } = params as { page?: number; size?: number };
    const { start, end } = pageRange(page, size);
    return from(
      this.supabase.from('users')
        .select('id, email, fullname, enabled, user_roles(roles(id, name))', { count: 'exact' })
        .order('id', { ascending: true })
        .range(start, end)
    ).pipe(
      map(result => {
        const rows = (throwOnError(result) ?? []) as unknown as UserRow[];
        const totalElements = result.count ?? 0;
        return {
          content: rows.map(toUserProfile) as unknown as T[],
          totalElements,
          totalPages: Math.ceil(totalElements / size),
          number: page,
          size,
        } as unknown as PageableResponse<T>;
      })
    );
  }
}

function toUserProfile(row: UserRow): UserProfile {
  return Object.assign(new UserProfile(), {
    id: row.id,
    email: row.email,
    fullname: row.fullname,
    enabled: row.enabled,
    roles: (row.user_roles ?? [])
      .map(link => firstOf(link.roles))
      .filter((role): role is RoleRef => !!role)
      .map(role => ({ id: role.id, name: role.name })),
  });
}
