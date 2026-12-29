import { ChangeDetectionStrategy, Component, input } from '@angular/core';

/** Title block of a platform page: small label, heading, intro, and a slot for page actions. */
@Component({
  changeDetection: ChangeDetectionStrategy.Eager,
  selector: 'app-platform-page-header',
  template: `
    <header class="head">
      <div class="copy">
        @if (eyebrow()) {
          <p class="eyebrow">{{ eyebrow() }}</p>
        }
        <h1 class="title" [attr.id]="headingId()">{{ heading() }}</h1>
        @if (intro()) {
          <p class="intro">{{ intro() }}</p>
        }
      </div>
      <div class="actions"><ng-content /></div>
    </header>
  `,
  styles: `
    :host {
      display: block;
      margin-block-end: 1.5rem;
    }
    .head {
      display: flex;
      flex-wrap: wrap;
      align-items: flex-end;
      justify-content: space-between;
      gap: 1rem 2rem;
    }
    .copy {
      display: grid;
      gap: 0.375rem;
      min-inline-size: 0;
    }
    .eyebrow {
      margin: 0;
      font-family: var(--platform-mono);
      font-size: 0.75rem;
      letter-spacing: 0.12em;
      text-transform: uppercase;
      color: var(--platform-accent);
    }
    .title {
      margin: 0;
      font-family: Raleway, Roboto, sans-serif;
      font-size: clamp(1.75rem, 2.4vw, 2.25rem);
      font-weight: 700;
      line-height: 1.15;
      letter-spacing: -0.02em;
    }
    .intro {
      max-inline-size: 46rem;
      margin: 0.25rem 0 0;
      color: var(--platform-muted);
      font-size: 0.9375rem;
      line-height: 1.55;
    }
    .actions {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 0.5rem;
    }
    .actions:empty {
      display: none;
    }
  `
})
export class PlatformPageHeaderComponent {
  readonly eyebrow = input('');
  readonly heading = input.required<string>();
  readonly intro = input('');
  readonly headingId = input<string | null>(null);
}
