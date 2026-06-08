# Solution

## Approach

### Backend

**Blocking I/O (`src/routes/items.js`)**
All `fs.readFileSync` and `fs.writeFileSync` calls were replaced with `fs.promises.readFile` / `fs.promises.writeFile`. Every route handler is now `async` with `await`. Errors propagate to the global Express error handler via `next(err)`, which responds with a structured JSON body `{ error: "..." }` and the appropriate HTTP status code. This means the event loop is never blocked waiting on disk I/O and the server can handle concurrent requests normally.

**Stats cache (`src/routes/stats.js`)**
A lightweight in-memory cache object (`statsCache`) stores the computed result and a `Date.now()` timestamp. On each request the handler checks whether the cached value exists and whether `Date.now() - updatedAt < STATS_TTL_MS` (30 s). If so it responds immediately with `X-Cache: HIT`. On a miss it reads the file, recomputes, updates the cache, and responds with `X-Cache: MISS`.

In addition to the TTL, `fs.watch` listens on the data file. On a `change` event the cache is immediately invalidated so the next POST to `/api/items` is reflected in stats without waiting up to 30 s. `fs.watch` setup is wrapped in `try/catch` so the server degrades gracefully (TTL only) on environments where it is unavailable.

`invalidateCache` is exported so tests can reset state between runs without needing to manipulate timers.

**Tests (`src/__tests__/items.test.js`)**
`fs.promises.readFile` and `fs.promises.writeFile` are mocked with `jest.mock('fs')` at the top of the test file. The Express `app` (not `server`) is exported from `src/index.js` and mounted with `supertest`. Tests cover: 200 with pagination envelope, search filtering, page slicing, 400 on invalid params, 500 on file read failure, X-Cache header behaviour, 404 for unknown IDs, and POST validation.

---

### Frontend

**Memory leak fix (`Items.js`)**
The `active` boolean flag pattern in the original code did not actually cancel the in-flight request — it only guarded `setState`, but the fetch still ran to completion and held a closure reference. Replaced with `AbortController`: the controller's signal is passed to `fetch`, and the effect cleanup function calls `controller.abort()`. On unmount the browser cancels the network request entirely. An `AbortError` caught in the catch block is silently ignored since it is expected, not an application error.

**Pagination & search**
URL search params (`useSearchParams`) are the single source of truth for `page` and `q`. This means the state survives page refresh and browser back/forward works correctly. The search input is controlled locally (`inputValue`) and debounced by 300 ms before writing to the URL to avoid firing a request on every keystroke. Changing the search term resets `page` to 1 so users never land on a page that no longer exists for the new query.

The server returns `{ items, total, page, limit, totalPages }` from `GET /api/items` so the client has all the information it needs to render pagination controls. Filtering is applied server-side before slicing, so `total` always reflects the filtered count.

**Virtualization (`react-window`)**
`FixedSizeList` from `react-window` replaces the plain `Array.map` render. Only the visible rows are in the DOM at any time; the library recycles DOM nodes as the user scrolls. `itemSize` is set to 56 px to match the actual rendered row height. `FixedSizeList` is used (rather than `VariableSizeList`) because all rows have a uniform layout.

**UI/UX polish**
- Search input has a visually-hidden `<label>` so screen readers announce it correctly.
- Pagination buttons use `aria-label` values ("Previous page", "Next page") and are `disabled` at the boundaries.
- Loading state renders 8 skeleton rows with a CSS shimmer animation instead of a spinner, giving users a layout preview.
- Error state shows a red banner with a Retry button that resets state and re-triggers the effect via a `retryKey` counter.
- Empty state shows a centred message when filtered results are zero.
- The controls bar is `position: sticky` so search and result count stay visible while scrolling.
- All interactive elements have visible `:focus-visible` rings for keyboard navigation.

---

## Trade-offs

| Decision | Chosen | Alternative | Why |
|---|---|---|---|
| Stats cache store | In-process memory | Redis / Memcached | Zero extra infrastructure; acceptable for a single-process server. Cache is lost on restart, which is fine for derived/computable data. |
| Cache invalidation | TTL + fs.watch | TTL only | `fs.watch` gives immediate freshness after a write. Downside: `fs.watch` is not reliable across all platforms (e.g. network filesystems); TTL fallback covers that. |
| Virtualisation | `FixedSizeList` | `VariableSizeList` | All rows are uniform height so `FixedSizeList` is simpler and faster. `VariableSizeList` would be needed if rows contained multi-line descriptions. |
| URL state for pagination | `useSearchParams` | React state only | URL state means deep-linking and browser history work for free. The trade-off is slightly more complex state synchronisation between the input and the URL. |
| Debounce duration | 300 ms | 0 ms / 500 ms | 300 ms is the conventional sweet spot — fast enough to feel responsive, slow enough to avoid flooding the server on fast typing. |
| AbortController vs isMounted | AbortController | `isMounted` flag | AbortController actually cancels the network request; `isMounted` only suppresses the state update but the request still completes and holds memory until it does. |

---

## Known limitations

- **No authentication** — the API is fully open; any client can POST new items.
- **No write-through cache** — after `POST /api/items` the stats cache is invalidated by `fs.watch`, but there is a small window (a few milliseconds) between the write completing and the watch event firing where stale stats could be served.
- **Single-process cache** — the in-memory cache is not shared across multiple Node.js processes or workers. Deploying behind a process manager (PM2 cluster mode) would require a shared store.
- **react-window and native find-in-page** — virtualised lists only render visible rows, so the browser's Ctrl+F find-in-page will not find items that are currently off-screen.
- **No E2E tests** — coverage is at the unit/integration level (Jest + supertest + Testing Library). Cypress or Playwright tests were out of scope.

---

## Bug Fixes Applied (post-review)

| # | File | Issue | Fix |
|---|---|---|---|
| 1 | `frontend/package.json` | `"jest": { "setupFilesAfterFramework": [...] }` — not a valid CRA/Jest key; silently ignored, causing `@testing-library/jest-dom` matchers to not be registered and all `toBeInTheDocument()` assertions to fail | Removed the invalid `jest` block entirely. CRA automatically loads `src/setupTests.js`, so no configuration override is needed. |
| 2 | `backend/src/routes/stats.js` | `fs.watch` watcher created at module load time but never stored or closed, causing Jest "open handles" warnings across test suites | Stored the watcher in a module-level `watcher` variable; exported `closeWatcher()` so tests can call it in `afterAll`. |
| 3 | `backend/src/routes/items.js` | `POST /api/items` did not explicitly invalidate the stats cache after writing; relied solely on `fs.watch` change event which has a small latency window | Added `statsRouter.invalidateCache()` call immediately after `writeData()` to eagerly bust the cache, eliminating the stale-read window. |
| 4 | `frontend/src/pages/Items.js` | `debounceTimer` ref was cleared on each keystroke but never cleaned up on unmount; if the user navigated away within the 300 ms window the timeout would fire against an unmounted component | Added a dedicated `useEffect` with an empty dependency array whose cleanup calls `clearTimeout(debounceTimer.current)` on unmount. |
| 5 | `backend/src/utils/stats.js` | `mean()` utility was dead code — exported but never imported by any route | Imported and used in `computeStats()` inside `stats.js` route; also added an empty-array guard (`if arr.length === 0 return 0`) to prevent `NaN` propagation. |
