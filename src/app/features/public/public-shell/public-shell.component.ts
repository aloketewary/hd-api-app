import { afterNextRender, ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { ThemeService } from '../../../core/theme/theme.service';
import { UI } from '../../../core/ui';
/**
 * Frame of the public pages (home, about, contact, privacy, terms): navigation on top, the page in the middle,
 * and a footer with the links every page shares. It also owns the color tokens the public pages read (--pub-*).
 */
@Component({
  changeDetection: ChangeDetectionStrategy.Eager,
  selector: 'app-public-shell',
  templateUrl: './public-shell.component.html',
  styleUrls: ['./public-shell.component.scss'],
  imports: [RouterLink, ...UI]
})
export class PublicShellComponent {
  readonly theme = inject(ThemeService);
  readonly year = new Date().getFullYear();
  constructor() {
    const route = inject(ActivatedRoute);
    // A new page opens at the top. A link with a #fragment is scrolled to by the router instead.
    afterNextRender(() => {
      if (!route.snapshot.fragment) {
        window.scrollTo(0, 0);
      }
    });
  }
}
