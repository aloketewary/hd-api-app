import { Injectable } from '@angular/core';
import { Router } from '@angular/router';
import { Session } from '@supabase/supabase-js';
import { defer, from, Observable } from 'rxjs';
import { map, take } from 'rxjs/operators';
import { LoginResponse } from '../../model/user-profile';
import { SupabaseService } from '../supabase/supabase.service';
import { TenantService } from '../tenant/tenant.service';
import { firstOf } from '../supabase/supabase.util';

const ADMIN_ROLE = 'ROLE_ADMIN';

/**
 * The signed-in account belongs to another tenant than the one in the URL, or to none.
 */
export class TenantMismatchError extends Error {
  constructor() {
    super('This account does not belong to this workspace.');
    this.name = 'TenantMismatchError';
  }
}

type UserRoleRow = { roles: { name: string } | Array<{ name: string }> | null };

@Injectable({
  providedIn: 'root'
})
export class AuthService {
  // Synchronous cache for getToken() and isAdmin(). Guards call load() so it is filled before first render.
  private loginResponse: LoginResponse = null;
  private loading: Promise<LoginResponse> = null;

  constructor(
    private supabase: SupabaseService,
    private router: Router,
    private tenants: TenantService
  ) {
    this.supabase.onAuthStateChange((event, session) => {
      if (event === 'SIGNED_OUT') {
        this.clear();
      } else if (event === 'TOKEN_REFRESHED' && this.loginResponse && session) {
        this.loginResponse = { ...this.loginResponse, accessToken: session.access_token };
      }
    });
  }

  /**
   * Reads the stored Supabase session and loads its roles once.
   * @returns the login data, or null when no user is signed in
   */
  load(): Promise<LoginResponse> {
    if (!this.loading) {
      this.loading = this.readSession();
    }
    return this.loading;
  }

  /**
   * Caches the login data produced by a successful sign-in.
   */
  setLoginResponse(login: LoginResponse): void {
    this.loginResponse = login;
    this.loading = Promise.resolve(login);
  }

  /**
   * Maps a Supabase session to the LoginResponse shape used by the app.
   * @throws TenantMismatchError when the account is not a member of the active tenant
   */
  async toLoginResponse(session: Session): Promise<LoginResponse> {
    await this.assertTenantMember(session.user.id);
    return {
      accessToken: session.access_token,
      tokenType: 'Bearer',
      email: session.user.email,
      id: session.user.id,
      roles: await this.fetchRoles(session.user.id),
    };
  }

  /**
   * Role names for a user, from the user_roles join table and the roles table.
   */
  async fetchRoles(userId: string): Promise<string[]> {
    const { data, error } = await this.supabase
      .from('user_roles')
      .select('roles(name)')
      .eq('user_id', userId);
    if (error) {
      throw error;
    }
    return ((data ?? []) as unknown as UserRoleRow[])
      .map(row => firstOf(row.roles)?.name)
      .filter((name): name is string => !!name);
  }

  /**
   * Log out the user, clear the cached login data and go to the login page.
   */
  public logout(): void {
    this.clear();
    this.supabase.signOut();
    this.router.navigate([this.tenants.link('/auth/login')]);
  }

  /**
   * Check for isLoggedIn
   * @returns Observable<boolean> check for loggedin
   */
  public isLoggedIn(): Observable<boolean> {
    return defer(() => from(this.supabase.getSession())).pipe(
      map(({ data }) => !!data.session),
      take(1)
    );
  }

  /**
   * @returns the current Supabase access token, or null when signed out
   */
  public getAuthKey(): Observable<string> {
    return from(this.supabase.getSession()).pipe(
      map(({ data }) => data.session?.access_token ?? null)
    );
  }

  /**
   * Login data cached from the last sign-in or session load.
   */
  public getToken(): LoginResponse {
    return this.loginResponse;
  }

  /**
   * Uses the cached roles. Call load() first where the value must be current.
   */
  public isAdmin(): boolean {
    return !!this.loginResponse?.roles?.includes(ADMIN_ROLE);
  }

  private async readSession(): Promise<LoginResponse> {
    const { data } = await this.supabase.getSession();
    if (!data.session) {
      return null;
    }
    try {
      this.loginResponse = await this.toLoginResponse(data.session);
    } catch (error) {
      this.loginResponse = null;
      if (error instanceof TenantMismatchError) {
        // One browser holds one Supabase session. A session of another tenant counts as signed out here.
        await this.supabase.signOut();
      }
    }
    return this.loginResponse;
  }

  /**
   * Row level security shows a user only the rows of its own tenant, so the users row it can read
   * names its tenant. That must be the tenant in the URL.
   */
  private async assertTenantMember(userId: string): Promise<void> {
    const { data, error } = await this.supabase
      .from('users')
      .select('tenant_id')
      .eq('id', userId)
      .maybeSingle();
    if (error) {
      throw error;
    }
    const active = this.tenants.current?.id;
    if (!data || !active || data.tenant_id !== active) {
      throw new TenantMismatchError();
    }
  }

  private clear(): void {
    this.loginResponse = null;
    this.loading = null;
  }
}
