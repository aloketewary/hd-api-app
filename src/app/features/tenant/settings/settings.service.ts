import { Injectable, inject } from '@angular/core';
import { SupabaseService } from '../../../core/supabase.service';
import { TenantService } from '../../../core/tenant/tenant.service';

const BUCKET = 'tenant-assets';
export const MAX_LOGO_BYTES = 1024 * 1024;
export const LOGO_TYPES: Record<string, string> = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp' };

export interface Branding {
  appName: string;
  /** #rrggbb, or empty for the default colour. */
  primaryColor: string;
  logoUrl: string;
}

export interface SaveBrandingRequest {
  appName: string;
  primaryColor: string;
  /** A new logo to upload. */
  logoFile: File | null;
  removeLogo: boolean;
}

/**
 * Workspace branding: the name shown in the header, the primary colour, and the logo.
 * They are stored as BRANDING rows in configs, and the logo file in the tenant's own folder of the public bucket.
 * Needs settings.manage, enforced by the database and by the storage policies.
 */
@Injectable({ providedIn: 'root' })
export class SettingsService {
  private readonly supabase = inject(SupabaseService);
  private readonly tenants = inject(TenantService);

  async load(): Promise<Branding> {
    const { data, error } = await this.supabase.from('configs').select('key, value').eq('used_for', 'BRANDING').eq('is_active', true);
    if (error) {
      throw error;
    }
    const values = new Map((data ?? []).map(row => [row.key, row.value as string]));
    return {
      appName: values.get('APP_NAME') ?? '',
      primaryColor: values.get('PRIMARY_COLOR') ?? '',
      logoUrl: values.get('LOGO_URL') ?? ''
    };
  }

  /**
   * Saves the branding, then applies it to the page that is open.
   * The new logo is uploaded first. If saving the rows fails, the upload is removed again.
   * @throws the Supabase error, or an Error with a plain sentence for a bad logo file
   */
  async save(request: SaveBrandingRequest, current: Branding): Promise<Branding> {
    const tenantId = this.tenants.current()?.id;
    if (!tenantId) {
      throw new Error('No workspace is open.');
    }
    const logoCheck = request.logoFile ? logoProblem(request.logoFile) : null;
    if (logoCheck) {
      throw new Error(logoCheck);
    }

    let uploadedPath: string | null = null;
    let logoUrl = request.removeLogo ? '' : current.logoUrl;
    if (request.logoFile) {
      const extension = LOGO_TYPES[request.logoFile.type];
      uploadedPath = `${tenantId}/logo-${Date.now()}.${extension}`;
      const { error } = await this.supabase.client.storage
        .from(BUCKET)
        .upload(uploadedPath, request.logoFile, { contentType: request.logoFile.type, upsert: false });
      if (error) {
        throw error;
      }
      logoUrl = this.supabase.client.storage.from(BUCKET).getPublicUrl(uploadedPath).data.publicUrl;
    }

    try {
      await this.setRow(tenantId, 'APP_NAME', request.appName.trim());
      await this.setRow(tenantId, 'PRIMARY_COLOR', request.primaryColor);
      await this.setRow(tenantId, 'LOGO_URL', logoUrl);
    } catch (error) {
      if (uploadedPath) {
        await this.supabase.client.storage.from(BUCKET).remove([uploadedPath]);
      }
      throw error;
    }

    if (current.logoUrl && current.logoUrl !== logoUrl) {
      await this.removeFile(current.logoUrl);
    }
    await this.tenants.refreshCurrent();
    return { appName: request.appName.trim(), primaryColor: request.primaryColor, logoUrl };
  }

  /** An empty value removes the row, so the default shows again. */
  private async setRow(tenantId: string, key: string, value: string): Promise<void> {
    if (value === '') {
      const { error } = await this.supabase.from('configs').delete().eq('used_for', 'BRANDING').eq('key', key);
      if (error) {
        throw error;
      }
      return;
    }
    const { error } = await this.supabase
      .from('configs')
      .upsert({ tenant_id: tenantId, used_for: 'BRANDING', key, value, is_active: true }, { onConflict: 'tenant_id,used_for,key' });
    if (error) {
      throw error;
    }
  }

  /** Best effort: an old logo file left behind is harmless, so a failure here is only logged. */
  private async removeFile(url: string): Promise<void> {
    const marker = `/${BUCKET}/`;
    const index = url.indexOf(marker);
    if (index === -1) {
      return;
    }
    const { error } = await this.supabase.client.storage.from(BUCKET).remove([url.slice(index + marker.length)]);
    if (error) {
      console.error('Could not remove the old logo file.', error);
    }
  }
}

/**
 * Why a logo file is not acceptable, or null when it is. The bucket enforces the same limits.
 */
export function logoProblem(file: File): string | null {
  if (!(file.type in LOGO_TYPES)) {
    return 'Use a PNG, JPEG or WebP image.';
  }
  if (file.size > MAX_LOGO_BYTES) {
    return 'The logo must be 1 MB or smaller.';
  }
  return null;
}

/**
 * User-facing text for a failed branding save.
 */
export function settingsErrorMessage(error: unknown): string {
  const message = String((error as { message?: unknown } | null)?.message ?? '');
  const code = (error as { code?: unknown } | null)?.code;
  if (message === 'Use a PNG, JPEG or WebP image.' || message === 'The logo must be 1 MB or smaller.') {
    return message;
  }
  if (code === '42501' || /row-level security|not authorized|Unauthorized/i.test(message)) {
    return 'You are not allowed to change the branding.';
  }
  return 'The branding could not be saved. Try again.';
}
