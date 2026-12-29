import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { RouterOutlet } from '@angular/router';
import { ToastModule } from '@openng/optimus-ui/toast';
import { BusyOverlayComponent } from './core/busy/busy-overlay.component';
import { ThemeService } from './core/theme/theme.service';

@Component({
  changeDetection: ChangeDetectionStrategy.Eager,
  selector: 'app-root',
  imports: [RouterOutlet, ToastModule, BusyOverlayComponent],
  template: `
    <p-toast position="top-right" />
    <router-outlet />
    <app-busy-overlay />
  `
})
export class AppComponent {
  // Injected so dark mode is applied before the first page renders.
  private readonly theme = inject(ThemeService);
}
