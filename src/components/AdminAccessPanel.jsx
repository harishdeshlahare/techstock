import { useEffect, useState } from 'react';
import { WORKSPACE_PAGES } from '../lib/workspacePages.js';
import { supabase } from '../lib/supabase.js';

const ACCESSIBLE_PAGES = WORKSPACE_PAGES.filter(([page]) => !['home', 'alerts'].includes(page));

export default function AdminAccessPanel() {
  const [profiles, setProfiles] = useState([]);
  const [loading, setLoading] = useState(true);
  const [savingId, setSavingId] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    supabase
      .from('user_profiles')
      .select('id, email, role, allowed_tabs')
      .eq('role', 'user')
      .order('email')
      .then(({ data, error: requestError }) => {
        if (!active) return;
        if (requestError) setError(`Unable to load users: ${requestError.message}`);
        else setProfiles(data || []);
        setLoading(false);
      })
      .catch((requestError) => {
        if (!active) return;
        setError(requestError.message || 'Unable to load users.');
        setLoading(false);
      });
    return () => { active = false; };
  }, []);

  async function updateAccess(profile, page, enabled) {
    const currentTabs = Array.isArray(profile.allowed_tabs) ? profile.allowed_tabs : ['home'];
    const nextTabs = enabled
      ? [...new Set([...currentTabs, page])]
      : currentTabs.filter((tab) => tab !== page);
    setSavingId(profile.id);
    setError('');
    try {
      const { error: updateError } = await supabase
        .from('user_profiles')
        .update({ allowed_tabs: nextTabs })
        .eq('id', profile.id);
      if (updateError) {
        setError(`Unable to update ${profile.email}: ${updateError.message}`);
      } else {
        setProfiles((current) => current.map((item) => (
          item.id === profile.id ? { ...item, allowed_tabs: nextTabs } : item
        )));
      }
    } catch (requestError) {
      setError(`Unable to update ${profile.email}: ${requestError.message || 'Network request failed.'}`);
    } finally {
      setSavingId('');
    }
  }

  return (
    <section id="panel-admin" className="analysis-panel admin-access-panel" aria-labelledby="admin-access-title" role="tabpanel">
      <h2 id="admin-access-title">Admin · user tab access</h2>
      <p className="subtle-note">Invited users start with Overview access. Grant or remove the other tabs for each account.</p>
      {loading && <p role="status">Loading user accounts…</p>}
      {error && <p className="options-error" role="alert">{error}</p>}
      {!loading && profiles.length === 0 && !error && (
        <p className="history-empty">No invited user accounts are available yet. Invite users from Supabase Authentication first.</p>
      )}
      {!loading && profiles.length > 0 && (
        <div className="admin-access-list">
          {profiles.map((profile) => {
            const allowedTabs = Array.isArray(profile.allowed_tabs) ? profile.allowed_tabs : ['home'];
            return (
              <section className="admin-access-user" key={profile.id} aria-label={`Access for ${profile.email}`}>
                <h3>{profile.email}</h3>
                <label className="admin-access-checkbox">
                  <input type="checkbox" checked disabled />
                  <span>Overview (required)</span>
                </label>
                {ACCESSIBLE_PAGES.map(([page, label]) => (
                  <label className="admin-access-checkbox" key={page}>
                    <input
                      type="checkbox"
                      checked={allowedTabs.includes(page)}
                      disabled={savingId === profile.id}
                      onChange={(event) => updateAccess(profile, page, event.target.checked)}
                    />
                    <span>{label}</span>
                  </label>
                ))}
                {savingId === profile.id && <small role="status">Saving access…</small>}
              </section>
            );
          })}
        </div>
      )}
    </section>
  );
}
