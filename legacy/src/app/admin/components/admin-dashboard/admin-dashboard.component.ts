import { DashboardStatusData } from '../../models/dashboard-status-data';
import { BreakpointObserver } from '@angular/cdk/layout';
import { Component, OnDestroy, OnInit, Inject, ChangeDetectionStrategy } from '@angular/core';
import { MOBILE_MAX_WIDTH_QUERY } from '../../../shared/util/breakpoints';
import { SnackBarService } from '../../../shared/service/common/snack-bar/snack-bar.service';
import { L10nTranslationService, L10N_LOCALE, L10nLocale } from 'angular-l10n';
import { Subscription } from 'rxjs';
import { filter, map } from 'rxjs/operators';

import { BaseComponent } from '../../../shared/class/base-component';
import { LoggerService } from '../../../shared/service/log/logger.service';
import { DataHandlerService } from '../../../shared/service/handler/data-handler.service';
import { animate, state, style, transition, trigger } from '@angular/animations';
import { DashboardCardData } from '../../models/dashboard-card-data';
import { Router } from '@angular/router';
import { CdkDragDrop, moveItemInArray } from '@angular/cdk/drag-drop';
import { DashboardService } from '../../service/dashboard.service';
import { AdminDashboardService } from '../../service/admin-dashboard.service';
import { TenantService } from 'src/app/shared/service/tenant/tenant.service';

@Component({
    selector: 'app-admin-dashboard',
    templateUrl: './admin-dashboard.component.html',
    styleUrls: ['./admin-dashboard.component.scss'],
    animations: [
        trigger('flipState', [
            state('active', style({
                transform: 'rotateY(179.9deg)'
            })),
            state('inactive', style({
                transform: 'rotateY(0)'
            })),
            transition('active => inactive', animate('500ms ease-out')),
            transition('inactive => active', animate('500ms ease-in'))
        ])
    ],
    changeDetection: ChangeDetectionStrategy.Eager,
    standalone: false
})
export class AdminDashboardComponent extends BaseComponent implements OnInit, OnDestroy {

  isOpened = false;
  public currentMode: 'rail' | 'over' | 'side' | 'push';
  public isMobileView: boolean;
  watcher: Subscription;
  rootLogoUrl: any;
  userProfile: any;
  dashboardDataList: Array<DashboardCardData>;
  public dashboardData: DashboardStatusData;
  constructor(
    protected snackBar: SnackBarService,
    protected logger: LoggerService,
    protected translation: L10nTranslationService,
    public breakpointObserver: BreakpointObserver,
    public media: BreakpointObserver,
    public dataHandler: DataHandlerService,
    @Inject(L10N_LOCALE) public locale: L10nLocale,
    private router: Router,
    private dashboardService: AdminDashboardService,
    private tenants: TenantService,
  ) {
    super('AdminDashboardComponent', snackBar, logger, translation);
    this.currentMode = 'side';
    this.dashboardDataList = new Array<DashboardCardData>(0);
  }

  ngOnInit(): void {
    this.isMobileView = this.media.isMatched(MOBILE_MAX_WIDTH_QUERY);
    this.watcher = this.media.observe(MOBILE_MAX_WIDTH_QUERY).subscribe(state => {
      this.isMobileView = state.matches;
    });
    this.generateDashBoardCard();
    this.fetchDashboardData();
  }

  ngOnDestroy(): void {
    this.watcher.unsubscribe();

  }

  fetchDashboardData(): void {
    this.dashboardService.getDashboardInfo<DashboardStatusData>().subscribe(value => {
      if (value != null) {
        this.dashboardData = value;
      }
    });
  }

  generateDashBoardCard(): void {
    if (localStorage.getItem('SCHOOL_DASHBOARD_ORDER_LIST')) {
      this.dashboardDataList = JSON.parse(localStorage.getItem('SCHOOL_DASHBOARD_ORDER_LIST'));
    } else {
      this.dashboardDataList.push(
        DashboardCardData.build()
          .withIsEnable(false)
          .withId(0)
          .withImageUrl('discuss_teacher_icon.png')
          .withIcon('')
          .withProcessName('DISCUS_WITH_PARENT')
          .withName('DASHBOARD.DISCUS_WITH_PARENT')
          .withLink(null)
          .withFlip('inactive')
          // tslint:disable-next-line:max-line-length
          .withInfo('No Info available.')
        ,
        DashboardCardData.build()
          .withIsEnable(true)
          .withId(5)
          .withImageUrl('settings.png')
          .withIcon('')
          .withProcessName('CONFIG')
          .withName('DASHBOARD.CONFIG')
          .withLink(`/admin/config`)
          .withFlip('inactive')
          // tslint:disable-next-line:max-line-length
          .withInfo('All the configuration information you can found here.')
        ,
        DashboardCardData.build()
          .withIsEnable(true)
          .withId(6)
          .withImageUrl('brand-identity.png')
          .withIcon('')
          .withProcessName('PRODUCT')
          .withName('DASHBOARD.PRODUCT')
          .withLink(`/admin/price-list`)
          .withFlip('inactive')
          // tslint:disable-next-line:max-line-length
          .withInfo('No Info available.')
        ,
        DashboardCardData.build()
          .withIsEnable(true)
          .withId(6)
          .withImageUrl('money.png')
          .withIcon('')
          .withProcessName('PRICELIST')
          .withName('DASHBOARD.PRICELIST')
          .withLink(`/admin/price-list`)
          .withFlip('inactive')
          // tslint:disable-next-line:max-line-length
          .withInfo('No Info available.')
      );
    }
  }

  toggleFlip(dbObj: DashboardCardData): void {
    this.dashboardDataList[this.dashboardDataList.indexOf(dbObj)].flip =
      (this.dashboardDataList[this.dashboardDataList.indexOf(dbObj)].flip === 'inactive') ? 'active' : 'inactive';
  }

  redirectTo(dashboardObj: any): void {
    if (dashboardObj.link) {
      this.router.navigate([this.tenants.link(dashboardObj.link)]);
    }
  }

  drop(event: CdkDragDrop<DashboardCardData[]>): void {
    moveItemInArray(this.dashboardDataList, event.previousIndex, event.currentIndex);
    localStorage.setItem('SCHOOL_DASHBOARD_ORDER_LIST', JSON.stringify(this.dashboardDataList));
  }

  getImgUrl(imageUrl: string): string {
    return `../assets/images/${imageUrl}`;
  }

  getTheDataToBeShown(data: any): string {
    if (data === 'CONFIG') {
      data = `${this.dashboardData ? this.dashboardData.CONFIG : '--'} Configs`;
    } else if (data === 'PRODUCT') {
      data = `${this.dashboardData ? this.dashboardData.PRODUCT : '--' } Products`;
    } else if (data === 'TEACHER') {
      // data = this.dashboardData.teacherCount || data;
    } else if (data === 'STAFF') {
      // data = this.dashboardData.staffCount || data;
    } else {
      data = this.translation.translate('DASHBOARD.' + data);
    }
    return data;
  }
}
