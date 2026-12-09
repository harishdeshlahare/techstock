export const WORKSPACE_PAGES = [
  ['home', 'Overview', '🏠'],
  ['alerts', 'Alerts', '🔔'],
  ['chart', 'Chart & analysis', '📈'],
  ['ideas', 'Intraday ideas', '💡'],
  ['options', 'Index options', '🧮'],
  ['forex-crypto', 'Forex & Crypto', '💱'],
  ['report', 'Trade report', '📊'],
  ['history', 'Stock history', '🕒'],
  ['paper', 'Paper trading', '📝'],
];

export function getVisibleWorkspacePages(allowedTabs = [], isAdmin = false) {
  const allowed = new Set(isAdmin ? WORKSPACE_PAGES.map(([page]) => page) : ['home', 'alerts', ...allowedTabs]);
  const pages = WORKSPACE_PAGES.filter(([page]) => allowed.has(page));
  return isAdmin ? [...pages, ['admin', 'User access', '⚙️']] : pages;
}
