import { describe, expect, it } from 'vitest';
import { getVisibleWorkspacePages } from '../lib/workspacePages.js';

describe('workspace tab permissions', () => {
  it('limits regular users to granted tabs and keeps Overview available', () => {
    expect(getVisibleWorkspacePages(['chart', 'options']).map(([page]) => page))
      .toEqual(['home', 'alerts', 'chart', 'options']);
  });

  it('shows every workspace tab and user management to admins', () => {
    expect(getVisibleWorkspacePages(['home'], true).map(([page]) => page))
      .toEqual(['home', 'alerts', 'chart', 'ideas', 'options', 'forex-crypto', 'report', 'history', 'paper', 'admin']);
  });

  it('provides an icon for every tab and keeps the alert bell', () => {
    const pages = getVisibleWorkspacePages([], true);
    expect(pages.every(([, , icon]) => Boolean(icon))).toBe(true);
    expect(pages.find(([page]) => page === 'alerts')?.[2]).toBe('🔔');
  });
});
