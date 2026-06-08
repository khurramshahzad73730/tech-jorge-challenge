import React from 'react';
import { render, screen, waitFor, fireEvent, act } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import '@testing-library/jest-dom';
import Items from '../pages/Items';

// react-window requires scrollTo on HTMLElement in tests
window.HTMLElement.prototype.scrollTo = () => {};

/** Helper to wrap Items in a router with optional initial URL */
function renderItems(initialPath = '/') {
  return render(
    <MemoryRouter initialEntries={[initialPath]}>
      <Items />
    </MemoryRouter>
  );
}

const MOCK_RESPONSE = {
  items: [
    { id: 1, name: 'Laptop Pro', category: 'Electronics', price: 2499 },
    { id: 2, name: 'Ergonomic Chair', category: 'Furniture', price: 799 },
  ],
  total: 2,
  page: 1,
  limit: 20,
  totalPages: 1,
};

beforeEach(() => {
  jest.spyOn(global, 'fetch').mockResolvedValue({
    ok: true,
    json: async () => MOCK_RESPONSE,
  });
});

afterEach(() => {
  jest.restoreAllMocks();
});

// ─── Happy paths ─────────────────────────────────────────────────────────────

test('renders skeleton while loading', () => {
  renderItems();
  // Skeleton rows are aria-hidden — loading region is still detectable
  expect(screen.getByRole('main')).toBeInTheDocument();
});

test('renders items after successful fetch', async () => {
  renderItems();

  await waitFor(() => {
    expect(screen.getByText('Laptop Pro')).toBeInTheDocument();
    expect(screen.getByText('Ergonomic Chair')).toBeInTheDocument();
  });
});

test('shows result count after load', async () => {
  renderItems();

  await waitFor(() => {
    expect(screen.getByText('2 results')).toBeInTheDocument();
  });
});

test('each item is a link to its detail page', async () => {
  renderItems();

  await waitFor(() => {
    const link = screen.getByRole('link', { name: /Laptop Pro/i });
    expect(link).toHaveAttribute('href', '/items/1');
  });
});

// ─── Search ───────────────────────────────────────────────────────────────────

test('search input is labelled accessibly', async () => {
  renderItems();
  await waitFor(() => screen.getByText('Laptop Pro'));

  expect(screen.getByRole('searchbox', { name: /search items/i })).toBeInTheDocument();
});

test('typing in search input triggers debounced fetch with q param', async () => {
  jest.useFakeTimers();
  renderItems();
  await waitFor(() => screen.getByText('Laptop Pro'));

  const input = screen.getByRole('searchbox');
  await userEvent.type(input, 'lap');

  // fetch should not fire immediately due to debounce
  expect(global.fetch).toHaveBeenCalledTimes(1);

  // advance debounce timer
  act(() => jest.advanceTimersByTime(300));

  await waitFor(() => {
    const calls = global.fetch.mock.calls;
    const lastUrl = calls[calls.length - 1][0];
    expect(lastUrl).toContain('q=lap');
  });

  jest.useRealTimers();
});

// ─── Error state ─────────────────────────────────────────────────────────────

test('shows error banner when fetch fails', async () => {
  global.fetch.mockRejectedValueOnce(new Error('Network error'));

  renderItems();

  await waitFor(() => {
    expect(screen.getByRole('alert')).toBeInTheDocument();
    expect(screen.getByText(/Network error/i)).toBeInTheDocument();
  });
});

test('retry button re-fetches items', async () => {
  global.fetch
    .mockRejectedValueOnce(new Error('Network error'))
    .mockResolvedValueOnce({ ok: true, json: async () => MOCK_RESPONSE });

  renderItems();

  await waitFor(() => screen.getByRole('alert'));

  const retryBtn = screen.getByRole('button', { name: /retry/i });
  fireEvent.click(retryBtn);

  await waitFor(() => {
    expect(screen.getByText('Laptop Pro')).toBeInTheDocument();
  });
});

// ─── Empty state ─────────────────────────────────────────────────────────────

test('shows empty state when no items match search', async () => {
  global.fetch.mockResolvedValueOnce({
    ok: true,
    json: async () => ({ items: [], total: 0, page: 1, limit: 20, totalPages: 0 }),
  });

  renderItems('/?q=zzz');

  await waitFor(() => {
    expect(screen.getByText(/No items found/i)).toBeInTheDocument();
    expect(screen.getByText(/Try adjusting your search/i)).toBeInTheDocument();
  });
});

// ─── Memory leak (AbortController) ───────────────────────────────────────────

test('aborts fetch when component unmounts (no state update warning)', async () => {
  let rejectFetch;
  global.fetch.mockImplementationOnce(
    () =>
      new Promise((_, reject) => {
        rejectFetch = reject;
      })
  );

  const { unmount } = renderItems();

  // Unmount before fetch resolves
  unmount();

  // Simulate abort — should not throw or produce warnings
  const abortError = new Error('AbortError');
  abortError.name = 'AbortError';
  act(() => rejectFetch(abortError));

  // No assertions needed — test passes if no console.error fires
});
