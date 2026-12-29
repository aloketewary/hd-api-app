import { TestBed } from '@angular/core/testing';
import { ConfirmService } from './confirm.service';

describe('ConfirmService', () => {
  let service: ConfirmService;
  beforeEach(() => {
    service = TestBed.inject(ConfirmService);
  });

  it('resolves true when confirmed and clears the request', async () => {
    const answer = service.ask({ title: 'Delete?', message: 'Gone for good.', danger: true });
    expect(service.request()?.title).toBe('Delete?');
    service.answer(true);
    expect(await answer).toBeTrue();
    expect(service.request()).toBeNull();
  });

  it('resolves false when cancelled', async () => {
    const answer = service.ask({ title: 'Delete?', message: 'Gone for good.' });
    service.answer(false);
    expect(await answer).toBeFalse();
  });

  it('cancels an earlier question when a new one is asked', async () => {
    const first = service.ask({ title: 'One', message: 'a' });
    const second = service.ask({ title: 'Two', message: 'b' });
    expect(await first).toBeFalse();
    service.answer(true);
    expect(await second).toBeTrue();
  });
});
