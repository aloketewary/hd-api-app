import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { Title } from '@angular/platform-browser';
import { RouterLink } from '@angular/router';
import { PublicShellComponent } from '../public-shell/public-shell.component';
/** What HardwareDash is and how a shop starts using it. */
@Component({
  changeDetection: ChangeDetectionStrategy.Eager,
  selector: 'app-about',
  imports: [PublicShellComponent, RouterLink],
  template: `
    <app-public-shell>
      <article class="pub-doc" aria-labelledby="about-title">
        <h1 id="about-title">Software for the hardware counter</h1>
        <p class="pub-lead">
          HardwareDash is a billing and stock system for hardware shops: paint, pipes, fasteners, tools and everything
          else sold by the piece, the kilo or the bag.
        </p>

        <h2>How a shop starts</h2>
        <div class="pub-rows">
          <div>
            <h3>Open your address</h3>
            <p>Every shop gets its own web address, logo and colors. Its data is kept apart from every other shop.</p>
          </div>
          <div>
            <h3>Set up the shop</h3>
            <p>The owner adds products, units, locations and staff, and decides what each role can see and change.</p>
          </div>
          <div>
            <h3>Start billing</h3>
            <p>Counter staff sign in, find a product, bill the customer and print. Stock, credit and referral fees follow from the bill.</p>
          </div>
        </div>

        <h2>What it is built around</h2>
        <ul>
          <li>The price quoted at the counter is the price on the list.</li>
          <li>Buy prices are visible only to the people the owner chooses.</li>
          <li>A shop can have more than one location, and stock is tracked in each.</li>
          <li>Each shop's data belongs to that shop.</li>
        </ul>

        <h2>Talk to us</h2>
        <p>Questions about the product or setting up a shop are welcome on the <a routerLink="/contact">contact page</a>.</p>
      </article>
    </app-public-shell>
  `
})
export class AboutComponent {
  constructor() {
    inject(Title).setTitle('About | HardwareDash');
  }
}
