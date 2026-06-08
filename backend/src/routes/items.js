const express = require('express');
const fs = require('fs');
const path = require('path');
const router = express.Router();

const DATA_PATH = path.join(__dirname, '../../../data/items.json');

/**
 * Reads and parses the items data file asynchronously.
 * @returns {Promise<Array>} Parsed array of item objects.
 */
async function readData() {
  const raw = await fs.promises.readFile(DATA_PATH, 'utf8');
  return JSON.parse(raw);
}

/**
 * Writes the items array back to the data file asynchronously.
 * @param {Array} data - Array of item objects to persist.
 * @returns {Promise<void>}
 */
async function writeData(data) {
  await fs.promises.writeFile(DATA_PATH, JSON.stringify(data, null, 2), 'utf8');
}

/**
 * GET /api/items
 * Returns a paginated, optionally filtered list of items.
 *
 * Query params:
 *   q     {string}  - case-insensitive substring search on item name
 *   page  {number}  - 1-based page number (default: 1)
 *   limit {number}  - items per page, 1-100 (default: 20)
 */
router.get('/', async (req, res, next) => {
  try {
    const { q, page: pageStr, limit: limitStr } = req.query;

    // Validate and parse pagination params
    const page = pageStr !== undefined ? parseInt(pageStr, 10) : 1;
    const limit = limitStr !== undefined ? parseInt(limitStr, 10) : 20;

    if (
      isNaN(page) || page < 1 ||
      isNaN(limit) || limit < 1 || limit > 100
    ) {
      return res.status(400).json({ error: 'Invalid pagination parameters' });
    }

    const data = await readData();

    // Filter first so total reflects filtered count
    let filtered = data;
    if (q && q.trim()) {
      const term = q.trim().toLowerCase();
      filtered = data.filter(item =>
        item.name.toLowerCase().includes(term)
      );
    }

    const total = filtered.length;
    const totalPages = Math.ceil(total / limit);
    const offset = (page - 1) * limit;
    const items = filtered.slice(offset, offset + limit);

    res.json({ items, total, page, limit, totalPages });
  } catch (err) {
    next(err);
  }
});

/**
 * GET /api/items/:id
 * Returns a single item by numeric ID.
 * @param {string} req.params.id - Item ID.
 */
router.get('/:id', async (req, res, next) => {
  try {
    const data = await readData();
    const item = data.find(i => i.id === parseInt(req.params.id, 10));

    if (!item) {
      const err = new Error('Item not found');
      err.status = 404;
      throw err;
    }

    res.json(item);
  } catch (err) {
    next(err);
  }
});

/**
 * POST /api/items
 * Creates a new item and persists it to the data file.
 * Body must include at least { name, category, price }.
 *
 * After writing, the stats cache is explicitly invalidated so that
 * GET /api/stats reflects the new item immediately, without waiting
 * for the fs.watch event or the 30-second TTL to expire.
 */
router.post('/', async (req, res, next) => {
  try {
    const { name, category, price } = req.body;

    if (!name || !category || price === undefined) {
      return res.status(400).json({
        error: 'Request body must include name, category, and price',
      });
    }

    const data = await readData();
    const item = { id: Date.now(), name, category, price: Number(price) };
    data.push(item);
    await writeData(data);

    // Eagerly bust the stats cache so the next GET /api/stats is fresh.
    // This closes the small window between the file write and the fs.watch
    // change event firing in stats.js.
    const statsRouter = require('./stats');
    statsRouter.invalidateCache();

    res.status(201).json(item);
  } catch (err) {
    next(err);
  }
});

module.exports = router;
