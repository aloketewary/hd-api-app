import { ChangeDetectionStrategy, Component, computed, inject, signal, viewChild } from '@angular/core';
import { RouterLink } from '@angular/router';
import { PopoverModule } from '@openng/optimus-ui/popover';
import { PIcon } from '@primeicons/angular/p-icon';
import { TenantService } from '../../../../core/tenant/tenant.service';
import { EmptyStateComponent } from '../../../../shared/empty-state/empty-state.component';
import { AttentionService } from '../attention.service';
import { toNotices } from '../notification-view';
/**
 * The small list under the bell in the header: the first three things that need attention, and a "Show more" link to
 * the notifications page. The shell owns the bell button and calls `toggle` from it.
 */
@Component({
  changeDetection: ChangeDetectionStrategy.Eager,
  selector: 'app-notifications-menu',
  imports: [PopoverModule, PIcon, RouterLink, EmptyStateComponent],
  template: `
    <p-popover #pop styleClass="notif-popover" (onShow)="opened.set(true)" (onHide)="opened.set(false)">
      <div class="menu" role="dialog" aria-label="Notifications" (click)="closeOnLink($event)">
        <header class="menu-head">
          <h2 class="menu-title">Notifications</h2>
          @if (attention.total() > 0) {
            <span class="menu-count">{{ attention.total() }} to look at</span>
          }
        </header>
        @if (notices().length > 0) {
          <ul class="list">
            @for (notice of notices(); track notice.id) {
              <li>
                <a class="item" [class.is-bad]="notice.tone === 'bad'" [class.is-warn]="notice.tone === 'warn'"
                  [routerLink]="tenants.link('/home/stock')" [queryParams]="{ status: notice.status }">
                  <span class="icon" aria-hidden="true"><svg [pIcon]="notice.icon"></svg></span>
                  <span class="text">
                    <span class="title">{{ notice.title }}</span>
                    <span class="detail">{{ notice.detail }}</span>
                  </span>
                </a>
              </li>
            }
          </ul>
        } @else if (attention.counts() === null) {
          <p class="hint" role="status">Loading notifications.</p>
        } @else if (attention.total() > 0) {
          <p class="hint" role="status">The latest notifications could not be loaded. Open the full list.</p>
        } @else {
          <app-empty-state [compact]="true" icon="check-circle" heading="You are all caught up" hint="Nothing needs your attention right now." />
        }
        <a class="more" [routerLink]="tenants.link('/home/notifications')">
          Show more
          <svg pIcon="chevron-right" aria-hidden="true"></svg>
        </a>
      </div>
    </p-popover>
  `,
  styles: `
    .menu {
      display: grid;
      min-inline-size: min(22rem, 86vw);
      max-inline-size: min(24rem, 90vw);
    }
    .menu-head {
      display: flex;
      align-items: baseline;
      justify-content: space-between;
      gap: 0.75rem;
      padding-block-end: 0.5rem;
    }
    .menu-title {
      margin: 0;
      font-size: 0.9375rem;
      font-weight: 650;
    }
    .menu-count {
      font-size: 0.75rem;
      color: var(--p-text-muted-color);
    }
    .list {
      display: grid;
      gap: 0.25rem;
      margin: 0;
      padding: 0;
      list-style: none;
    }
    .item {
      display: flex;
      align-items: flex-start;
      gap: 0.75rem;
      padding: 0.625rem;
      border-radius: 10px;
      color: inherit;
      text-decoration: none;
      transition: background-color 140ms ease;
      &:hover {
        background: var(--platform-hover);
      }
      &:focus-visible {
        outline: 2px solid var(--p-primary-color);
        outline-offset: -2px;
      }
    }
    .icon {
      display: grid;
      flex: none;
      place-items: center;
      inline-size: 2rem;
      block-size: 2rem;
      border-radius: 9px;
      background: color-mix(in srgb, var(--p-primary-color) 9%, transparent);
      color: var(--p-primary-color);
      svg {
        inline-size: 0.9375rem;
        block-size: 0.9375rem;
        fill: currentColor;
      }
    }
    .is-bad .icon {
      background: color-mix(in srgb, var(--platform-tone-bad) 12%, transparent);
      color: var(--platform-tone-bad);
    }
    .is-warn .icon {
      background: color-mix(in srgb, var(--platform-tone-warn) 14%, transparent);
      color: var(--platform-tone-warn);
    }
    .text {
      display: grid;
      min-inline-size: 0;
      gap: 0.125rem;
    }
    .title {
      font-size: 0.875rem;
      font-weight: 600;
      overflow-wrap: anywhere;
    }
    .detail {
      font-size: 0.8125rem;
      color: var(--p-text-muted-color);
    }
    .hint {
      margin: 0;
      padding: 0.75rem 0.25rem;
      font-size: 0.875rem;
      color: var(--p-text-muted-color);
    }
    .more {
      display: flex;
      align-items: center;
      justify-content: center;
      gap: 0.25rem;
      margin-block-start: 0.5rem;
      padding: 0.625rem;
      border-block-start: 1px solid var(--platform-border);
      border-radius: 0 0 10px 10px;
      color: var(--p-primary-color);
      font-size: 0.875rem;
      font-weight: 600;
      text-decoration: none;
      &:hover {
        background: var(--platform-hover);
      }
      &:focus-visible {
        outline: 2px solid var(--p-primary-color);
        outline-offset: -2px;
      }
      svg {
        inline-size: 0.75rem;
        block-size: 0.75rem;
        fill: currentColor;
      }
    }
  `
})
export class NotificationsMenuComponent {
  readonly attention = inject(AttentionService);
  readonly tenants = inject(TenantService);
  private readonly popover = viewChild.required<{ toggle(event: Event): void; hide(): void; overlayVisible?: boolean }>('pop');
  /** The first three notifications. */
  readonly notices = computed(() => toNotices(this.attention.latest()));
  /** True while the menu is open, so the shell can say aria-expanded on the bell. */
  readonly opened = signal(false);
  /** Opens or closes the menu under the pressed bell, and reads fresh alerts when it opens. */
  toggle(event: Event): void {
    this.popover().toggle(event);
    void this.attention.refresh();
  }
  /** Following a link closes the menu. */
  closeOnLink(event: Event): void {
    if ((event.target as HTMLElement).closest('a[href]')) {
      this.popover().hide();
    }
  }
}
