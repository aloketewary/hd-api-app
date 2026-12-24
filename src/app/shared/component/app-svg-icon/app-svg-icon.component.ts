import { ChangeDetectionStrategy, Component, Input } from '@angular/core';

const CUSTOM_ICON_FILES: Record<string, string> = {
  'school-logo': 'assets/icons/logo/school-logo.svg',
  'delete-alert': 'assets/icons/custom/delete-alert.svg',
  'upload-alert': 'assets/icons/custom/upload-alert.svg',
  'check-lock': 'assets/icons/custom/check-lock.svg',
  'calendar-alert': 'assets/icons/custom/calendar.svg',
  'auth-error-alert': 'assets/icons/custom/auth-error-alert.svg',
  'books-alert': 'assets/icons/custom/books-alert.svg',
  'auth-access-alert': 'assets/icons/custom/auth-access-alert.svg',
  'settings': 'assets/icons/custom/settings.svg'
};

@Component({
  selector: 'app-svg-icon',
  templateUrl: './app-svg-icon.component.html',
  styleUrls: ['./app-svg-icon.component.scss'],
  changeDetection: ChangeDetectionStrategy.Eager,
  standalone: false
})
export class AppSvgIconComponent {
  @Input({ required: true }) name!: string;

  get customSrc(): string | null {
    return CUSTOM_ICON_FILES[this.name] ?? null;
  }

  get spriteHref(): string {
    return `assets/icons/mdi.svg#${this.name}`;
  }
}
