import { useMemo, useState } from 'react';

function formatAlertTime(value) {
  const timestamp = Date.parse(value);
  return Number.isFinite(timestamp) ? new Date(timestamp).toLocaleString() : 'Time unavailable';
}

function formatLevel(value) {
  if (value === null || value === undefined || value === '') return '—';
  const level = Number(value);
  return Number.isFinite(level) ? level.toFixed(2) : '—';
}

export default function AlertCenter({
  alerts,
  error,
  loading,
  onMarkRead,
  onMarkAllRead,
  onRemove,
}) {
  const [typeFilter, setTypeFilter] = useState('all');
  const [unreadOnly, setUnreadOnly] = useState(false);
  const unreadCount = alerts.filter((alert) => !alert.readAt).length;
  const visibleAlerts = useMemo(() => alerts.filter((alert) => (
    (typeFilter === 'all' || alert.category === typeFilter)
    && (!unreadOnly || !alert.readAt)
  )), [alerts, typeFilter, unreadOnly]);

  return (
    <section id="panel-alerts" className="alert-center" role="tabpanel" aria-labelledby="tab-alerts">
      <header className="alert-center-header">
        <div>
          <h2>Alerts</h2>
          <p>Confirmed stock and options setups, saved in this browser for this user.</p>
          <p>Chart levels are references only; no order or fill is recorded.</p>
        </div>
        <button type="button" className="secondary-button" onClick={onMarkAllRead} disabled={!unreadCount}>
          Mark all read
        </button>
      </header>

      <div className="alert-center-filters">
        <label>
          Type
          <select value={typeFilter} onChange={(event) => setTypeFilter(event.target.value)}>
            <option value="all">All alerts</option>
            <option value="stock">Stocks</option>
            <option value="option">Options</option>
          </select>
        </label>
        <label className="control-toggle">
          <input type="checkbox" checked={unreadOnly} onChange={(event) => setUnreadOnly(event.target.checked)} />
          Unread only
        </label>
        <span className="alert-unread-count" aria-live="polite">{unreadCount} unread</span>
      </div>

      {error && <p className="options-error" role="alert">{error}</p>}
      {loading && <p role="status">Loading saved alerts…</p>}
      {!loading && alerts.length === 0 && !error && (
        <p className="history-empty">No confirmed entries yet. New stock or options confirmations will appear here.</p>
      )}
      {!loading && alerts.length > 0 && visibleAlerts.length === 0 && (
        <p className="history-empty">No alerts match these filters.</p>
      )}

      <div className="entry-alert-list">
        {visibleAlerts.map((alert) => (
          <article className={`entry-alert-card${alert.readAt ? '' : ' is-unread'}`} key={alert.id}>
            <div className="entry-alert-card-top">
              <span className={`entry-alert-type ${alert.category}`}>
                {alert.category === 'stock' ? 'Stock' : 'Option'}
              </span>
              <time dateTime={alert.createdAt}>{formatAlertTime(alert.createdAt)}</time>
            </div>
            <h3>{alert.title}</h3>
            <p>{alert.message}</p>
            <div className="entry-alert-meta">
              <span>{alert.symbol}</span>
              {alert.timeframe && <span>{alert.timeframe}</span>}
              {alert.strategy && <span>{alert.strategy}</span>}
            </div>
            {alert.levels && (
              <p className="entry-alert-levels">
                {alert.levelsLabel || 'Chart levels'} · Entry {formatLevel(alert.levels.entry)} · Stop {formatLevel(alert.levels.stop)}
                {' · '}T1 {formatLevel(alert.levels.target1)} · T2 {formatLevel(alert.levels.target2)}
              </p>
            )}
            <div className="entry-alert-actions">
              {!alert.readAt && (
                <button type="button" className="secondary-button" onClick={() => onMarkRead(alert.id)}>
                  Mark read
                </button>
              )}
              <button type="button" className="secondary-button" onClick={() => onRemove(alert.id)}>
                Delete
              </button>
            </div>
          </article>
        ))}
      </div>
    </section>
  );
}
