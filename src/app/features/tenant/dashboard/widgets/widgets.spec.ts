import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { ActivityItem } from '../../../../core/dashboard/dashboard.service';
import { ActivityListComponent } from './activity-list.component';
import { AttentionPanelComponent } from './attention-panel.component';
import { dayDate, formatAmount, formatMoneyCompact, longDay, shortDay, shortMonth, whenText } from './format';
import { KpiCard, KpiCardComponent } from './kpi-card.component';
import { MovementChartComponent } from './movement-chart.component';
import { QuotesPanelComponent } from './quotes-panel.component';
import { SalesChartComponent } from './sales-chart.component';
import { TargetGaugeComponent } from './target-gauge.component';
import { TopProductsComponent } from './top-products.component';

describe('dashboard widgets', () => {
  beforeEach(() => TestBed.configureTestingModule({ providers: [provideRouter([])] }));

  describe('format', () => {
    it('groups numbers and shortens from 100,000', () => {
      expect(formatAmount(1234)).toBe('1,234');
      expect(formatAmount(99_999)).toBe('99,999');
      expect(formatAmount(120_500)).toMatch(/^120\.5k$/i);
    });
    it('names a month without a timezone shift', () => {
      expect(shortMonth('2027-03-01')).toBe('Mar');
    });
    it('shows a clock time for today and a date for earlier days', () => {
      const now = new Date(2027, 2, 10, 15, 0);
      expect(whenText(new Date(2027, 2, 10, 9, 25).toISOString(), now)).toMatch(/9:25/);
      expect(whenText(new Date(2027, 2, 1, 9, 25).toISOString(), now)).toMatch(/1/);
      expect(whenText(new Date(2027, 2, 1, 9, 25).toISOString(), now)).not.toMatch(/:/);
    });
  });

  describe('KpiCardComponent', () => {
    function render(card: KpiCard): HTMLElement {
      const fixture = TestBed.createComponent(KpiCardComponent);
      fixture.componentRef.setInput('card', card);
      fixture.detectChanges();
      return fixture.nativeElement;
    }
    const base: KpiCard = { label: 'Products', value: '40', hint: 'Active products', icon: 'box', state: 'ready' };

    it('renders a plain card without a link', () => {
      const host = render(base);
      expect(host.querySelector('a')).toBeNull();
      expect(host.querySelector('dd')?.textContent?.trim()).toBe('40');
    });
    it('renders a link with its query', () => {
      const host = render({ ...base, link: '/acme/home/stock', query: { status: 'low' }, tone: 'warn' });
      const link = host.querySelector('a.metric.is-warn');
      expect(link?.getAttribute('href')).toBe('/acme/home/stock?status=low');
    });
    it('says Unavailable after an error and never shows a stale number', () => {
      const host = render({ ...base, state: 'error' });
      expect(host.querySelector('dd')?.textContent).toContain('Unavailable');
      expect(host.textContent).not.toContain('40');
    });
  });

  describe('ActivityListComponent', () => {
    const item = (over: Partial<ActivityItem>): ActivityItem => ({
      id: 'm1', createdAt: new Date().toISOString(), reason: 'opening', change: 10, quantityAfter: 10, productName: 'Bolt',
      variantName: '8 mm', unitSymbol: 'pc', locationName: 'Main store', note: '', ...over
    });
    function render(items: ActivityItem[]): HTMLElement {
      const fixture = TestBed.createComponent(ActivityListComponent);
      fixture.componentRef.setInput('items', items);
      fixture.detectChanges();
      return fixture.nativeElement;
    }
    it('describes each kind of change', () => {
      const host = render([
        item({ id: '1' }),
        item({ id: '2', reason: 'count', change: -3 }),
        item({ id: '3', reason: 'count', change: 4 }),
        item({ id: '4', reason: 'transfer_out', change: -2 }),
        item({ id: '5', reason: 'sale', change: -1, variantName: '' })
      ]);
      const titles = Array.from(host.querySelectorAll('.title')).map(node => node.textContent?.trim());
      expect(titles).toEqual(['Stock added', 'Count lowered', 'Count raised', 'Moved out', 'Stock sold']);
      expect(host.querySelector('.detail')?.textContent).toBe('10 pc Bolt 8 mm at Main store');
      expect(host.querySelectorAll('.detail')[4].textContent).toBe('1 pc Bolt at Main store');
    });
    it('says so when nothing has changed yet', () => {
      expect(render([]).textContent).toContain('No stock changes yet.');
    });
  });

  describe('AttentionPanelComponent', () => {
    function render(out: number, low: number): HTMLElement {
      const fixture = TestBed.createComponent(AttentionPanelComponent);
      fixture.componentRef.setInput('out', out);
      fixture.componentRef.setInput('low', low);
      fixture.componentRef.setInput('stockLink', '/acme/home/stock');
      fixture.detectChanges();
      return fixture.nativeElement;
    }
    it('links each count to its filtered list and uses the right grammar', () => {
      const host = render(1, 5);
      const links = Array.from(host.querySelectorAll('a'));
      expect(links.map(link => link.getAttribute('href'))).toEqual(['/acme/home/stock?status=out', '/acme/home/stock?status=low']);
      expect(links[0].textContent).toContain('1 item has nothing left');
      expect(links[1].textContent).toContain('5 items are at or under');
      expect(links[0].classList).toContain('is-bad');
    });
    it('does not colour a zero count', () => {
      const links = Array.from(render(0, 0).querySelectorAll('a'));
      expect(links.some(link => link.classList.contains('is-bad') || link.classList.contains('is-warn'))).toBeFalse();
    });
  });

  describe('MovementChartComponent', () => {
    it('draws a canvas and exposes the figures as a table', async () => {
      const fixture = TestBed.createComponent(MovementChartComponent);
      fixture.componentRef.setInput('points', [
        { month: '2027-01-01', stockIn: 1000, stockOut: 250 },
        { month: '2027-02-01', stockIn: 0, stockOut: 0 }
      ]);
      fixture.detectChanges();
      const host: HTMLElement = fixture.nativeElement;
      const rows = host.querySelectorAll('tbody tr');
      expect(rows.length).toBe(2);
      expect(rows[0].textContent).toContain('1,000');
      expect(host.querySelector('figure')?.getAttribute('aria-label')).toBe('Stock movement over the last 2 months');
      await new Promise(resolve => setTimeout(resolve, 500));
      expect(host.querySelector('.canvas canvas')).not.toBeNull();
      fixture.destroy();
    });
  });

  describe('sales formats', () => {
    it('shows two decimals, and a short form from 100,000', () => {
      expect(formatMoneyCompact(428.8)).toBe('428.80');
      expect(formatMoneyCompact(0)).toBe('0.00');
      expect(formatMoneyCompact(99_999.5)).toBe('99,999.50');
      expect(formatMoneyCompact(120_500)).toMatch(/^120\.5k$/i);
    });
    it('reads a day without a time zone shift', () => {
      const date = dayDate('2027-03-05');
      expect([date.getFullYear(), date.getMonth(), date.getDate()]).toEqual([2027, 2, 5]);
      expect(shortDay('2027-03-05')).toMatch(/5/);
      expect(longDay('2027-03-05')).toMatch(/5/);
    });
  });

  describe('TargetGaugeComponent', () => {
    function render(sales: any, link: string | null = null): HTMLElement {
      const fixture = TestBed.createComponent(TargetGaugeComponent);
      fixture.componentRef.setInput('sales', sales);
      fixture.componentRef.setInput('settingsLink', link);
      fixture.detectChanges();
      return fixture.nativeElement;
    }
    it('shows the percent, the amounts, and how far ahead of pace the month is', () => {
      const host = render({ target: 100_000, salesMonth: 71_300, dayOfMonth: 20, daysInMonth: 30 });
      expect(host.querySelector('.percent')?.textContent).toBe('71.3%');
      expect(host.querySelector('dl')?.textContent).toContain('71,300.00');
      expect(host.querySelector('dl')?.textContent).toMatch(/Target\s*100k/i);
      expect(host.querySelector('.pace')?.textContent).toContain('ahead of pace');
      expect(host.querySelector('.pace')?.textContent).toContain('a day for the 11 days left');
      expect(host.querySelector('.fill')?.getAttribute('stroke-dasharray')).toBe('71.3 100');
    });
    it('warns when behind pace, and says reached once the target is met, capping the arc at full', () => {
      const behind = render({ target: 100_000, salesMonth: 20_000, dayOfMonth: 15, daysInMonth: 30 });
      expect(behind.querySelector('.pace')?.classList).toContain('is-warn');
      expect(behind.querySelector('.pace')?.textContent).toContain('behind pace');
      TestBed.resetTestingModule();
      TestBed.configureTestingModule({ providers: [provideRouter([])] });
      const done = render({ target: 50_000, salesMonth: 60_000, dayOfMonth: 10, daysInMonth: 31 });
      expect(done.querySelector('.percent')?.textContent).toBe('120.0%');
      expect(done.querySelector('.fill')?.getAttribute('stroke-dasharray')).toBe('100 100');
      expect(done.querySelector('.pace')?.textContent).toContain('Target reached.');
      expect(done.querySelector('.need')).toBeNull();
    });
    it('says there is no target, with a link to set one only when given', () => {
      expect(render({ target: null, salesMonth: 5, dayOfMonth: 1, daysInMonth: 30 }).querySelector('a')).toBeNull();
      TestBed.resetTestingModule();
      TestBed.configureTestingModule({ providers: [provideRouter([])] });
      const host = render({ target: null, salesMonth: 5, dayOfMonth: 1, daysInMonth: 30 }, '/acme/home/billing-settings');
      expect(host.textContent).toContain('No monthly sales target to show.');
      expect(host.querySelector('a')?.getAttribute('href')).toBe('/acme/home/billing-settings');
    });
  });

  describe('TopProductsComponent', () => {
    function render(items: any[]): HTMLElement {
      const fixture = TestBed.createComponent(TopProductsComponent);
      fixture.componentRef.setInput('items', items);
      fixture.detectChanges();
      return fixture.nativeElement;
    }
    const item = (over: any) => ({ variantId: 'v', productName: 'Bolt', variantName: '8 mm', unitSymbol: 'pc', quantity: 3, revenue: 200, bills: 2, ...over });

    it('ranks the products and scales the bars against the best one', () => {
      const host = render([item({ variantId: 'a', revenue: 200 }), item({ variantId: 'b', productName: 'Nut', variantName: '', quantity: 1, bills: 1, revenue: 50 })]);
      const names = Array.from(host.querySelectorAll('.name')).map(node => node.textContent?.trim());
      expect(names).toEqual(['Bolt 8 mm', 'Nut']);
      expect(host.querySelectorAll('.detail')[0].textContent).toBe('3 pc sold in 2 bills');
      expect(host.querySelectorAll('.detail')[1].textContent).toBe('1 pc sold in 1 bill');
      const widths = Array.from(host.querySelectorAll<HTMLElement>('.fill')).map(node => node.style.inlineSize);
      expect(widths).toEqual(['100%', '25%']);
    });
    it('says so when nothing was sold', () => {
      expect(render([]).textContent).toContain('No sales in this period yet.');
    });
  });

  describe('SalesChartComponent', () => {
    it('draws a canvas and lists the days in a hidden table', async () => {
      const fixture = TestBed.createComponent(SalesChartComponent);
      fixture.componentRef.setInput('points', [{ day: '2027-01-01', sales: 1500, bills: 2 }, { day: '2027-01-02', sales: 0, bills: 0 }]);
      fixture.detectChanges();
      const host: HTMLElement = fixture.nativeElement;
      expect(host.querySelectorAll('tbody tr').length).toBe(2);
      expect(host.querySelector('tbody tr')?.textContent).toContain('1,500');
      expect(host.querySelector('figure')?.getAttribute('aria-label')).toBe('Sales over the last 2 days');
      await new Promise(resolve => setTimeout(resolve, 500));
      expect(host.querySelector('.canvas canvas')).not.toBeNull();
      fixture.destroy();
    });
  });

  describe('QuotesPanelComponent', () => {
    function render(summary: any): HTMLElement {
      const fixture = TestBed.createComponent(QuotesPanelComponent);
      fixture.componentRef.setInput('summary', summary);
      fixture.componentRef.setInput('listLink', '/acme/home/quotes');
      fixture.detectChanges();
      return fixture.nativeElement;
    }
    it('links each count to its list and uses the right grammar', () => {
      const host = render({ pendingCount: 1, pendingValue: 500, approvedCount: 3, approvedValue: 2500 });
      const links = Array.from(host.querySelectorAll('a'));
      expect(links.map(link => link.getAttribute('href'))).toEqual(['/acme/home/quotes?status=pending', '/acme/home/quotes?status=approved']);
      expect(links[0].textContent).toContain('1 quotation, 500.00');
      expect(links[1].textContent).toContain('3 quotations, 2,500.00');
      expect(links[0].classList).toContain('is-warn');
    });
    it('says so when nothing is waiting', () => {
      expect(render({ pendingCount: 0, pendingValue: 0, approvedCount: 0, approvedValue: 0 }).textContent).toContain('No quotations are waiting.');
    });
  });
});
