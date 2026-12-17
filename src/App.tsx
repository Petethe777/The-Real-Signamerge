import { useState, useEffect } from "react";
import type { Session } from "@supabase/supabase-js";
import { Zap } from "lucide-react";
import { Button } from "@/components/ui/button";
import { BrowserRouter as Router, Routes, Route, Link, useNavigate } from "react-router-dom";
import AboutPage from "@/app/about/page";
import DashboardRoute from "@/components/DashboardRoute";
import PricingPage from "@/components/PricingPage";
import { TermsModal } from "@/components/TermsModal";
import { supabase } from "@/lib/supabase";
import { SIGNUP_KEY } from "@/components/SignupGateModal";
import DigitalConsultingAudit from "@/components/DigitalConsultingAudit";
import ConnectClaude from "@/components/ConnectClaude";
import Consulting from "@/components/Consulting";
import ReviewDirectoryPage from "@/app/about/reviews/page";
import LandingPage from "@/components/landing/LandingPage";
import ContactSalesPage, { ThankYouPage } from "@/components/account/ContactSalesPage";
import LoginPage from "@/components/account/LoginPage";
import ForgotPasswordPage from "@/components/account/ForgotPasswordPage";
import ResetPasswordPage from "@/components/account/ResetPasswordPage";
import BuyCreditsPage from "@/components/account/BuyCreditsPage";
import OpportunitiesHub from "@/components/account/OpportunitiesHub";
import DiscoverPage from "@/components/account/DiscoverPage";
import EnterPage from "@/components/account/EnterPage";
import { PwaHelpers } from "@/components/PwaHelpers";
import { VisitorLinker } from "@/components/VisitorLinker";

/**
 * The home page: the chat-style search hub, for everyone.
 * Logged-in people get the full hub (credits, unlocking). Visitors get the same page with 3 free searches
 * and a sign-up prompt where names, links and contact details would be.
 */
function HomePage() {
  const [session, setSession] = useState<Session | null | undefined>(undefined);   // undefined = still checking

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      setSession(data.session);
      if (data.session) { try { localStorage.setItem(SIGNUP_KEY, "1"); } catch {} }   // keeps the older "signed up" flag in step
    }).catch(() => setSession(null));
    const { data: sub } = supabase.auth.onAuthStateChange((_event, next) => setSession(next));
    return () => sub.subscription.unsubscribe();
  }, []);

  if (session === undefined) return <div className="sm-landing sm-account" style={{ minHeight: "100vh" }} />;
  return <OpportunitiesHub key={session ? "member" : "guest"} guest={!session} handleLogout={() => { supabase.auth.signOut(); }} />;
}

/** The original marketing landing page. Kept as it was, now at /classic. */
function ClassicLandingPage() {
  const [isTermsModalOpen, setIsTermsModalOpen] = useState(false);
  const navigate = useNavigate();

  // Keep the older "signed up" flag in step with a real Supabase session (other pages may still read it)
  useEffect(() => {
    try {
      supabase.auth.getSession().then(({ data }) => {
        if (data.session) { try { localStorage.setItem(SIGNUP_KEY, "1"); } catch {} }
      });
    } catch {}
  }, []);

  return (
    <>
      <LandingPage
        onHome={() => navigate("/classic")}
        // Both buttons always open the contact sales page, where the real account is created
        onSignUp={(q) => navigate("/contact-sales", q ? { state: { demo: { query: q } } } : undefined)}
        onContactSales={() => navigate("/contact-sales")}
        onGetStarted={async ({ segment, query, salespersonId, quantity }) => {
          // "Find local businesses" has always gone to the review directory
          if (segment === "businesses") { navigate("/reviews"); return; }
          // Only a real Supabase session counts as signed in (not a saved browser flag)
          let signedIn = false;
          try {
            const { data } = await supabase.auth.getSession();
            signedIn = !!data.session;
          } catch {}
          if (signedIn) { navigate(`/?find=${encodeURIComponent(query)}`); return; }
          // Carry the demo choices over so the form can start from them
          navigate("/contact-sales", { state: { demo: { query, salespersonId, quantity } } });
        }}
        logo={
          <>
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-primary shadow-sm">
              <Zap className="h-5 w-5 fill-white text-white" />
            </span>
            <span>Signalmerge</span>
          </>
        }
        navExtra={
          <>
            <Link to="/login" className="mr-3 text-sm font-semibold text-[#6b6560] hover:text-[#1b1816]">
              Log in
            </Link>
            <Link to="/connect-claude">
              <Button className="rounded-xl border border-orange-200 bg-orange-50 px-4 py-2 text-sm font-semibold text-primary shadow-sm hover:bg-orange-100">
                Connect with Claude
              </Button>
            </Link>
          </>
        }
        footerLinks={
          <>
            <Link to="/about">About</Link>
            <Link to="/consulting">Consulting</Link>
            <Link to="/connect-claude">Connect with Claude</Link>
            <Link to="/login">Log in</Link>
            <button type="button" onClick={() => setIsTermsModalOpen(true)}>
              Terms
            </button>
          </>
        }
      />

      <TermsModal isOpen={isTermsModalOpen} onClose={() => setIsTermsModalOpen(false)} />
    </>
  );
}

export default function App() {
  return (
    <Router>
      <PwaHelpers />
      <VisitorLinker />
      <Routes>
        <Route path="/" element={<HomePage />} />
        <Route path="/classic" element={<ClassicLandingPage />} />
        <Route path="/contact-sales" element={<ContactSalesPage />} />
        <Route path="/thank-you" element={<ThankYouPage />} />
        <Route path="/login" element={<LoginPage />} />
        <Route path="/forgot-password" element={<ForgotPasswordPage />} />
        <Route path="/reset-password" element={<ResetPasswordPage />} />
        <Route path="/buy-credits" element={<BuyCreditsPage />} />
        <Route path="/discover" element={<DiscoverPage />} />
        <Route path="/enter" element={<EnterPage />} />
        <Route path="/about" element={<AboutPage />} />
        <Route path="/pricing" element={<PricingPage />} />
        <Route path="/dashboard" element={<DashboardRoute />} />
        <Route path="/digital-consulting-pros" element={<DigitalConsultingAudit />} />
        <Route path="/connect-claude" element={<ConnectClaude />} />
        <Route path="/consulting" element={<Consulting />} />
        <Route path="/reviews" element={<ReviewDirectoryPage />} />
      </Routes>
    </Router>
  );
}
