import { Component, Inject, OnInit, ChangeDetectionStrategy } from '@angular/core';
import { L10N_LOCALE, L10nLocale } from 'angular-l10n';

@Component({
    selector: 'app-no-network',
    templateUrl: './no-network.component.html',
    styleUrls: ['./no-network.component.scss'],
    changeDetection: ChangeDetectionStrategy.Eager,
    standalone: false
})
export class NoNetworkComponent implements OnInit {

  constructor(
    @Inject(L10N_LOCALE) public locale: L10nLocale,
  ) { }

  ngOnInit(): void {
  }

}
