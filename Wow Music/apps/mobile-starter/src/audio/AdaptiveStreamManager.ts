/**
 * Adaptive Bitrate (ABR) & Offline Cache Resilience Manager
 *
 * Handles:
 *  - Automatic tier downgrade after consecutive stalls / poor cellular links
 *  - Exponential backoff with jitter for transient network drops
 *  - LRU offline cache eviction honoring pinned downloads & storage quota
 *  - Offline licensing lease expiration checks
 */

import type { AudioQuality } from './usePlayerStore';

const TIER_ORDER: AudioQuality[] = ['data_saver', 'normal', 'high', 'lossless'];

export interface CachedTrackEntry {
  trackId: string;
  quality: AudioQuality;
  sizeBytes: number;
  lastPlayedAt: number;
  pinned: boolean;
  leaseExpiresAt: number;
}

export class AdaptiveStreamManager {
  private consecutiveStalls = 0;

  recordStall(currentTier: AudioQuality): AudioQuality {
    this.consecutiveStalls += 1;
    if (this.consecutiveStalls >= 2) {
      this.consecutiveStalls = 0;
      const idx = TIER_ORDER.indexOf(currentTier);
      return TIER_ORDER[Math.max(0, idx - 1)];
    }
    return currentTier;
  }

  recordHealthyBuffer(): void {
    this.consecutiveStalls = 0;
  }

  async fetchWithRetry<T>(task: () => Promise<T>, maxRetries = 4): Promise<T> {
    let attempt = 0;
    while (true) {
      try {
        return await task();
      } catch (err) {
        if (attempt >= maxRetries) throw err;
        const baseDelay = Math.min(8000, 500 * Math.pow(2, attempt));
        const jitter = Math.random() * 250;
        await new Promise((r) => setTimeout(r, baseDelay + jitter));
        attempt += 1;
      }
    }
  }

  computeEvictions(entries: CachedTrackEntry[], maxQuotaBytes: number, now = Date.now()): string[] {
    const expired = entries.filter((e) => e.leaseExpiresAt <= now).map((e) => e.trackId);
    const remaining = entries.filter((e) => e.leaseExpiresAt > now);
    let totalBytes = remaining.reduce((sum, e) => sum + e.sizeBytes, 0);

    const toEvict = [...expired];
    if (totalBytes > maxQuotaBytes) {
      // Evict oldest unpinned entries first (LRU)
      const candidates = remaining
        .filter((e) => !e.pinned)
        .sort((a, b) => a.lastPlayedAt - b.lastPlayedAt);
      for (const item of candidates) {
        if (totalBytes <= maxQuotaBytes) break;
        toEvict.push(item.trackId);
        totalBytes -= item.sizeBytes;
      }
    }
    return toEvict;
  }
}
