import { AppConfig } from '../../model/app-config';
import { Injectable } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { environment } from 'src/environments/environment';

@Injectable({
  providedIn: 'root'
})
export class ConfigLoaderService {

  private config: AppConfig;
  // Bundled values before any tenant override, so switching tenants never keeps the previous tenant's keys.
  private baseConfig: AppConfig = new AppConfig();

  constructor(private http: HttpClient) {
    this.config = new AppConfig();
  }

  public getConfigData(): AppConfig {
    return this.config;
  }

  /**
   * Replaces the active config values with the bundled ones plus the tenant overrides.
   * The config object keeps its identity, because components hold a reference to it.
   */
  public applyOverrides(overrides: Record<string, any> | null | undefined): void {
    Object.keys(this.config).forEach(key => delete this.config[key]);
    Object.assign(this.config, this.baseConfig, overrides ?? {});
  }

  /**
   * Loads the app settings from the bundled JSON file. The Spring backend is no longer used.
   */
  load(): Promise<any> {
    console.log(`getting config data`);
    const promise = this.http.get<AppConfig>(environment.CONFIG_LOCATION)
      .toPromise()
      .then((settings: AppConfig) => {
        this.config = settings;
        this.baseConfig = { ...settings };
        return settings;
      }).catch(this.handleError());
    return promise;
  }

  private handleError(data?: any) {
    return (error: any) => {
      console.log(error);
    };
  }
}
