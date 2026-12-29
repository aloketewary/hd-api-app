import { Busy } from './busy.service';

describe('Busy', () => {
  it('is idle until work starts', () => {
    const busy = new Busy();
    expect(busy.active()).toBeFalse();
    expect(busy.message()).toBeNull();
  });

  it('shows the newest message and falls back to the earlier one', () => {
    const busy = new Busy();
    const endFirst = busy.start('First');
    const endSecond = busy.start('Second');
    expect(busy.message()).toBe('Second');
    endSecond();
    expect(busy.message()).toBe('First');
    endFirst();
    expect(busy.active()).toBeFalse();
  });

  it('ignores a second call to the same end function', () => {
    const busy = new Busy();
    const endFirst = busy.start('First');
    busy.start('Second');
    endFirst();
    endFirst();
    expect(busy.message()).toBe('Second');
  });
});
