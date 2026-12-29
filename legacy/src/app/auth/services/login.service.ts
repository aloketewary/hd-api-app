import { Injectable } from '@angular/core';
import { BehaviorSubject, from, Observable } from 'rxjs';
import { LoginResponse } from 'src/app/shared/model/user-profile';
import { AuthService, TenantMismatchError } from 'src/app/shared/service/auth/auth.service';
import { SupabaseService } from 'src/app/shared/service/supabase/supabase.service';
import { LoginRequest } from '../models/login-request';

@Injectable({
  providedIn: 'root'
})
export class LoginService {
  private _isLogin: BehaviorSubject<boolean>;

  constructor(
    private supabase: SupabaseService,
    private auth: AuthService
  ) {
    this._isLogin = new BehaviorSubject<boolean>(null);
  }

  public get isLogin(): BehaviorSubject<boolean> {
    return this._isLogin;
  }

  public set isLogin(value: BehaviorSubject<boolean>) {
    this._isLogin = value;
  }

  /**
   * Signs in with Supabase Auth. The username field carries the email address.
   */
  signin<T>(bodyData: LoginRequest): Observable<T> {
    return from(this.signInAndLoadRoles(bodyData)) as unknown as Observable<T>;
  }

  private async signInAndLoadRoles(bodyData: LoginRequest): Promise<LoginResponse> {
    const { data, error } = await this.supabase.signIn(bodyData.username, bodyData.password);
    if (error) {
      throw error;
    }
    let login: LoginResponse;
    try {
      login = await this.auth.toLoginResponse(data.session);
    } catch (loginError) {
      if (loginError instanceof TenantMismatchError) {
        await this.supabase.signOut();
      }
      throw loginError;
    }
    this.auth.setLoginResponse(login);
    return login;
  }
}
