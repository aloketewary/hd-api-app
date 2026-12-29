import { Component, OnInit, OnDestroy, Inject, ChangeDetectionStrategy } from '@angular/core';
import { Subscription } from 'rxjs';
import { SnackBarService } from '../../../shared/service/common/snack-bar/snack-bar.service';
import { LoggerService } from '../../../shared/service/log/logger.service';
import { L10nTranslationService, L10nLocale, L10N_LOCALE, L10N_CONFIG, L10nConfig } from 'angular-l10n';
import { MenuItem } from '@openng/optimus-ui/api';
import { BreakpointObserver } from '@angular/cdk/layout';
import { MOBILE_MAX_WIDTH_QUERY } from '../../../shared/util/breakpoints';
import { DataHandlerService } from '../../../shared/service/handler/data-handler.service';
import { BaseComponent } from '../../../shared/class/base-component';
import { filter, map } from 'rxjs/operators';
import { Router } from '@angular/router';
import { isNullOrUndefined, isEqualsIgnoreCase } from '../../../shared/util/app-util';
import { ConfigLoaderService } from 'src/app/shared/service/loader/config-loader.service';
import { AppConfig } from 'src/app/shared/model/app-config';
import { animate, state, style, transition, trigger } from '@angular/animations';
import { TenantService } from 'src/app/shared/service/tenant/tenant.service';

@Component({
    selector: 'app-admin-home',
    templateUrl: './admin-home.component.html',
    styleUrls: ['./admin-home.component.scss'],
    animations: [
        trigger('slideInOut', [
            state('in', style({
                transform: 'translate3d(0, 0, 0)'
            })),
            state('out', style({
                transform: 'translate3d(100%, 0, 0)'
            })),
            transition('in => out', animate('400ms ease-in-out')),
            transition('out => in', animate('400ms ease-in-out'))
        ]),
        trigger('detailExpand', [
            state('collapsed', style({ height: '0px', minHeight: '0', display: 'none' })),
            state('expanded', style({ height: '*' })),
            transition('expanded <=> collapsed', animate('225ms cubic-bezier(0.4, 0.0, 0.2, 1)')),
        ]),
    ],
    changeDetection: ChangeDetectionStrategy.Eager,
    standalone: false
})
export class AdminHomeComponent extends BaseComponent implements OnInit, OnDestroy {
  config: AppConfig;
  isOpened = false;
  public currentMode: 'rail' | 'over' | 'side' | 'push';
  public isMobileView: boolean;
  sidenavVisible = false;
  watcher: Subscription;
  rootLogoUrl: any;
  userProfile: any = {};
  schema = this.l10nConfig.schema;
  languageMenuItems: Array<MenuItem & { locale: L10nLocale }> = [];
  constructor(
    protected snackBar: SnackBarService,
    protected logger: LoggerService,
    protected translation: L10nTranslationService,
    public breakpointObserver: BreakpointObserver,
    public media: BreakpointObserver,
    public dataHandler: DataHandlerService,
    @Inject(L10N_LOCALE) public locale: L10nLocale,
    private router: Router,
    @Inject(L10N_CONFIG) private l10nConfig: L10nConfig,
    configLoader: ConfigLoaderService,
    public tenants: TenantService,
  ) {
    super('AdminDashboardComponent', snackBar, logger, translation);
    this.config = configLoader.getConfigData();
    this.currentMode = 'side';
    this.userProfile.userType = 'ADMIN';
  }

  ngOnInit(): void {
    this.isMobileView = this.media.isMatched(MOBILE_MAX_WIDTH_QUERY);
    this.sidenavVisible = !this.isMobileView;
    this.watcher = this.media.observe(MOBILE_MAX_WIDTH_QUERY).subscribe(state => {
      this.isMobileView = state.matches;
      this.sidenavVisible = !state.matches;
    });
    this.languageMenuItems = this.schema.map(trans => ({ label: trans.text, locale: trans.locale }));
  }

  ngOnDestroy(): void {
    this.watcher.unsubscribe();

  }

  routeIsActive(routePath: string): boolean {
    const mainUrl = this.router.url;
    return mainUrl.includes(routePath);
  }

  showHideNavMenu(link: any): void {
    this.dataHandler.sidenavMenu.forEach(indLink => {
      if (indLink.name !== link.name) {
        indLink.isShow = false;
      }
    });
    this.dataHandler.sidenavMenu[this.dataHandler.sidenavMenu.indexOf(link)].isShow =
      !this.dataHandler.sidenavMenu[this.dataHandler.sidenavMenu.indexOf(link)].isShow;
  }

  onLinkClick(): void {
    if (this.isMobileView) {
      this.sidenavVisible = false;
    }
  }

  checkUrlAccessibleOrNot(roleList: string[], loginType: 'teacherapp' | 'adminapp'): boolean {
    let rtrn = false;
    if (isNullOrUndefined(roleList)) {
      return true;
    }
    roleList.forEach((role: string) => {
      if (!rtrn) {
        rtrn = isEqualsIgnoreCase(this.config[role], this.userProfile?.userType);
      }
    });
    return rtrn && (loginType === this.dataHandler.loginAs);
  }

  gotoHome() {
    this.router.navigate([this.tenants.link('/home/dashboard')]);
  }
}
