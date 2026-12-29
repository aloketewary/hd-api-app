import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { PopoverModule } from '@openng/optimus-ui/popover';
import { PIcon } from '@primeicons/angular/p-icon';
/**
 * A small info icon that opens a short explanation. Put it beside a field label, not inside the label, so the
 * explanation does not become part of the field's name. `label` is the button's accessible name.
 * It is a button, so it works with a keyboard and with touch, where a hover tooltip would not.
 */
@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-info-tip',
  imports: [PopoverModule, PIcon],
  template: `
    <button type="button" class="tip-button" [attr.aria-label]="label()" aria-haspopup="dialog" (click)="pop.toggle($event)">
      <svg pIcon="info-circle" aria-hidden="true"></svg>
    </button>
    <p-popover #pop styleClass="tip-popover">
      <p class="tip-text">{{ text() }}</p>
    </p-popover>
  `,
  styles: `
    :host {
      display: inline-flex;
    }
    .tip-button {
      display: inline-grid;
      place-items: center;
      inline-size: 1.5rem;
      block-size: 1.5rem;
      padding: 0;
      border: 0;
      border-radius: 50%;
      background: transparent;
      color: var(--p-text-muted-color);
      cursor: pointer;
      transition: color 150ms ease, background-color 150ms ease;
      &:hover {
        color: var(--p-primary-color);
        background: var(--platform-hover, transparent);
      }
      &:focus-visible {
        outline: 2px solid var(--p-primary-color);
        outline-offset: 1px;
      }
      svg {
        inline-size: 1rem;
        block-size: 1rem;
        fill: currentColor;
      }
    }
    .tip-text {
      margin: 0;
      max-inline-size: min(20rem, 80vw);
      font-size: 0.8125rem;
      line-height: 1.5;
    }
  `
})
export class InfoTipComponent {
  readonly label = input.required<string>();
  readonly text = input.required<string>();
}
