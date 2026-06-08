const express = require('express');
const fs = require('fs');
const path = require('path');
const router = express.Router();
const { mean } = require('../utils/stats');

const DATA_PATH = path.join(__dirname, '../../../data/items.json');

/** Cache TTL in milliseconds — refresh stats at most every 30 seconds. */
const STATS_TTL_MS = 30_000;

/**
 * In-memory cache for computed stats.
 * @type {{ value: object|null, updatedAt: number }}
 */
let statsCache = {
  value: null,
  updatedAt: 0,
};

/**
 * Invalidates the stats cache immediately.
 * Called by the fs.watch listener when the data file changes,
 * and explicitly after POST /api/items writes a new item.
 */
function invalidateCache() {
  statsCache.value = null;
  statsCache.updatedAt = 0;
}

/**
 * Reference to the active fs.watch watcher.
 * Stored so tests (and graceful shutdown) can call watcher.close()
 * to avoid "too many open file watchers" warnings across test suites.
 * @type {fs.FSWatcher|null}
 */
let watcher = null;

// Watch the data file for changes and bust the cache on every write.
// Wrapped in try/catch so missing fs.watch support degrades to TTL-only.
try {
  watcher = fs.watch(DATA_PATH, (eventType) => {
    if (eventType === 'change') {
      invalidateCache();
    }
  });
} catch (watchErr) {
  console.warn(
    '[stats] fs.watch unavailable — falling back to TTL-only cache:',
    watchErr.message
  );
}

/**
 * Closes the fs.watch watcher if one is active.
 * Call this in tests (afterAll) to prevent open-handle warnings.
 */
function closeWatcher() {
  if (watcher) {
    watcher.close();
    watcher = null;
  }
}

/**
 * Computes stats from a raw items array.
 * Delegates average calculation to the shared mean() utility.
 * @param {Array<{price: number}>} items
 * @returns {{ total: number, averagePrice: number }}
 */
function computeStats(items) {
  const total = items.length;
  const averagePrice = mean(items.map((i) => i.price));
  return { total, averagePrice: Math.round(averagePrice * 100) / 100 };
}

/**
 * GET /api/stats
 * Returns aggregated item statistics.
 * Responds with X-Cache: HIT when serving from cache, MISS on recalculation.
 */
router.get('/', async (req, res, next) => {
  try {
    const now = Date.now();
    const cacheAge = now - statsCache.updatedAt;

    // Serve from cache if valid and within TTL
    if (statsCache.value && cacheAge < STATS_TTL_MS) {
      res.set('X-Cache', 'HIT');
      return res.json(statsCache.value);
    }

    // Cache miss — read file and recompute
    const raw = await fs.promises.readFile(DATA_PATH, 'utf8');
    const items = JSON.parse(raw);
    const stats = computeStats(items);

    // Persist to cache
    statsCache.value = stats;
    statsCache.updatedAt = Date.now();

    res.set('X-Cache', 'MISS');
    res.json(stats);
  } catch (err) {
    next(err);
  }
});

// Export helpers for use in tests and other routes
module.exports = router;
module.exports.invalidateCache = invalidateCache;
module.exports.closeWatcher = closeWatcher;
