import { ChangeDetectionStrategy, Component, DestroyRef, ElementRef, afterNextRender, computed, inject, input, signal, viewChild } from '@angular/core';
import { BillFormat } from '../bill-formats';
import { BillSheetComponent } from '../bill-sheet/bill-sheet.component';
import { BillDetail } from '../bills.service';
/** CSS pixels in a millimetre. */
const PX_PER_MM = 96 / 25.4;
/**
 * A bill on a sheet of the paper it will be printed on. The sheet is drawn at the real paper width and then shrunk to fit
 * the space it has, so an A4 bill is a small copy of the page, not a squeezed table. Printing ignores the shrinking and
 * prints the sheet at full size on the paper chosen by the format.
 */
@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-print-preview',
  imports: [BillSheetComponent],
  template: `
    <div #stage class="stage" [style.height.px]="stageHeight()">
      <div #paper class="paper" [style.width.mm]="format().widthMm" [style.transform]="'scale(' + scale() + ')'">
        <app-bill-sheet [bill]="bill()" [format]="format()" />
      </div>
    </div>
  `,
  styles: `
    :host {
      display: block;
    }
    .stage {
      position: relative;
      overflow: hidden;
      inline-size: 100%;
    }
    .paper {
      position: absolute;
      inset-block-start: 0;
      inset-inline-start: 50%;
      transform-origin: top center;
      translate: -50% 0;
      /* Paper is white with dark ink in both themes, because that is what comes out of the printer. */
      --platform-card: #fff;
      --platform-border: #d4d4d8;
      --platform-tone-warn: #b45309;
      --platform-tone-bad: #b91c1c;
      --p-text-color: #18181b;
      --p-text-muted-color: #52525b;
      background: #fff;
      color: #18181b;
      box-shadow: var(--platform-shadow-float);
    }
    @media print {
      .stage {
        height: auto !important;
        overflow: visible;
      }
      .paper {
        position: static;
        translate: none;
        inline-size: 100% !important;
        transform: none !important;
        box-shadow: none;
        background: transparent;
      }
    }
  `
})
export class PrintPreviewComponent {
  readonly bill = input.required<BillDetail>();
  readonly format = input.required<BillFormat>();
  private readonly stage = viewChild.required<ElementRef<HTMLElement>>('stage');
  private readonly paper = viewChild.required<ElementRef<HTMLElement>>('paper');
  private readonly destroyRef = inject(DestroyRef);
  private readonly stageWidth = signal(0);
  private readonly paperHeight = signal(0);
  /** Never larger than life: a narrow receipt stays its real width in a wide space. */
  readonly scale = computed(() => {
    const width = this.stageWidth();
    const paperPx = this.format().widthMm * PX_PER_MM;
    return width > 0 ? Math.min(1, width / paperPx) : 1;
  });
  readonly stageHeight = computed(() => Math.ceil(this.paperHeight() * this.scale()));
  constructor() {
    afterNextRender(() => {
      if (typeof ResizeObserver === 'undefined') {
        return;
      }
      const stage = this.stage().nativeElement;
      const paper = this.paper().nativeElement;
      this.stageWidth.set(stage.clientWidth);
      this.paperHeight.set(paper.offsetHeight);
      const observer = new ResizeObserver(() => {
        this.stageWidth.set(stage.clientWidth);
        this.paperHeight.set(paper.offsetHeight);
      });
      observer.observe(stage);
      observer.observe(paper);
      this.destroyRef.onDestroy(() => observer.disconnect());
    });
  }
}
