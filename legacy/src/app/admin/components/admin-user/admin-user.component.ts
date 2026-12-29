import { Component, Inject, Input, OnInit, ChangeDetectionStrategy } from '@angular/core';
import { UntypedFormGroup, UntypedFormBuilder, UntypedFormControl, Validators } from '@angular/forms';
import { DynamicDialogRef } from '@openng/optimus-ui/dynamicdialog';
import { L10nTranslationService, L10N_LOCALE, L10nLocale } from 'angular-l10n';
import { BaseComponent } from 'src/app/shared/class/base-component';
import { AppConfig } from 'src/app/shared/model/app-config';
import { UserProfile } from 'src/app/shared/model/user-profile';
import { SnackBarService } from 'src/app/shared/service/common/snack-bar/snack-bar.service';
import { DataHandlerService } from 'src/app/shared/service/handler/data-handler.service';
import { ConfigLoaderService } from 'src/app/shared/service/loader/config-loader.service';
import { LoggerService } from 'src/app/shared/service/log/logger.service';
import { Location } from '@angular/common';

@Component({
    selector: 'app-admin-user',
    templateUrl: './admin-user.component.html',
    styleUrls: ['./admin-user.component.scss'],
    changeDetection: ChangeDetectionStrategy.Eager,
    standalone: false
})
export class AdminUserComponent extends BaseComponent implements OnInit {
  config: AppConfig;
  userForm: UntypedFormGroup;
  @Input() userModel: UserProfile;
  @Input() isEditMode: boolean;
  constructor(
    protected snackBar: SnackBarService,
    protected logger: LoggerService,
    protected translation: L10nTranslationService,
    @Inject(L10N_LOCALE) public locale: L10nLocale,
    configLoader: ConfigLoaderService,
    private formBuilder: UntypedFormBuilder,
    public dataHandler: DataHandlerService,
    private location: Location,
    public dialogRef: DynamicDialogRef
  ) {
    super('AdminUserComponent', snackBar, logger, translation);
    this.config = configLoader.getConfigData();
    this.userModel = new UserProfile();
  }


  ngOnInit(): void {
    this.createForm();
  }

  createForm(): void {
    this.userForm = this.formBuilder.group({
      password: new UntypedFormControl('', Validators.compose([Validators.required])),
      email: new UntypedFormControl(this.userModel.email, Validators.compose([Validators.required])),
      roles: new UntypedFormControl(this.userModel.roles, Validators.compose([Validators.required])),
    });
  }


  submitHandler() {

  }

  selectedConfig(list) {

  }

}
