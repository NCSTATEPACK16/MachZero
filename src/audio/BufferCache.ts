/**
 * The song buffer cache (IMPLEMENTATION §M6b, §M6.5: ≤ 100 MB). Pure bookkeeping: entries by id with their bytes,
 * least recently used first out. `pin` keeps an entry (the song playing, one fading out, one being prepared); pins
 * count, and may come before the entry arrives. A put that cannot fit beside the pinned entries is refused, so the
 * total never exceeds the budget.
 */
export const CACHE_BYTES = 100 * 1024 * 1024;
/**
 * The SFX presets' share of the 100 MB (§M6.5: ≤ 3 MB, the sfxr test holds them to it). The music cache gets the
 * rest, so songs, stingers and presets together stay within the budget (M6c: with all ten songs written, the music
 * alone fills its cache).
 */
export const PRESET_BYTES = 3 * 1024 * 1024;
/** M6d: one world's ambience and the crowd (`AmbiencePlayer.AMBIENCE_BYTES`, 2 MB) come out of the music's share too. */
export const AMBIENCE_SHARE = 2 * 1024 * 1024;
/** M6d: v1's sounds, rendered once at V1_RATE (`sfx/v1Render.ts`: 17.7 s in all, 2.3 MB), the same way. */
export const V1_SHARE = 2.5 * 1024 * 1024;
/**
 * BF.3: the beta feedback's wall sounds (the impacts' 3 × 3 variants, the scrape and sparks loops, the `wall.*`
 * presets), rendered with the presets but held to their own 1.5 MB (the owner's call, 2026-12-12), the same way.
 */
export const BF_SHARE = 1.5 * 1024 * 1024;
export const MUSIC_CACHE_BYTES = CACHE_BYTES - PRESET_BYTES - AMBIENCE_SHARE - V1_SHARE - BF_SHARE;

export class BufferCache<T> {
  private readonly entries = new Map<string, { value: T; bytes: number }>();
  private readonly pins = new Map<string, number>();
  bytes = 0;

  constructor(
    readonly budget = CACHE_BYTES,
    private readonly onEvict: ((id: string, value: T) => void) | null = null,
  ) {}

  has(id: string): boolean {
    return this.entries.has(id);
  }

  /** The entry, made the most recently used. */
  get(id: string): T | undefined {
    const e = this.entries.get(id);
    if (!e) return undefined;
    this.entries.delete(id);
    this.entries.set(id, e);
    return e.value;
  }

  /** Store `value` (most recent), evicting the least recently used unpinned entries until it fits. */
  put(id: string, value: T, bytes: number): { stored: boolean; evicted: string[] } {
    const old = this.entries.get(id);
    const base = this.bytes - (old?.bytes ?? 0);
    let pinnedBytes = 0;
    for (const [k, e] of this.entries) if (k !== id && this.pinned(k)) pinnedBytes += e.bytes;
    if (pinnedBytes + bytes > this.budget) return { stored: false, evicted: [] };
    if (old) {
      this.entries.delete(id);
      this.bytes = base;
    }
    const evicted: string[] = [];
    for (const [k, e] of this.entries) {
      if (this.bytes + bytes <= this.budget) break;
      if (this.pinned(k)) continue;
      this.entries.delete(k);
      this.bytes -= e.bytes;
      evicted.push(k);
      this.onEvict?.(k, e.value);
    }
    this.entries.set(id, { value, bytes });
    this.bytes += bytes;
    return { stored: true, evicted };
  }

  delete(id: string): T | undefined {
    const e = this.entries.get(id);
    if (!e) return undefined;
    this.entries.delete(id);
    this.bytes -= e.bytes;
    return e.value;
  }

  pin(id: string): void {
    this.pins.set(id, (this.pins.get(id) ?? 0) + 1);
  }

  unpin(id: string): void {
    const n = (this.pins.get(id) ?? 0) - 1;
    if (n > 0) this.pins.set(id, n);
    else this.pins.delete(id);
  }

  pinned(id: string): boolean {
    return (this.pins.get(id) ?? 0) > 0;
  }

  ids(): string[] {
    return [...this.entries.keys()];
  }
}
