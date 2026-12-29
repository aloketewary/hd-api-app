export interface SettingsSection {
  path: string;
  label: string;
  hint: string;
}

/** The sections of Settings, in the order they are listed. Each has a route below /home/settings. */
export const SETTINGS_SECTIONS: readonly SettingsSection[] = [
  { path: 'general', label: 'General', hint: 'Name, colour and logo' },
  { path: 'business', label: 'Business', hint: 'GST number, address, financial year and sales target' },
  { path: 'regional', label: 'Regional', hint: 'Time zone, date, time and number formats, currency symbol' },
  { path: 'documents', label: 'Documents', hint: 'Bill footer, terms and quotation validity' },
  { path: 'bill-formats', label: 'Bill formats', hint: 'Thermal, dot matrix or laser, and the paper, for each location' },
  { path: 'stock', label: 'Stock', hint: 'Selling below zero stock and the default reorder level' },
  { path: 'security', label: 'Security', hint: 'Sign people out when a screen is left idle' }
];
