import { Injectable, computed, inject, signal } from '@angular/core';
import { Subject } from 'rxjs';
import { SupabaseService } from '../supabase.service';

/** A location the signed-in person may sell from. */
export interface LocationOption {
  id: string;
  name: string;
  kind: 'store' | 'warehouse';
}

export const LOCATION_KEY = 'hd.bill-location';

/**
 * The location the person is working at. The header switcher changes it and the counter pages (new bill, new quotation,
 * collecting credit payments) read it, so a person who bills at several locations picks once.
 *
 * list_my_locations already returns only the active locations the person may use (every one for someone with all
 * locations, the assigned ones for everyone else), so a person with one location never gets a choice.
 */
@Injectable({ providedIn: 'root' })
export class LocationContext {
  private readonly supabase = inject(SupabaseService);
  private inflight: Promise<void> | null = null;

  /** Emits the new id when the person switches location, from the header or from a page. */
  readonly changed = new Subject<string>();

  readonly locations = signal<LocationOption[]>([]);
  readonly selectedId = signal('');
  readonly loading = signal(false);
  readonly loaded = signal(false);
  readonly failed = signal(false);
  /** Why the location cannot change right now, for example a bill is half made. Null when it can. */
  readonly lockReason = signal<string | null>(null);

  readonly selected = computed(() => this.locations().find(location => location.id === this.selectedId()) ?? null);
  /** True when the person has more than one location to choose from. */
  readonly hasChoice = computed(() => this.locations().length > 1);

  /**
   * Loads the person's locations once, then keeps them. Pass force to read them again, for example after Try again.
   * Never throws: a failure sets `failed` so the caller can show a message and retry.
   */
  load(force = false): Promise<void> {
    if (this.inflight) {
      return this.inflight;
    }
    if (this.loaded() && !force) {
      return Promise.resolve();
    }
    this.loading.set(true);
    this.failed.set(false);
    this.inflight = this.read().finally(() => {
      this.loading.set(false);
      this.inflight = null;
    });
    return this.inflight;
  }

  /** Switches location. Ignored for an unknown id or while the location is locked. */
  select(id: string): void {
    if (this.lockReason() || id === this.selectedId() || !this.locations().some(location => location.id === id)) {
      return;
    }
    this.selectedId.set(id);
    localStorage.setItem(LOCATION_KEY, id);
    this.changed.next(id);
  }

  lock(reason: string | null): void {
    this.lockReason.set(reason);
  }

  /** Forgets everything. Called at sign-out so the next person never sees the previous person's locations. */
  reset(): void {
    this.locations.set([]);
    this.selectedId.set('');
    this.loaded.set(false);
    this.failed.set(false);
    this.lockReason.set(null);
  }

  private async read(): Promise<void> {
    try {
      const { data, error } = await this.supabase.rpc('list_my_locations');
      if (error) {
        throw error;
      }
      const rows: LocationOption[] = ((data ?? []) as any[]).map(row => ({
        id: row.id,
        name: row.name,
        kind: row.kind === 'warehouse' ? 'warehouse' : 'store'
      }));
      this.locations.set(rows);
      const saved = localStorage.getItem(LOCATION_KEY);
      this.selectedId.set(rows.find(row => row.id === saved)?.id ?? rows[0]?.id ?? '');
      this.loaded.set(true);
    } catch (error) {
      console.error('Could not load locations.', error);
      this.failed.set(true);
    }
  }
}
