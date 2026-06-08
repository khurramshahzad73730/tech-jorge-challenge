import React, { useEffect, useState } from 'react';
import { useParams, useNavigate, Link } from 'react-router-dom';

/**
 * ItemDetail page — fetches and displays a single item.
 * Uses AbortController to avoid setState on unmounted component.
 */
function ItemDetail() {
  const { id } = useParams();
  const navigate = useNavigate();

  const [item, setItem] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  useEffect(() => {
    const controller = new AbortController();

    const load = async () => {
      try {
        const res = await fetch(`/api/items/${id}`, {
          signal: controller.signal,
        });
        if (res.status === 404) {
          navigate('/', { replace: true });
          return;
        }
        if (!res.ok) throw new Error(`Server error ${res.status}`);
        const data = await res.json();
        setItem(data);
      } catch (err) {
        if (err.name === 'AbortError') return;
        setError(err.message);
      } finally {
        setLoading(false);
      }
    };

    load();
    return () => controller.abort();
  }, [id, navigate]);

  if (loading) {
    return (
      <main className="detail-page">
        <div className="detail-card detail-card--skeleton" aria-busy="true" aria-label="Loading item">
          <div className="skeleton-line skeleton-line--title" />
          <div className="skeleton-line" />
          <div className="skeleton-line" />
        </div>
      </main>
    );
  }

  if (error) {
    return (
      <main className="detail-page">
        <div className="state-banner state-banner--error" role="alert">{error}</div>
        <Link to="/" className="back-link">← Back to items</Link>
      </main>
    );
  }

  if (!item) return null;

  return (
    <main className="detail-page">
      <Link to="/" className="back-link">← Back to items</Link>
      <article className="detail-card">
        <h2 className="detail-card__name">{item.name}</h2>
        <dl className="detail-card__fields">
          <div className="detail-card__row">
            <dt>Category</dt>
            <dd>{item.category}</dd>
          </div>
          <div className="detail-card__row">
            <dt>Price</dt>
            <dd>${item.price.toLocaleString()}</dd>
          </div>
          <div className="detail-card__row">
            <dt>ID</dt>
            <dd>{item.id}</dd>
          </div>
        </dl>
      </article>
    </main>
  );
}

export default ItemDetail;
