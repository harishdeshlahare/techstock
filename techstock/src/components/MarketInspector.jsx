export default function MarketInspector({ marketOpen, stock, analysis, optionsSetup, onOpenHistory, onOpenReport }) {
  const isOptionsUnderlying = stock.isOptionsUnderlying;
  return (
    <aside className="dashboard-inspector" aria-label="Selected stock details">
      <div className="inspector-heading">
        <span>Market status</span>
        <strong className={marketOpen ? 'market-status is-open' : 'market-status'}>
          {marketOpen ? 'Open' : 'Closed'}
        </strong>
      </div>
      <section className="inspector-card">
        <span className="inspector-label">{isOptionsUnderlying ? 'Selected index' : 'Selected stock'}</span>
        <h2>{stock.symbol}</h2>
        <p>{stock.instrument_name || stock.exchange}</p>
        <strong className="inspector-price">
          {isOptionsUnderlying
            ? Number.isFinite(stock.price) ? `₹${stock.price.toLocaleString('en-IN', { maximumFractionDigits: 2 })}` : 'Loading…'
            : analysis ? `${analysis.currency === 'INR' ? '₹' : '$'}${analysis.price}` : '—'}
        </strong>
      </section>
      <section className="inspector-card">
        <span className="inspector-label">{isOptionsUnderlying ? 'Options chart snapshot' : 'Technical snapshot'}</span>
        {isOptionsUnderlying ? (
          <>
            <div className="inspector-stat"><span>Trend</span><strong>{optionsSetup?.trend || '—'}</strong></div>
            <div className="inspector-stat"><span>Timeframe</span><strong>{optionsSetup?.timeframe || '—'}</strong></div>
            <div className="inspector-stat"><span>Entry status</span><strong>{optionsSetup?.signalStatus || '—'}</strong></div>
            <div className="inspector-stat"><span>Breakout reference</span><strong>{Number.isFinite(optionsSetup?.entry) ? `${optionsSetup.setupDirection === 'Long' ? 'Above' : 'Below'} ${optionsSetup.entry.toLocaleString('en-IN', { maximumFractionDigits: 2 })}` : '—'}</strong></div>
          </>
        ) : (
          <>
            <div className="inspector-stat"><span>Trend</span><strong>{analysis?.trend || '—'}</strong></div>
            <div className="inspector-stat"><span>Higher timeframe</span><strong>{analysis?.higherTrend || '—'}</strong></div>
            <div className="inspector-stat"><span>Setup score</span><strong>{analysis?.setupDirection ? `${analysis.setupScore}/100` : '—'}</strong></div>
          </>
        )}
      </section>
      {!isOptionsUnderlying && (
        <div className="inspector-actions">
          <button type="button" className="secondary-button" onClick={onOpenHistory}>Stock history</button>
          <button type="button" className="secondary-button" onClick={onOpenReport}>Trade report</button>
        </div>
      )}
    </aside>
  );
}
