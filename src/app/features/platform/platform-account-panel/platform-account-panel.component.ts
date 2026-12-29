import { ChangeDetectionStrategy, Component, inject, input, model, output } from '@angular/core';
import { DrawerModule } from '@openng/optimus-ui/drawer';
import { greetingFor } from '../../../core/greeting';
import { ThemeService } from '../../../core/theme/theme.service';
import { UI } from '../../../core/ui';
import { avatarHue, initials } from '../platform-stats';
/** Opens from the avatar in the platform header: who is signed in, dark mode and sign out. */
@Component({
  changeDetection: ChangeDetectionStrategy.Eager,
  selector: 'app-platform-account-panel',
  imports: [DrawerModule, ...UI],
  template: `
    <p-drawer [visible]="open()" (visibleChange)="open.set($event)" position="right" header="Account" styleClass="tenant-account-drawer" [style]="{ width: 'min(24rem, 100vw)' }">
      <div class="body">
        @if (email(); as address) {
          <div class="profile">
            <span class="pf-avatar" aria-hidden="true" [style.--hue]="hue(address)">{{ initials(address) }}</span>
            <span class="who">
              <span class="hello">{{ greeting() }}</span>
              <span class="name">{{ address }}</span>
              <span class="role">{{ isSuper() ? 'Super admin' : 'Platform admin' }}</span>
            </span>
          </div>
        }
        <nav class="actions" aria-label="Account actions">
          <button type="button" class="row" [attr.aria-pressed]="theme.dark()" (click)="theme.toggle()">
            <svg [pIcon]="theme.dark() ? 'sun' : 'moon'" aria-hidden="true"></svg>
            <span class="row-text"><span class="row-title">Dark mode</span><span class="row-hint">{{ theme.dark() ? 'On' : 'Off' }}</span></span>
          </button>
          <button type="button" class="row" (click)="signOut.emit()">
            <svg pIcon="sign-out" aria-hidden="true"></svg>
            <span class="row-text"><span class="row-title">Sign out</span></span>
          </button>
        </nav>
      </div>
    </p-drawer>
  `,
  styles: `
    .body {
      display: grid;
      gap: 1.5rem;
    }
    .profile {
      display: flex;
      align-items: center;
      gap: 0.875rem;
      padding: 0.875rem;
      border: 1px solid var(--platform-border);
      border-radius: 14px;
      background: var(--platform-card);
      color: inherit;
      text-decoration: none;
      transition: border-color 140ms ease, background-color 140ms ease;
      &:hover {
        border-color: color-mix(in srgb, var(--p-primary-color) 32%, var(--platform-border));
        background: var(--platform-hover);
      }
      &:focus-visible {
        outline: 2px solid var(--p-primary-color);
        outline-offset: 2px;
      }
    }
    .pf-avatar {
      inline-size: 3rem;
      block-size: 3rem;
      border-radius: 12px;
      font-size: 0.875rem;
    }
    .who {
      display: grid;
      flex: 1;
      min-inline-size: 0;
      gap: 0.125rem;
    }
    .hello,
    .role {
      font-size: 0.8125rem;
      color: var(--p-text-muted-color);
    }
    .name {
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      font-family: inherit;
      font-size: 1rem;
      font-weight: 680;
      letter-spacing: -0.02em;
    }
    .go {
      flex: none;
      inline-size: 0.875rem;
      block-size: 0.875rem;
      color: var(--p-text-muted-color);
    }
    .actions {
      display: grid;
      gap: 0.375rem;
      padding-block-start: 0.875rem;
      border-block-start: 1px solid var(--platform-border);
    }
    .row {
      display: flex;
      align-items: center;
      gap: 0.875rem;
      inline-size: 100%;
      min-block-size: 3.25rem;
      padding: 0.625rem 0.75rem;
      border: 1px solid transparent;
      border-radius: 12px;
      background: transparent;
      color: inherit;
      font: inherit;
      text-align: start;
      text-decoration: none;
      cursor: pointer;
      transition: background-color 140ms ease, border-color 140ms ease;
      &:hover {
        border-color: var(--platform-border);
        background: var(--platform-hover);
      }
      &:focus-visible {
        outline: 2px solid var(--p-primary-color);
        outline-offset: 2px;
      }
      svg {
        flex: none;
        inline-size: 1.125rem;
        block-size: 1.125rem;
        color: var(--p-primary-color);
      }
    }
    .row-text {
      display: grid;
      gap: 0.125rem;
    }
    .row-title {
      font-weight: 600;
    }
    .row-hint {
      font-size: 0.8125rem;
      color: var(--p-text-muted-color);
    }
    @media (prefers-reduced-motion: reduce) {
      .profile,
      .row {
        transition: none;
      }
    }
  `
})
export class PlatformAccountPanelComponent {
  readonly open = model(false);
  readonly email = input('');
  readonly isSuper = input(false);
  readonly signOut = output<void>();
  readonly theme = inject(ThemeService);
  readonly hue = avatarHue;
  readonly initials = initials;
  readonly greeting = () => greetingFor();
}
