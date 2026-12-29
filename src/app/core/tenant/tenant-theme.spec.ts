import { applyPrimaryContrast, applyTenantTheme, buildPalette, contrastRatio, readableOn } from './tenant-theme';

describe('tenant-theme', () => {
  afterEach(() => {
    document.getElementById('tenant-theme')?.remove();
    document.getElementById('primary-contrast')?.remove();
  });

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

  it('measures contrast like WCAG', () => {
    expect(contrastRatio('#000000', '#ffffff')).toBeCloseTo(21, 0);
    expect(contrastRatio('#ffffff', '#f5b800')).toBeCloseTo(1.79, 1);
  });

  it('picks the label that reads better on the background', () => {
    expect(readableOn('#f5b800')).toBe('#18181b');
    expect(readableOn('#336699')).toBe('#ffffff');
    expect(readableOn('#000000')).toBe('#ffffff');
    expect(readableOn('#ffffff')).toBe('#18181b');
  });

  it('writes one label color for light mode and one for dark mode, from shades 500 and 400', () => {
    applyTenantTheme({ primaryColor: '#336699' });
    const css = document.getElementById('primary-contrast').textContent;
    expect(css).toContain('--p-primary-contrast-color:light-dark(');
    expect(css).toContain(readableOn('#336699'));
    expect(document.querySelectorAll('#primary-contrast').length).toBe(1);
  });

  it('keeps a readable default when there is no workspace color, and does not duplicate the style', () => {
    applyPrimaryContrast(null);
    applyPrimaryContrast(null);
    expect(document.querySelectorAll('#primary-contrast').length).toBe(1);
    expect(document.getElementById('primary-contrast').textContent).toBe(':root:root{--p-primary-contrast-color:light-dark(#18181b,#18181b);}');
    applyTenantTheme({});
    expect(document.getElementById('tenant-theme')).toBeNull();
    expect(document.getElementById('primary-contrast')).not.toBeNull();
  });
});
