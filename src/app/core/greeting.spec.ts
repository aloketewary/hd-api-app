import { greetingFor } from './greeting';

describe('greetingFor', () => {
  const at = (hour: number) => greetingFor(new Date(2027, 0, 5, hour, 30));
  it('follows the hour of the day', () => {
    expect(at(5)).toBe('Good morning');
    expect(at(11)).toBe('Good morning');
    expect(at(12)).toBe('Good afternoon');
    expect(at(17)).toBe('Good afternoon');
    expect(at(18)).toBe('Good evening');
    expect(at(23)).toBe('Good evening');
    expect(at(2)).toBe('Good evening');
  });
});
