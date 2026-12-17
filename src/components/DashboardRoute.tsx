import { useEffect, useState } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { supabase } from '@/lib/supabase';
import Dashboard from '@/components/Dashboard';

/**
 * /dashboard used to be the old guest dashboard. It is now only for the admin portal: everyone else is sent to the home page
 * (with any ?find= search kept), so old bookmarks, old emails and an installed app that still opens /dashboard all land on the hub.
 */
export default function DashboardRoute() {
  const location = useLocation();
  const [who, setWho] = useState<'checking' | 'admin' | 'member'>('checking');

  useEffect(() => {
    let live = true;
    (async () => {
      try {
        const { data } = await supabase.auth.getSession();
        const uid = data.session?.user.id;
        if (!uid) { if (live) setWho('member'); return; }
        const { data: p } = await supabase.from('profiles').select('role').eq('id', uid).maybeSingle();
        if (live) setWho(p?.role === 'admin' ? 'admin' : 'member');
      } catch { if (live) setWho('member'); }
    })();
    return () => { live = false; };
  }, []);

  if (who === 'checking') return <div className="sm-landing sm-account" style={{ minHeight: '100vh' }} />;
  if (who === 'member') return <Navigate to={`/${location.search}`} replace />;
  return <Dashboard />;
}
