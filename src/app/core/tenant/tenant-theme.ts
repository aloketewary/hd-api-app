import { TenantTheme } from './tenant.model';

const HEX_COLOR = /^#[0-9a-fA-F]{6}$/;
const SHADES = [50, 100, 200, 300, 400, 500, 600, 700, 800, 900, 950];
// Share of white (positive) or black (negative) mixed into the base color. 500 is the base color itself.
const MIX: Record<number, number> = {
  50: 0.92, 100: 0.82, 200: 0.64, 300: 0.44, 400: 0.22, 500: 0,
  600: -0.15, 700: -0.32, 800: -0.5, 900: -0.68, 950: -0.84
};
const STYLE_ELEMENT_ID = 'tenant-theme';
const CONTRAST_ELEMENT_ID = 'primary-contrast';
const DARK_LABEL = '#18181b';
const LIGHT_LABEL = '#ffffff';
// The app's default gold, used when a workspace sets no color (see core/theme/optimus-preset.ts).
const DEFAULT_PRIMARY = { 500: '#f5b800', 400: '#fbc530' };

/**
 * Builds a 50 to 950 palette from one #rrggbb color. Returns null for any other input.
 */
export function buildPalette(base: string | undefined): Record<number, string> | null {
  if (!base || !HEX_COLOR.test(base)) {
    return null;
  }
  const channels = [1, 3, 5].map(i => parseInt(base.substring(i, i + 2), 16));
  const palette: Record<number, string> = {};
  for (const shade of SHADES) {
    const mix = MIX[shade];
    const target = mix >= 0 ? 255 : 0;
    const amount = Math.abs(mix);
    const hex = channels
      .map(c => Math.round(c + (target - c) * amount).toString(16).padStart(2, '0'))
      .join('');
    palette[shade] = `#${hex}`;
  }
  return palette;
}

/**
 * Writes the tenant's primary palette as CSS variables on :root, where Optimus reads them.
 * A tenant without a valid primaryColor removes any earlier override.
 */
export function applyTenantTheme(theme: TenantTheme | null | undefined, doc: Document = document): void {
  const palette = buildPalette(theme?.primaryColor);
  applyPrimaryContrast(palette, doc);
  let style = doc.getElementById(STYLE_ELEMENT_ID);
  if (!palette) {
    style?.remove();
    return;
  }
  if (!style) {
    style = doc.createElement('style');
    style.id = STYLE_ELEMENT_ID;
    doc.head.appendChild(style);
  }
  const vars = SHADES.map(shade => `--p-primary-${shade}:${palette[shade]};`).join('');
  style.textContent = `:root:root{${vars}}`;
}

function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map(i => {
    const channel = parseInt(hex.substring(i, i + 2), 16) / 255;
    return channel <= 0.03928 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** WCAG contrast ratio of two #rrggbb colors, from 1 to 21. */
export function contrastRatio(a: string, b: string): number {
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (light + 0.05) / (dark + 0.05);
}

/** Dark or white text, whichever reads better on the #rrggbb background. */
export function readableOn(background: string): string {
  return contrastRatio(DARK_LABEL, background) >= contrastRatio(LIGHT_LABEL, background) ? DARK_LABEL : LIGHT_LABEL;
}

/**
 * Sets the text color on primary buttons and badges. Optimus gives white to light mode, which is 1.8:1 on the
 * default gold and wrong for any light brand color. Light mode paints shade 500 and dark mode shade 400,
 * so each gets the label that reads better on its own shade.
 */
export function applyPrimaryContrast(palette: Record<number, string> | null, doc: Document = document): void {
  const base = palette ?? DEFAULT_PRIMARY;
  let style = doc.getElementById(CONTRAST_ELEMENT_ID);
  if (!style) {
    style = doc.createElement('style');
    style.id = CONTRAST_ELEMENT_ID;
    doc.head.appendChild(style);
  }
  style.textContent = `:root:root{--p-primary-contrast-color:light-dark(${readableOn(base[500])},${readableOn(base[400])});}`;
}
