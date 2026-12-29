import { isValidTenantSlug, normalizeTenantSlug, suggestTenantSlug } from './tenant-slug';

describe('tenant-slug', () => {
  it('normalizes case and whitespace', () => {
    expect(normalizeTenantSlug('  Nandi-Hardware ')).toBe('nandi-hardware');
    expect(normalizeTenantSlug(undefined)).toBe('');
  });

  it('accepts lowercase words joined by single hyphens', () => {
    expect(isValidTenantSlug('nandi')).toBeTrue();
    expect(isValidTenantSlug('nandi-hardware')).toBeTrue();
    expect(isValidTenantSlug('bs-hardware-2')).toBeTrue();
  });

  it('rejects the words the public pages use', () => {
    ['about', 'contact', 'privacy', 'terms', 'platform'].forEach(word => expect(isValidTenantSlug(word)).withContext(word).toBeFalse());
  });
  it('rejects bad shapes', () => {
    expect(isValidTenantSlug('ab')).toBeFalse();
    expect(isValidTenantSlug('a'.repeat(41))).toBeFalse();
    expect(isValidTenantSlug('-nandi')).toBeFalse();
    expect(isValidTenantSlug('nandi--hw')).toBeFalse();
    expect(isValidTenantSlug('Nandi')).toBeFalse();
    expect(isValidTenantSlug('nandi_hw')).toBeFalse();
  });

  it('rejects words the app routes use', () => {
    ['platform', 'set-password', 'auth', 'home', 'admin', 'status-error'].forEach(word => {
      expect(isValidTenantSlug(word)).withContext(word).toBeFalse();
    });
  });

  it('suggests a slug from a company name', () => {
    expect(suggestTenantSlug('Nandi Hardware')).toBe('nandi-hardware');
    expect(suggestTenantSlug('  B.S. Hardware & Tools!  ')).toBe('b-s-hardware-tools');
    expect(suggestTenantSlug('Café Müller')).toBe('cafe-muller');
    expect(suggestTenantSlug('')).toBe('');
    expect(suggestTenantSlug(null)).toBe('');
  });

  it('caps a suggestion at 40 characters without a trailing hyphen', () => {
    const slug = suggestTenantSlug('a'.repeat(39) + ' bbb');
    expect(slug.length).toBeLessThanOrEqual(40);
    expect(slug.endsWith('-')).toBeFalse();
  });
});
