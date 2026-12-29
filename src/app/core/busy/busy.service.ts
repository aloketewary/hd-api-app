import { Injectable, computed, signal } from '@angular/core';

interface BusyEntry {
  readonly message: string;
}

/**
 * Tracks work the person must not interrupt, such as sending an invitation or uploading a file.
 * While any work is running, BusyOverlayComponent covers the screen with a spinner and the message.
 * Call `start` before the work and the returned function when it ends, in a `finally` block.
 */
@Injectable({ providedIn: 'root' })
export class Busy {
  private readonly entries = signal<readonly BusyEntry[]>([]);

  /** The message of the newest running work, or null when nothing is running. */
  readonly message = computed(() => this.entries().at(-1)?.message ?? null);
  readonly active = computed(() => this.entries().length > 0);

  /** @returns a function that ends this work. Calling it twice does nothing. */
  start(message: string): () => void {
    const entry: BusyEntry = { message };
    this.entries.update(list => [...list, entry]);
    return () => this.entries.update(list => list.filter(item => item !== entry));
  }
}
