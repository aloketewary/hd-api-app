import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { Title } from '@angular/platform-browser';
import { RouterLink } from '@angular/router';
import { PublicShellComponent } from '../public-shell/public-shell.component';
/** How the service handles personal and shop data. */
@Component({
  changeDetection: ChangeDetectionStrategy.Eager,
  selector: 'app-privacy',
  imports: [PublicShellComponent, RouterLink],
  template: `
    <app-public-shell>
      <article class="pub-doc" aria-labelledby="privacy-title">
        <h1 id="privacy-title">Privacy</h1>
        <p class="pub-lead">What HardwareDash stores, where it lives and who can see it.</p>

        <h2>What we store</h2>
        <ul>
          <li>For each person with an account: name, email address and role.</li>
          <li>For each shop: its products, prices, stock, bills, quotations, returns, customers and contractors, as entered by the shop.</li>
          <li>Settings the shop chooses, such as its name, logo, colors and bill formats.</li>
        </ul>

        <h2>Who can see it</h2>
        <p>
          A shop's data is visible to the people in that shop, according to the role the owner gave them. It is kept apart
          from every other shop. Platform administrators manage shops and subscriptions, and the database does not show
          them a shop's bills, stock or customers.
        </p>

        <h2>Where it is kept</h2>
        <p>
          Data is stored in a hosted database, and people sign in through its authentication service. Passwords are never
          stored in readable form.
        </p>

        <h2>What your browser keeps</h2>
        <p>
          The app keeps your sign-in session and a few preferences, such as dark mode and whether the sidebar is collapsed,
          in your browser's storage. It does not use advertising or analytics trackers.
        </p>

        <h2>Sharing</h2>
        <p>We do not sell personal data or share a shop's data with other shops.</p>

        <h2>Access and removal</h2>
        <p>
          A person can ask the shop owner to correct or remove their account. A shop owner can ask us to remove the shop.
          Write to us on the <a routerLink="/contact">contact page</a>.
        </p>
      </article>
    </app-public-shell>
  `
})
export class PrivacyComponent {
  constructor() {
    inject(Title).setTitle('Privacy | HardwareDash');
  }
}
