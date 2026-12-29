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
      margin-block-end: var(--pf-header-gap, 1.5rem);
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
      font-family: var(--pf-eyebrow-font, var(--platform-mono));
      font-size: var(--pf-eyebrow-size, 0.75rem);
      font-weight: var(--pf-eyebrow-weight, 400);
      letter-spacing: var(--pf-eyebrow-tracking, 0.12em);
      text-transform: var(--pf-eyebrow-case, uppercase);
      color: var(--pf-eyebrow-color, var(--platform-accent));
    }
    .title {
      margin: 0;
      font-family: var(--pf-title-font, Raleway, Roboto, sans-serif);
      font-size: var(--pf-title-size, clamp(1.75rem, 2.4vw, 2.25rem));
      font-weight: var(--pf-title-weight, 700);
      line-height: 1.15;
      letter-spacing: var(--pf-title-tracking, -0.02em);
    }
    .intro {
      max-inline-size: 46rem;
      margin: 0.25rem 0 0;
      color: var(--platform-muted);
      font-size: var(--pf-intro-size, 0.9375rem);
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
