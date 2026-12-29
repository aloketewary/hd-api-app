import { ChangeDetectionStrategy, Component, inject, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import { PIcon } from '@primeicons/angular/p-icon';
import { TenantService } from '../../core/tenant/tenant.service';
import { Crumb } from './breadcrumbs';
/**
 * Where the person is, as a trail of links from the dashboard. The last step is the current page and is not a link.
 * On a narrow screen a long trail scrolls sideways.
 */
@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-breadcrumbs',
  imports: [RouterLink, PIcon],
  template: `
    @if (items().length > 0) {
      <nav class="crumbs bd-noprint" aria-label="Breadcrumb">
        <ol>
          @for (crumb of items(); track $index; let last = $last) {
            <li>
              @if (crumb.path && !last) {
                <a [routerLink]="tenants.link(crumb.path)">{{ crumb.label }}</a>
                <svg pIcon="chevron-right" aria-hidden="true"></svg>
              } @else {
                <span aria-current="page">{{ crumb.label }}</span>
              }
            </li>
          }
        </ol>
      </nav>
    }
  `,
  styles: `
    :host {
      display: block;
      min-inline-size: 0;
    }
    .crumbs {
      margin-block-end: 0.75rem;
      overflow-x: auto;
      scrollbar-width: none;
    }
    ol {
      display: flex;
      align-items: center;
      gap: 0.375rem;
      margin: 0;
      padding: 0;
      list-style: none;
      font-size: 0.8125rem;
      white-space: nowrap;
    }
    li {
      display: inline-flex;
      align-items: center;
      gap: 0.375rem;
    }
    a {
      padding-block: 0.125rem;
      border-radius: 4px;
      color: var(--p-text-muted-color);
      text-decoration: none;
      &:hover {
        color: var(--p-text-color);
        text-decoration: underline;
      }
      &:focus-visible {
        outline: 2px solid var(--p-primary-color);
        outline-offset: 2px;
      }
    }
    span {
      color: var(--p-text-color);
      font-weight: 600;
    }
    svg {
      inline-size: 0.625rem;
      block-size: 0.625rem;
      fill: var(--p-text-muted-color);
      opacity: 0.7;
    }
  `
})
export class BreadcrumbsComponent {
  readonly items = input.required<readonly Crumb[]>();
  readonly tenants = inject(TenantService);
}
