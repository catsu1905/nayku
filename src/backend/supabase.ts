import type { SupabaseClient } from '@supabase/supabase-js';

// Nayku: no server. ZYX talked to its owner's Supabase project here (accounts, community, rooms, logs, backups).
// This fork must never send anything there, so `supabase` is an offline stand-in: every call chain
// (supabase.from('x').select().eq()..., supabase.channel(...).on(...).subscribe(), supabase.functions.invoke...)
// returns another stand-in, and awaiting any of them gives { data: null, error } at once, without network.
// Auth answers "signed out". The account screens are hidden anyway (src/nayku.ts).

const OFFLINE_ERROR = { message: 'Nayku: no server (accounts are off)', name: 'NaykuOffline', status: 0, code: 'offline' };
const RESULT = { data: null, error: OFFLINE_ERROR, count: null, status: 0, statusText: 'offline' };

const AUTH: Record<string, unknown> = {
  getSession: async () => ({ data: { session: null }, error: null }),
  getUser: async () => ({ data: { user: null }, error: null }),
  onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }),
  startAutoRefresh: () => {},
  stopAutoRefresh: () => {},
  signOut: async () => ({ error: null }),
};

function stub(path: string): any {
  const fn = function () {};
  return new Proxy(fn, {
    get(_t, prop) {
      if (prop === 'then') return (resolve: (v: unknown) => void) => resolve(RESULT);
      if (prop === 'catch' || prop === 'finally') return () => stub(path);
      if (typeof prop === 'symbol') return undefined;
      if (path === 'auth' && prop in AUTH) return AUTH[prop];
      return stub(path ? `${path}.${prop}` : prop);
    },
    apply() {
      return stub(path);
    },
  });
}

export const supabase = stub('') as SupabaseClient;
