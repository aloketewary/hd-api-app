import { Injectable, signal } from '@angular/core';
/**
 * The name of the record a detail page shows, such as a bill number, for the last step of the breadcrumb trail. A page
 * sets it once the record has loaded. The shell clears it whenever the person moves to another page.
 */
@Injectable({ providedIn: 'root' })
export class BreadcrumbService {
  readonly detail = signal<string | null>(null);
  setDetail(label: string | null): void {
    this.detail.set(label);
  }
}
