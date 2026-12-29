import { applyTenantTheme, buildPalette } from './tenant-theme';

describe('tenant-theme', () => {
  afterEach(() => document.getElementById('tenant-theme')?.remove());

  it('keeps the base color at shade 500 and spans 11 shades', () => {
    const palette = buildPalette('#f5b800');
    expect(Object.keys(palette).length).toBe(11);
    expect(palette[500]).toBe('#f5b800');
  });

  it('lightens below 500 and darkens above it', () => {
    const palette = buildPalette('#336699');
    expect(palette[50]).toBe('#eff3f7');
    expect(palette[950]).toBe('#081018');
  });

  it('rejects anything but #rrggbb', () => {
    expect(buildPalette(undefined)).toBeNull();
    expect(buildPalette('red')).toBeNull();
    expect(buildPalette('#fff')).toBeNull();
    expect(buildPalette('url(javascript:alert(1))')).toBeNull();
  });

  it('writes primary variables on :root and removes them when the theme has no color', () => {
    applyTenantTheme({ primaryColor: '#336699' });
    const style = document.getElementById('tenant-theme');
    expect(style.textContent).toContain('--p-primary-500:#336699;');

    applyTenantTheme({});
    expect(document.getElementById('tenant-theme')).toBeNull();
  });
});
