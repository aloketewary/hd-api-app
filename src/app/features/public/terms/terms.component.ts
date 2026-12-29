import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { Title } from '@angular/platform-browser';
import { RouterLink } from '@angular/router';
import { PublicShellComponent } from '../public-shell/public-shell.component';
/** The conditions for using the service. */
@Component({
  changeDetection: ChangeDetectionStrategy.Eager,
  selector: 'app-terms',
  imports: [PublicShellComponent, RouterLink],
  template: `
    <app-public-shell>
      <article class="pub-doc" aria-labelledby="terms-title">
        <h1 id="terms-title">Terms of use</h1>
        <p class="pub-lead">The rules for using HardwareDash, for shop owners and the people they invite.</p>

        <h2>Accounts</h2>
        <p>
          A shop owner is responsible for the people they invite, the roles they give them and the information entered in
          the shop. Keep your password private, and tell the shop owner if you think someone else has it.
        </p>

        <h2>Your data</h2>
        <p>
          The shop's products, bills, customers and other records belong to the shop. We store and process them only to run
          the service. See the <a routerLink="/privacy">privacy page</a> for details.
        </p>

        <h2>Acceptable use</h2>
        <ul>
          <li>Use the service for running a shop, not to break the law or to harm others.</li>
          <li>Do not try to reach another shop's data or to disrupt the service.</li>
          <li>Do not share one person's sign-in between several people.</li>
        </ul>

        <h2>Bills and tax</h2>
        <p>
          HardwareDash helps prepare bills, quotations and credit notes. The shop is responsible for checking that the
          prices, tax rates and numbers it enters are correct and meet the rules that apply to it.
        </p>

        <h2>Availability</h2>
        <p>
          We work to keep the service running, but it is provided as it is, and we do not promise it will always be
          available or free of errors. We may suspend a shop that breaks these terms.
        </p>

        <h2>Changes</h2>
        <p>We may update these terms. Continued use after a change means you accept the new terms.</p>

        <h2>Questions</h2>
        <p>Write to us on the <a routerLink="/contact">contact page</a>.</p>
      </article>
    </app-public-shell>
  `
})
export class TermsComponent {
  constructor() {
    inject(Title).setTitle('Terms of use | HardwareDash');
  }
}
