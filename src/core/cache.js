/**
 * Bounded Least-Recently-Used (LRU) cache with deterministic Time-To-Live (TTL) expiry.
 */
export class LruTtlCache {
  /**
   * @param {object} [options]
   * @param {number} [options.maxEntries=60] - Maximum retained entries before oldest eviction.
   * @param {number} [options.ttlMs=300000] - Entry lifetime in milliseconds.
   * @param {() => number} [options.nowFn] - Clock function (injectable for unit tests).
   */
  constructor({ maxEntries = 60, ttlMs = 300000, nowFn = () => Date.now() } = {}) {
    this.maxEntries = maxEntries;
    this.ttlMs = ttlMs;
    this.nowFn = nowFn;
    this.map = new Map();
  }

  /** @returns {number} Active entry count. */
  get size() {
    return this.map.size;
  }

  /**
   * Retrieves a non-expired entry and promotes it to most-recently-used.
   * @param {string} key
   * @returns {unknown} Cached value or undefined.
   */
  get(key) {
    const entry = this.map.get(key);
    if (!entry) {
      return undefined;
    }
    if (this.nowFn() > entry.expiresAt) {
      this.map.delete(key);
      return undefined;
    }
    this.map.delete(key);
    this.map.set(key, entry);
    return entry.value;
  }

  /**
   * Inserts or updates a cache entry and evicts the least-recently-used key when at capacity.
   * @param {string} key
   * @param {unknown} value
   * @returns {this}
   */
  set(key, value) {
    if (this.map.has(key)) {
      this.map.delete(key);
    } else if (this.map.size >= this.maxEntries) {
      const oldestKey = this.map.keys().next().value;
      this.map.delete(oldestKey);
    }
    this.map.set(key, {
      value,
      expiresAt: this.nowFn() + this.ttlMs
    });
    return this;
  }

  /** Removes all cached entries. */
  clear() {
    this.map.clear();
  }
}
