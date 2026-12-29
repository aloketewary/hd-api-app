import { HttpClient } from '@angular/common/http';
import { Injectable } from '@angular/core';
import { SnackBarService } from '../common/snack-bar/snack-bar.service';
import { Router } from '@angular/router';
import { WebStorageService } from '../web-storage/web-storage.service';
import { UserProfile } from '../../model/user-profile';
import { EncryptDecryptService } from '../encrypt/encrypt-decrypt.service';
import { AbstractHttpService } from '../http/abstract-http.service';
import { LoggerService } from '../log/logger.service';
import { SupabaseService } from '../supabase/supabase.service';
import { TenantService } from '../tenant/tenant.service';

@Injectable({
  providedIn: 'root'
})
export class StorageService extends AbstractHttpService {

  constructor(
    public logger: LoggerService,
    public http: HttpClient,
    public snackBar: SnackBarService,
    private router: Router,
    private webStorage: WebStorageService,
    private encryptDecryptService: EncryptDecryptService,
    private supabase: SupabaseService,
    private tenants: TenantService) {
    super('StorageService', http, snackBar, logger);
    this.startListen();
  }

  getLocalData<T>(param: any): T {
    // return this.encryptDecryptService.decryptData<T>(this.webStorage.getLocal(param));
    return this.webStorage.getLocal(param);
  }

  async setLocalData(key: string, param: any): Promise<any> {
    this.logger.debug(this.className, `Set Localstorage Data for ${key}`);
    this.webStorage.setLocal(key, param);//this.encryptDecryptService.encryptData(param));
  }

  getSessionData<T>(param: any): T {
    return this.encryptDecryptService.decryptData<T>(this.webStorage.getSession(param));
  }

  setSessionData(key: string, param: any): void {
    this.webStorage.setSession(key, this.encryptDecryptService.encryptData(param));
  }

  getCookieData<T>(param: any): T {
    this.logger.debug(this.className, `getCookieData() Data`);
    const data: T = this.encryptDecryptService.decryptData<T>(this.webStorage.getCookie(param));
    return data;
  }

  async setCookieData(key: string, param: any, expiredTime?: Date): Promise<any> {
    this.webStorage.setCookie(key, await this.encryptDecryptService.encryptData(param), expiredTime);
  }

  remove(key: string): void {
    this.webStorage.removeCookie(key);
  }

  getUserID(): string {
    return this.getCookieData('USER_DATA_KEY') ? this.getCookieData('USER_DATA_KEY')['userId'] : null;
  }

  getUserData<T>(): T {
    const userData = this.getLocalData<UserProfile>('environment.USER_DATA_KEY');
    if (!userData) {
      return userData as unknown as T;
    }
    return null;
  }

  startListen() {
    this.supabase.onAuthStateChange((event) => {
      // The platform pages manage their own sign-out, and have no tenant login to return to.
      if (event === 'SIGNED_OUT' && !this.router.url.startsWith('/platform')) {
        this.router.navigateByUrl(this.tenants.link('/auth/login'));
      }
    });
  }

  // getLoginType<T>(): T {
  //   const loginAs = this.getLocalData<string>(environment.LOGIN_AS_KEY);
  //   if (!isNullOrUndefined(loginAs)) {
  //     return loginAs as unknown as T;
  //   }
  //   return;
  // }
}
