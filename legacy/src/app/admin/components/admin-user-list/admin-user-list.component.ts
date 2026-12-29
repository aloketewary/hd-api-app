import { UserDatasource } from '../../datasource/user-datasource';
import { Component, OnInit, Inject, ChangeDetectorRef } from '@angular/core';
import { BaseComponent } from '../../../shared/class/base-component';
import { SnackBarService } from '../../../shared/service/common/snack-bar/snack-bar.service';
import { LoggerService } from '../../../shared/service/log/logger.service';
import { L10nTranslationService, L10nLocale, L10N_LOCALE } from 'angular-l10n';
import { ConfigLoaderService } from '../../../shared/service/loader/config-loader.service';
import { AppConfig } from '../../../shared/model/app-config';
import { AdminUserService } from '../../service/admin-user.service';
import { ChangeDetectionStrategy } from '@angular/core';
import { Roles, UserProfile } from 'src/app/shared/model/user-profile';
import { BreakpointObserver } from '@angular/cdk/layout';
import { MOBILE_MAX_WIDTH_QUERY } from '../../../shared/util/breakpoints';
import { AppDialogService } from '../../../shared/service/common/dialog/app-dialog.service';
import { AdminUserComponent } from '../admin-user/admin-user.component';

@Component({
    selector: 'app-admin-user-list',
    templateUrl: './admin-user-list.component.html',
    styleUrls: ['./admin-user-list.component.scss'],
    changeDetection: ChangeDetectionStrategy.OnPush,
    standalone: false
})
export class AdminUserListComponent extends BaseComponent implements OnInit {
  config: AppConfig;
  userDataSource: UserDatasource;
  isLoading: boolean;
  pageIndex: number = 0;
  pageSize: number = 10;
  userProfileList: Array<UserProfile>
  constructor(
    protected snackBar: SnackBarService,
    protected logger: LoggerService,
    protected translation: L10nTranslationService,
    @Inject(L10N_LOCALE) public locale: L10nLocale,
    configLoader: ConfigLoaderService,
    private userService: AdminUserService,
    private ref: ChangeDetectorRef,
    private dialog: AppDialogService,
    public media: BreakpointObserver,
  ) {
    super('AdminUserListComponent', snackBar, logger, translation);
    this.config = configLoader.getConfigData();
    this.userProfileList = new Array<UserProfile>();
    this.userDataSource = new UserDatasource(this.userService);
   }

  ngOnInit(): void {
    this.isLoading = true;
    this.userDataSource.loadUserProfile();
    this.isLoading = false;
    this.userDataSource.toList().subscribe(data => {
      this.ref.markForCheck()
      this.userProfileList = data
     }
   );
  }

  loadUserProfile() {
    this.userDataSource.loadUserProfile(this.pageIndex, this.pageSize);
  }

  toJoinString(value: Array<Roles>) {
    return value.map(it => it.name).join(', ')
  }

  manageUserDialog(user?: UserProfile) {
    let MAX_WIDTH = '80vw';
    let MIN_WIDTH = '60vw';
    let MAX_HEIGHT = 'auto';
    let MIN_HEIGHT = 'auto';
    if (this.media.isMatched(MOBILE_MAX_WIDTH_QUERY)) {
      MAX_WIDTH = '100vw';
      MIN_WIDTH = '100vw';
      MAX_HEIGHT = '100vh';
      MIN_HEIGHT = '100vh';
    }
    const dialogRef = this.dialog.open(AdminUserComponent, {
      disableClose: true,
      maxWidth: MAX_WIDTH,
      minHeight: MIN_HEIGHT,
      minWidth: MIN_WIDTH,
      maxHeight: MAX_HEIGHT,
      inputValues: {
        userModel: user ? user : new UserProfile(),
        isEditMode: user ? true : false
      }
    });
    dialogRef.afterClosed().subscribe((result: UserProfile) => {
      if (result) {
        this.showMessage(`${result.email} ${user ? 'Updated the User.' : 'Added to the User.'}`);
        this.logger.info(this.className, `${user ? 'Updated the User.' : 'Added to the User.'}`, result.email, ' success');
        window.location.reload();
      }
    });
  }
}
