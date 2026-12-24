import { Injectable } from '@angular/core';
import { BreakpointObserver } from '@angular/cdk/layout';
import { MOBILE_MAX_WIDTH_QUERY } from 'src/app/shared/util/breakpoints';
import { HttpClient } from '@angular/common/http';
import { LoggerService } from '../../log/logger.service';
import { Observable } from 'rxjs';
import { CommonConfirmDialogComponent } from '../../../component/common-confirm-dialog/common-confirm-dialog.component';
import { AppDialogService } from './app-dialog.service';
import { SnackBarService } from '../snack-bar/snack-bar.service';

@Injectable({
  providedIn: 'root'
})
export class CommonDialogService {
  isAlertOpen: boolean;
  isNormalAlert: boolean;
  constructor(
    private dialog: AppDialogService,
    private mediaObserver: BreakpointObserver,
    public snackBar: SnackBarService,
    public http: HttpClient,
    public logger: LoggerService) {
    // super('DialogService', http, snackbar, logger);
  }

  /*
  * Themes are : info / success/ warning / error
  */
  public confirm(
    title: string,
    message?: string,
    svgIconName?: string,
    okButtonName?: string,
    cancelButtonName?: string,
    theme?: 'info' | 'success' | 'warning' | 'error',
  ): Observable<boolean> {
    const dialogRef = this.dialog.open(CommonConfirmDialogComponent, {
      disableClose: true,
      inputValues: {
        title,
        message: message || '',
        svgIconName: svgIconName || '',
        okButton: okButtonName || 'OK_BUTTON',
        cancelButton: cancelButtonName || 'CANCEL_BUTTON',
        ...(theme ? { theme: theme || 'info', isThemeAvailable: true } : {})
      }
    });
    return dialogRef.afterClosed();
  }

  public alert(
    title: string, message?: string, svgIconName?: string,
    okButtonName?: string): Observable<boolean> {
    this.isAlertOpen = true;
    const dialogRef = this.dialog.open(CommonConfirmDialogComponent, {
      disableClose: true,
      inputValues: {
        title,
        message: message || '',
        svgIconName: svgIconName || '',
        okButton: okButtonName || 'OK',
        isAlert: true
      }
    });
    return dialogRef.afterClosed();
  }

  public authErrorAlert(
    title: string, message?: string, svgIconName?: string,
    okButtonName?: string, cancelButtonName?: string): Observable<boolean> {
    const dialogRef = this.dialog.open(CommonConfirmDialogComponent, {
      disableClose: true,
      inputValues: {
        isAlert: this.isNormalAlert,
        title,
        message: message || '',
        svgIconName: svgIconName || '',
        okButton: okButtonName || 'OK',
        cancelButton: cancelButtonName || 'CANCEL',
        isAccessEnabled: true
      }
    });
    return dialogRef.afterClosed();
  }
}
