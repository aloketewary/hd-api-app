import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { ActivityItem } from '../../../../core/dashboard/dashboard.service';
import { ActivityListComponent } from './activity-list.component';
import { AttentionPanelComponent } from './attention-panel.component';
import { formatAmount, shortMonth, whenText } from './format';
import { KpiCard, KpiCardComponent } from './kpi-card.component';
import { MovementChartComponent } from './movement-chart.component';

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
});
