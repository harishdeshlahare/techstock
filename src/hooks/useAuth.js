import { useEffect, useRef, useState } from 'react';
import { supabase } from '../lib/supabase.js';

const LOCAL_DEMO_USER_ID = 'local-stock-demo-user';
const LOCAL_DEMO_TABS = ['home', 'alerts', 'chart', 'ideas', 'report', 'history', 'paper', 'options', 'forex-crypto'];

export function useAuth() {
  const [sessionState, setSessionState] = useState({
    session: null,
    loading: Boolean(supabase),
    error: '',
  });
  const [profileState, setProfileState] = useState({ userId: null, profile: null, error: '' });
  const profileRequestIdRef = useRef(0);
  const userId = sessionState.session?.user?.id || null;
  const profileIsCurrent = Boolean(userId && profileState.userId === userId);
  const profile = profileIsCurrent ? profileState.profile : null;
  const profileLoading = Boolean(userId && !profileIsCurrent);

  useEffect(() => {
    if (!supabase) return undefined;

    let active = true;
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      if (!active) return;
      setSessionState((current) => ({ ...current, session: nextSession, error: '' }));
      if (!nextSession?.user?.id) setProfileState({ userId: null, profile: null, error: '' });
    });

    supabase.auth.getSession()
      .then(({ data, error }) => {
        if (!active) return;
        setSessionState({
          session: data.session,
          loading: false,
          error: error?.message || '',
        });
      })
      .catch((error) => {
        if (!active) return;
        setSessionState({ session: null, loading: false, error: error.message || 'Unable to restore your sign-in session.' });
      });

    return () => {
      active = false;
      subscription.unsubscribe();
    };
  }, []);

  useEffect(() => {
    if (!userId || !supabase || userId === LOCAL_DEMO_USER_ID) return undefined;

    async function refreshProfile(requestId = ++profileRequestIdRef.current) {
      try {
        const { data, error } = await supabase
          .from('user_profiles')
          .select('id, email, role, allowed_tabs')
          .eq('id', userId)
          .single();
        if (requestId !== profileRequestIdRef.current) return;
        setProfileState({
          userId,
          profile: error ? null : data,
          error: error ? `Unable to load your access profile: ${error.message}` : '',
        });
      } catch (error) {
        if (requestId !== profileRequestIdRef.current) return;
        setProfileState({
          userId,
          profile: null,
          error: error.message || 'Unable to load your access profile.',
        });
      }
    }

    const handleWindowFocus = () => refreshProfile();
    refreshProfile();
    window.addEventListener('focus', handleWindowFocus);

    return () => {
      profileRequestIdRef.current += 1;
      window.removeEventListener('focus', handleWindowFocus);
    };
  }, [userId]);

  async function signIn(email, password) {
    if (email.trim().toLowerCase() === 'hd') {
      if (password !== 'hd') return { error: new Error('Demo login ID or password is incorrect.') };
      const user = { id: LOCAL_DEMO_USER_ID, email: 'hd' };
      setSessionState({ session: { user }, loading: false, error: '' });
      setProfileState({
        userId: user.id,
        profile: { ...user, role: 'user', allowed_tabs: LOCAL_DEMO_TABS },
        error: '',
      });
      return { error: null };
    }
    if (!supabase) return { error: new Error('Demo login ID or password is incorrect.') };
    return supabase.auth.signInWithPassword({ email, password });
  }

  async function signOut() {
    if (!supabase || sessionState.session?.user?.id === LOCAL_DEMO_USER_ID) {
      setSessionState({ session: null, loading: false, error: '' });
      setProfileState({ userId: null, profile: null, error: '' });
      if (supabase) return supabase.auth.signOut();
      return { error: null };
    }
    return supabase.auth.signOut();
  }

  return {
    session: sessionState.session,
    profile,
    authLoading: sessionState.loading || profileLoading,
    authError: sessionState.error || (profileIsCurrent ? profileState.error : ''),
    signIn,
    signOut,
  };
}
