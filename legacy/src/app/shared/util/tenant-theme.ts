import { TenantTheme } from '../model/tenant';

const HEX_COLOR = /^#[0-9a-fA-F]{6}$/;
const SHADES = [50, 100, 200, 300, 400, 500, 600, 700, 800, 900, 950];
// Share of white (positive) or black (negative) mixed into the base color. 500 is the base color itself.
const MIX: Record<number, number> = {
  50: 0.92, 100: 0.82, 200: 0.64, 300: 0.44, 400: 0.22, 500: 0,
  600: -0.15, 700: -0.32, 800: -0.5, 900: -0.68, 950: -0.84
};
const STYLE_ELEMENT_ID = 'tenant-theme';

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
