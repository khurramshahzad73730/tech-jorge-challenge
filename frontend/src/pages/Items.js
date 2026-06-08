import React, { useCallback, useEffect, useRef, useState } from 'react';
import { FixedSizeList } from 'react-window';
import { Link, useSearchParams } from 'react-router-dom';

/** Number of items per page. */
const PAGE_SIZE = 20;

/** Height (px) of each row in the virtualised list. */
const ROW_HEIGHT = 56;

/** Height (px) of the visible list viewport. */
const LIST_HEIGHT = 560;

// ─── Skeleton row ─────────────────────────────────────────────────────────────

function SkeletonRow({ style }) {
  return (
    <div style={style} className="item-row item-row--skeleton" aria-hidden="true">
      <span className="skeleton-line skeleton-line--name" />
      <span className="skeleton-line skeleton-line--meta" />
    </div>
  );
}

// ─── Virtualised item row ──────────────────────────────────────────────────────

function ItemRow({ index, style, data }) {
  const item = data[index];
  return (
    <div style={style} className="item-row" role="listitem">
      <Link to={`/items/${item.id}`} className="item-link">
        <span className="item-name">{item.name}</span>
        <span className="item-meta">
          {item.category} &middot; ${item.price.toLocaleString()}
        </span>
      </Link>
    </div>
  );
}

// ─── Main component ────────────────────────────────────────────────────────────

/**
 * Items page — paginated, searchable, virtualised list of items.
 *
 * URL state: ?q=<search>&page=<n>
 * Changes to either param trigger a fresh (aborted-safe) fetch.
 */
function Items() {
  const [searchParams, setSearchParams] = useSearchParams();

  // Derive controlled state from URL so browser back/forward works
  const query = searchParams.get('q') || '';
  const page = Math.max(1, parseInt(searchParams.get('page') || '1', 10));

  const [items, setItems] = useState([]);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [retryKey, setRetryKey] = useState(0);

  // Debounce the raw input so we don't fire a request on every keystroke
  const [inputValue, setInputValue] = useState(query);
  const debounceTimer = useRef(null);

  // Keep inputValue in sync when URL changes externally (e.g. back button)
  useEffect(() => {
    setInputValue(query);
  }, [query]);

  // ─── Fetch effect ───────────────────────────────────────────────────────────
  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError(null);

    const params = new URLSearchParams({ page, limit: PAGE_SIZE });
    if (query) params.set('q', query);

    const load = async () => {
      try {
        const res = await fetch(`/api/items?${params}`, {
          signal: controller.signal,
        });
        if (!res.ok) throw new Error(`Server error ${res.status}`);
        const data = await res.json();
        setItems(data.items);
        setTotal(data.total);
        setTotalPages(data.totalPages);
      } catch (err) {
        if (err.name === 'AbortError') return; // component unmounted — ignore
        setError(err.message);
      } finally {
        setLoading(false);
      }
    };

    load();

    // Cleanup: abort in-flight request if query/page changes or component unmounts
    return () => controller.abort();
  }, [query, page, retryKey]);

  // ─── Debounce timer cleanup on unmount ─────────────────────────────────────
  // Clears any pending debounce timeout when the component unmounts so the
  // 300 ms callback never fires against an unmounted component.
  useEffect(() => {
    return () => {
      clearTimeout(debounceTimer.current);
    };
  }, []);

  // ─── Handlers ──────────────────────────────────────────────────────────────

  const handleSearchChange = (e) => {
    const value = e.target.value;
    setInputValue(value);

    clearTimeout(debounceTimer.current);
    debounceTimer.current = setTimeout(() => {
      // Reset to page 1 on new query
      setSearchParams({ q: value, page: 1 });
    }, 300);
  };

  const handleRetry = useCallback(() => {
    setError(null);
    setLoading(true);
    setRetryKey((k) => k + 1);
  }, []);

  const goToPage = useCallback(
    (newPage) => {
      setSearchParams({ q: query, page: newPage });
    },
    [query, setSearchParams]
  );

  // ─── Render states ──────────────────────────────────────────────────────────

  const renderList = () => {
    if (loading) {
      return (
        <div aria-busy="true" aria-label="Loading items">
          {Array.from({ length: 8 }, (_, i) => (
            <SkeletonRow key={i} style={{ height: ROW_HEIGHT }} />
          ))}
        </div>
      );
    }

    if (error) {
      return (
        <div className="state-banner state-banner--error" role="alert">
          <span>{error}</span>
          <button className="retry-btn" onClick={handleRetry}>
            Retry
          </button>
        </div>
      );
    }

    if (items.length === 0) {
      return (
        <div className="state-empty" role="status">
          <span className="state-empty__icon" aria-hidden="true">🔍</span>
          <p className="state-empty__title">No items found</p>
          <p className="state-empty__sub">Try adjusting your search.</p>
        </div>
      );
    }

    return (
      <FixedSizeList
        height={LIST_HEIGHT}
        itemCount={items.length}
        itemSize={ROW_HEIGHT}
        itemData={items}
        width="100%"
        role="list"
        aria-label="Items list"
        className="items-list-fade"
      >
        {ItemRow}
      </FixedSizeList>
    );
  };

  return (
    <main className="items-page">
      <h1 className="items-page__title">Items</h1>

      {/* ── Controls bar (sticky) ─────────────────────────── */}
      <div className="controls-bar">
        <div className="search-field">
          <label htmlFor="search-input" className="sr-only">
            Search items
          </label>
          <span className="search-icon" aria-hidden="true">🔎</span>
          <input
            id="search-input"
            type="search"
            className="search-input"
            placeholder="Search items…"
            value={inputValue}
            onChange={handleSearchChange}
            autoComplete="off"
          />
        </div>

        {!loading && !error && (
          <span className="result-count" aria-live="polite">
            {total} result{total !== 1 ? 's' : ''}
          </span>
        )}
      </div>

      {/* ── List ─────────────────────────────────────────── */}
      {renderList()}

      {/* ── Pagination ───────────────────────────────────── */}
      {!loading && !error && totalPages > 1 && (
        <nav className="pagination" aria-label="Pagination">
          <button
            className="pagination__btn"
            onClick={() => goToPage(page - 1)}
            disabled={page <= 1}
            aria-label="Previous page"
          >
            ← Prev
          </button>

          <span className="pagination__label" aria-current="page">
            Page {page} of {totalPages}
          </span>

          <button
            className="pagination__btn"
            onClick={() => goToPage(page + 1)}
            disabled={page >= totalPages}
            aria-label="Next page"
          >
            Next →
          </button>
        </nav>
      )}
    </main>
  );
}

export default Items;
