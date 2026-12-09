import { getVisibleWorkspacePages } from '../lib/workspacePages.js';

function UnreadAlertBadge({ count }) {
  if (!count) return null;
  const label = count > 99 ? '99+' : count;
  return <span className="workspace-alert-badge" aria-label={`${count} unread alerts`}>{label}</span>;
}

export function WorkspaceSidebar({ activeTab, onNavigate, stock, allowedTabs, isAdmin, unreadAlertsCount = 0 }) {
  const pages = getVisibleWorkspacePages(allowedTabs, isAdmin);
  return (
    <aside className="dashboard-sidebar" aria-label="Dashboard navigation">
      <div className="sidebar-brand">
        <img className="brand-mark" src="/techstock-icon.png" alt="" />
        <span>Workspace</span>
      </div>
      <nav className="sidebar-links" aria-label="Primary">
        {pages.map(([page, label, icon]) => (
          <button
            type="button"
            key={page}
            className={activeTab === page ? 'sidebar-link active' : 'sidebar-link'}
            aria-current={activeTab === page ? 'page' : undefined}
            onClick={() => onNavigate(page)}
          >
            <span aria-hidden="true">{icon}</span>
            {label}
            {page === 'alerts' && <UnreadAlertBadge count={unreadAlertsCount} />}
          </button>
        ))}
      </nav>
      <div className="sidebar-stock">
        <span>{stock.isOptionsUnderlying ? 'Selected index' : 'Selected instrument'}</span>
        <strong>{stock.symbol}</strong>
        <small>{stock.instrument_name || stock.exchange}</small>
        {stock.isOptionsUnderlying && (
          <small className="sidebar-stock-price">
            {Number.isFinite(stock.price) ? `₹${stock.price.toLocaleString('en-IN', { maximumFractionDigits: 2 })}` : 'Loading current value…'}
          </small>
        )}
      </div>
    </aside>
  );
}

export function WorkspaceTabs({ activeTab, onNavigate, allowedTabs, isAdmin, unreadAlertsCount = 0 }) {
  const pages = getVisibleWorkspacePages(allowedTabs, isAdmin);

  function handleKeyDown(event) {
    if (!['ArrowLeft', 'ArrowRight'].includes(event.key)) return;
    event.preventDefault();
    const currentIndex = pages.findIndex(([page]) => page === activeTab);
    const offset = event.key === 'ArrowRight' ? 1 : -1;
    const next = pages[(currentIndex + offset + pages.length) % pages.length][0];
    onNavigate(next);
    document.getElementById(`tab-${next}`)?.focus();
  }

  return (
    <div className="workspace-tabs" role="tablist" aria-label="Stock workspace" onKeyDown={handleKeyDown}>
      {pages.map(([page, label, icon]) => (
        <button
          id={`tab-${page}`}
          type="button"
          key={page}
          role="tab"
          aria-controls={`panel-${page}`}
          aria-selected={activeTab === page}
          tabIndex={activeTab === page ? 0 : -1}
          className={activeTab === page ? 'workspace-tab active' : 'workspace-tab'}
          onClick={() => onNavigate(page)}
        >
          <span className="workspace-tab-icon" aria-hidden="true">{icon}</span>
          <span className="workspace-tab-label">{label}</span>
          <span className="workspace-tab-short">{page === 'home' ? 'Home' : page === 'alerts' ? 'Alerts' : page === 'chart' ? 'Chart' : page === 'ideas' ? 'Ideas' : page === 'report' ? 'Report' : page === 'history' ? 'History' : page === 'paper' ? 'Paper' : page === 'options' ? 'Options' : page === 'forex-crypto' ? 'Forex' : 'Admin'}</span>
          {page === 'alerts' && <UnreadAlertBadge count={unreadAlertsCount} />}
        </button>
      ))}
    </div>
  );
}
