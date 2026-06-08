const request = require('supertest');
const fs = require('fs');
const path = require('path');

// Mock the fs module before requiring the app
jest.mock('fs', () => {
  const actual = jest.requireActual('fs');
  return {
    ...actual,
    promises: {
      ...actual.promises,
      readFile: jest.fn(),
      writeFile: jest.fn(),
    },
    watch: jest.fn(() => ({ close: jest.fn() })),
  };
});

const app = require('../index');

const SAMPLE_ITEMS = [
  { id: 1, name: 'Laptop Pro', category: 'Electronics', price: 2499 },
  { id: 2, name: 'Noise Cancelling Headphones', category: 'Electronics', price: 399 },
  { id: 3, name: 'Ultra-Wide Monitor', category: 'Electronics', price: 999 },
  { id: 4, name: 'Ergonomic Chair', category: 'Furniture', price: 799 },
  { id: 5, name: 'Standing Desk', category: 'Furniture', price: 1199 },
];

beforeEach(() => {
  jest.clearAllMocks();
  // Reset stats cache between tests so each suite starts with a cold cache
  const statsRouter = require('../routes/stats');
  if (statsRouter.invalidateCache) statsRouter.invalidateCache();
});

afterAll(() => {
  // Close the fs.watch watcher opened in stats.js to prevent Jest's
  // "open handles" warning after the test suite finishes.
  const statsRouter = require('../routes/stats');
  if (statsRouter.closeWatcher) statsRouter.closeWatcher();
});

// ─── GET /api/items ──────────────────────────────────────────────────────────

describe('GET /api/items', () => {
  it('returns 200 and an array of items with pagination envelope', async () => {
    fs.promises.readFile.mockResolvedValue(JSON.stringify(SAMPLE_ITEMS));

    const res = await request(app).get('/api/items');

    expect(res.status).toBe(200);
    expect(res.body).toHaveProperty('items');
    expect(Array.isArray(res.body.items)).toBe(true);
    expect(res.body).toHaveProperty('total', 5);
    expect(res.body).toHaveProperty('page', 1);
    expect(res.body).toHaveProperty('totalPages');
  });

  it('filters items by q param (case-insensitive)', async () => {
    fs.promises.readFile.mockResolvedValue(JSON.stringify(SAMPLE_ITEMS));

    const res = await request(app).get('/api/items?q=laptop');

    expect(res.status).toBe(200);
    expect(res.body.items).toHaveLength(1);
    expect(res.body.items[0].name).toBe('Laptop Pro');
    expect(res.body.total).toBe(1);
  });

  it('paginates correctly — page 2 with limit 2', async () => {
    fs.promises.readFile.mockResolvedValue(JSON.stringify(SAMPLE_ITEMS));

    const res = await request(app).get('/api/items?page=2&limit=2');

    expect(res.status).toBe(200);
    expect(res.body.items).toHaveLength(2);
    expect(res.body.page).toBe(2);
    expect(res.body.items[0].id).toBe(3); // 3rd item
  });

  it('returns empty items array when q matches nothing', async () => {
    fs.promises.readFile.mockResolvedValue(JSON.stringify(SAMPLE_ITEMS));

    const res = await request(app).get('/api/items?q=zzznomatch');

    expect(res.status).toBe(200);
    expect(res.body.items).toHaveLength(0);
    expect(res.body.total).toBe(0);
  });

  it('returns 400 for invalid page param', async () => {
    const res = await request(app).get('/api/items?page=abc');

    expect(res.status).toBe(400);
    expect(res.body).toHaveProperty('error', 'Invalid pagination parameters');
  });

  it('returns 400 for limit > 100', async () => {
    const res = await request(app).get('/api/items?limit=999');

    expect(res.status).toBe(400);
    expect(res.body).toHaveProperty('error', 'Invalid pagination parameters');
  });

  it('returns 500 when data file is missing', async () => {
    fs.promises.readFile.mockRejectedValue(
      Object.assign(new Error('ENOENT'), { code: 'ENOENT' })
    );

    const res = await request(app).get('/api/items');

    expect(res.status).toBe(500);
    expect(res.body).toHaveProperty('error', 'Internal server error');
  });
});

// ─── GET /api/items/:id ──────────────────────────────────────────────────────

describe('GET /api/items/:id', () => {
  it('returns the correct item by id', async () => {
    fs.promises.readFile.mockResolvedValue(JSON.stringify(SAMPLE_ITEMS));

    const res = await request(app).get('/api/items/2');

    expect(res.status).toBe(200);
    expect(res.body.id).toBe(2);
    expect(res.body.name).toBe('Noise Cancelling Headphones');
  });

  it('returns 404 for unknown id', async () => {
    fs.promises.readFile.mockResolvedValue(JSON.stringify(SAMPLE_ITEMS));

    const res = await request(app).get('/api/items/9999');

    expect(res.status).toBe(404);
    expect(res.body).toHaveProperty('error', 'Item not found');
  });
});

// ─── GET /api/stats ──────────────────────────────────────────────────────────

describe('GET /api/stats', () => {
  it('returns 200 with total and averagePrice', async () => {
    fs.promises.readFile.mockResolvedValue(JSON.stringify(SAMPLE_ITEMS));

    const res = await request(app).get('/api/stats');

    expect(res.status).toBe(200);
    expect(res.body).toHaveProperty('total', 5);
    expect(res.body).toHaveProperty('averagePrice');
    expect(typeof res.body.averagePrice).toBe('number');
  });

  it('sets X-Cache: MISS on first request', async () => {
    fs.promises.readFile.mockResolvedValue(JSON.stringify(SAMPLE_ITEMS));

    const res = await request(app).get('/api/stats');

    expect(res.headers['x-cache']).toBe('MISS');
  });

  it('sets X-Cache: HIT on second request (cache works)', async () => {
    fs.promises.readFile.mockResolvedValue(JSON.stringify(SAMPLE_ITEMS));

    await request(app).get('/api/stats'); // prime the cache
    const res = await request(app).get('/api/stats');

    expect(res.headers['x-cache']).toBe('HIT');
    // readFile should only have been called once despite two requests
    expect(fs.promises.readFile).toHaveBeenCalledTimes(1);
  });

  it('returns 500 when data file is missing', async () => {
    fs.promises.readFile.mockRejectedValue(
      Object.assign(new Error('ENOENT'), { code: 'ENOENT' })
    );

    const res = await request(app).get('/api/stats');

    expect(res.status).toBe(500);
    expect(res.body).toHaveProperty('error', 'Internal server error');
  });
});

// ─── POST /api/items ─────────────────────────────────────────────────────────

describe('POST /api/items', () => {
  it('creates a new item and returns 201', async () => {
    fs.promises.readFile.mockResolvedValue(JSON.stringify(SAMPLE_ITEMS));
    fs.promises.writeFile.mockResolvedValue(undefined);

    const res = await request(app)
      .post('/api/items')
      .send({ name: 'New Gadget', category: 'Electronics', price: 99 });

    expect(res.status).toBe(201);
    expect(res.body).toHaveProperty('id');
    expect(res.body.name).toBe('New Gadget');
  });

  it('returns 400 when required fields are missing', async () => {
    const res = await request(app)
      .post('/api/items')
      .send({ name: 'Incomplete' });

    expect(res.status).toBe(400);
    expect(res.body).toHaveProperty('error');
  });
});
