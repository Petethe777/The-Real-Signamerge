import { useEffect } from 'react';
import { supabase } from '@/lib/supabase';
import { linkVisitorToAccount } from '@/lib/visitor';

/** Renders nothing. Ties a visitor's earlier searches to their account when they sign up or log in. */
export function VisitorLinker() {
  useEffect(() => {
    linkVisitorToAccount();
    const { data } = supabase.auth.onAuthStateChange((event) => { if (event === 'SIGNED_IN') linkVisitorToAccount(); });
    return () => data.subscription.unsubscribe();
  }, []);
  return null;
}
