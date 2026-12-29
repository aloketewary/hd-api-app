import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { LocationContext } from '../../../../core/tenant/location-context.service';
import { UI } from '../../../../core/ui';

/**
 * Header control for the location the person bills from. Someone with several locations (an admin, or staff assigned more
 * than one) gets a dropdown; someone with exactly one sees its name as plain text, so they always know where they are working.
 * Nothing shows until the locations are loaded, or when the person has none.
 */
@Component({
  changeDetection: ChangeDetectionStrategy.Eager,
  selector: 'app-location-switcher',
  imports: [FormsModule, ...UI],
  template: `
    @if (context.hasChoice()) {
      <div class="loc" [attr.title]="context.lockReason()">
        <svg class="loc-icon" pIcon="map-marker" aria-hidden="true"></svg>
        <p-select inputId="headerLocation" [options]="context.locations()" optionLabel="name" optionValue="id"
          [ngModel]="context.selectedId()" (ngModelChange)="context.select($event)" [disabled]="!!context.lockReason()"
          appendTo="body" styleClass="loc-select" [ariaLabel]="label()" />
      </div>
    } @else if (context.selected(); as only) {
      <span class="loc loc-fixed" title="Your location">
        <svg class="loc-icon" pIcon="map-marker" aria-hidden="true"></svg>
        <span class="loc-name">{{ only.name }}</span>
      </span>
    }
  `,
  styles: `
    :host {
      display: contents;
    }
    .loc {
      display: inline-flex;
      align-items: center;
      gap: 0.375rem;
      min-inline-size: 0;
      margin-inline-start: 0.5rem;
      padding-inline-start: 0.75rem;
      border-inline-start: 1px solid var(--platform-border);
    }
    .loc-icon {
      flex: none;
      inline-size: 1rem;
      block-size: 1rem;
      color: var(--p-text-muted-color);
    }
    .loc-name {
      overflow: hidden;
      max-inline-size: 12rem;
      font-size: 0.8125rem;
      font-weight: 600;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
  `
})
export class LocationSwitcherComponent {
  readonly context = inject(LocationContext);
  readonly label = computed(() => {
    const reason = this.context.lockReason();
    return reason ? `Billing location. ${reason}` : 'Billing location';
  });
}
