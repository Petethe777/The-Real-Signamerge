import React, { useState, useMemo, useEffect, useRef } from "react";
import { useSearchParams, Link } from "react-router-dom";
import { motion } from "motion/react";
import { 
  Zap, 
  Eye,
  Search, 
  Filter, 
  Download, 
  ExternalLink, 
  Instagram, 
  ArrowLeft,
  CheckCircle2,
  Globe,
  Music2,
  Twitter,
  Linkedin,
  Youtube,
  Loader2,
  LogOut,
  User,
  X,
  Mail,
  ArrowRight,
  ShieldCheck,
  Check,
  Clock,
  TrendingUp,
  Users,
  Lock,
  ChevronDown,
  ChevronUp,
  Calendar,
  Phone
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { DemandResult } from "@/types";
import { tiktokDataset, instagramDataset } from "@/data/datasets";
import { mockClients } from "@/data/mockClients";
import OpportunitiesHub from "@/components/account/OpportunitiesHub";
import { searchSocialMedia, detectQueryCountry, scrubLocationFromContent } from "@/services/searchService";
import SocialAudience from "@/components/SocialAudience";
import { supabase, isSupabaseConfigured, saveSearchQuery } from "@/lib/supabase";
import { Session } from "@supabase/supabase-js";
import { AnimatePresence } from "motion/react";
import { TermsModal } from "./TermsModal";
import DatasetViewer from "./DatasetViewer";

const PlatformIcon = ({ platform }: { platform: DemandResult['platform'] }) => {
  switch (platform) {
    case 'Instagram': return <Instagram className="w-4 h-4 text-[#E4405F]" />;
    case 'TikTok': return <Music2 className="w-4 h-4 text-[#000000]" />;
    case 'Twitter': return <Twitter className="w-4 h-4 text-[#1DA1F2]" />;
    case 'LinkedIn': return <Linkedin className="w-4 h-4 text-[#0A66C2]" />;
    case 'YouTube': return <Youtube className="w-4 h-4 text-[#FF0000]" />;
    case 'Reddit': return <Search className="w-4 h-4 text-[#FF4500]" />;
    default: return <Search className="w-4 h-4 text-gray-400" />;
  }
};

import { 
  BarChart, 
  Bar, 
  XAxis, 
  YAxis, 
  CartesianGrid, 
  Tooltip, 
  ResponsiveContainer,
  LineChart,
  Line,
  AreaChart,
  Area,
  PieChart,
  Pie,
  Cell
} from 'recharts';

const COLORS = ['#F97324', '#111111', '#94A3B8', '#E2E8F0'];

const isLocationHashtag = (tag: string, location?: string): boolean => {
  const lowerTag = tag.toLowerCase().replace('#', '');
  if (location) {
    const parts = location.toLowerCase().split(/[\s,/\-\(\)]+/).map(p => p.trim());
    if (parts.some(p => p.length > 2 && lowerTag.includes(p))) return true;
  }
  const commonLocationWords = [
    "london", "newyork", "nyc", "sanfrancisco", "austin", "tx", "seattle", "wa", "italy", "rome", "milan", "como", 
    "china", "shenzhen", "hongkong", "singapore", "vietnam", "hanoi", "philippines", "manila", "sweden", "stockholm",
    "switzerland", "zurich", "geneva", "swiss", "usa", "uk", "southafrica", "johannesburg", "capetown", "durban",
    "pretoria", "california", "germany", "france", "japan", "paris", "tokyo", "austinrealestate", "movingtoaustin", "londonfitness"
  ];
  return commonLocationWords.some(word => lowerTag.includes(word));
};

export const getPlatformReach = (keywords: string[] | undefined | null, platform: string) => {
  const kws = keywords && Array.isArray(keywords) ? keywords.filter(k => k && k.trim().length > 0) : [];
  if (kws.length === 0) {
    switch(platform) {
      case 'Instagram': return 110;
      case 'TikTok': return 140;
      case 'LinkedIn': return 45;
      case 'YouTube': return 75;
      case 'Twitter': return 55;
      default: return 50;
    }
  }

  const score = kws.reduce((acc, kw) => acc + kw.split('').reduce((sum, char) => sum + char.charCodeAt(0), 0), 0);
  
  let multiplier = 1;
  switch (platform) {
    case 'Instagram': multiplier = 1.1; break;
    case 'TikTok': multiplier = 1.3; break;
    case 'LinkedIn': multiplier = 0.45; break;
    case 'YouTube': multiplier = 0.75; break;
    case 'Twitter': multiplier = 0.55; break;
  }

  const baseReach = 70 + (score % 50);
  return Math.round(baseReach * multiplier);
};

const BIDashboard = ({ profile, handleLogout }: { profile: any, handleLogout: () => void }) => {
  const isOwner = profile?.role === 'admin';
  // Admin-approval gate removed: every signed-up/logged-in user gets full workspace access immediately.
  const isApproved = true;
  const isAdmin = isOwner || profile?.role === 'admin';
  // "Paid" access is unlocked either by the has_paid_80 flag OR by simply having lead credits
  // available — existing users were backfilled with 150 credits directly and never got
  // has_paid_80 flipped, so credits alone must be enough to unlock full access.
  const hasPaid = profile?.hasPaid80 === true || profile?.role === 'admin' || (profile?.leadCredits ?? 0) > 0;

  const [credits, setCredits] = useState(() => {
    const leadCredits = profile?.leadCredits ?? 0;
    if (!hasPaid) {
      return { daily: 0, total: 0, maxDaily: 0, maxTotal: leadCredits };
    }
    const key = `signalmerge_credits_${profile?.email || 'guest'}`;
    const saved = localStorage.getItem(key);
    if (saved) {
      try {
        const parsed = JSON.parse(saved);
        // If a stale cached value doesn't match the account's current lead-credit
        // allocation (e.g. the 140 -> 150 bump), reset to the fresh value instead
        // of carrying the old cap forward.
        if (parsed.maxTotal === leadCredits) return parsed;
      } catch (e) {}
    }
    return { daily: 5, total: leadCredits, maxDaily: 5, maxTotal: leadCredits };
  });

  useEffect(() => {
    if (hasPaid) {
      const key = `signalmerge_credits_${profile?.email || 'guest'}`;
      localStorage.setItem(key, JSON.stringify(credits));
    }
  }, [credits, hasPaid, profile?.email]);
  
  // The Admin has full master workspace override capability.
  // Each workspace is loaded from either the current user pool or active profile.
  const [activeSection, setActiveSection] = useState<'leads' | 'social'>('leads');
  const [activeWorkspace, setActiveWorkspace] = useState<any>(profile);
  useEffect(() => {
    if (profile) {
      setActiveWorkspace(prev => {
        if (prev?.id === profile.id && 
            JSON.stringify(prev?.customer_keywords) === JSON.stringify(profile.customer_keywords) &&
            prev?.role === profile.role &&
            prev?.hasPaid80 === profile.hasPaid80) {
          return prev;
        }
        return profile;
      });
    }
  }, [profile]);
  const [activeTab, setActiveTab] = useState<'discovery' | 'analytics' | 'dataset'>('discovery');

  // --- Free-tier search limiting: unpaid users get 2 searches, 5 leads each. ---
  const [freeSearchUsed, setFreeSearchUsed] = useState<boolean>(!!profile?.free_search_used);
  useEffect(() => {
    setFreeSearchUsed(!!profile?.free_search_used);
  }, [profile?.free_search_used]);

  // Triggers the real Yoco checkout for the R1,600 / $99 subscription unlock.
  const handleYocoCheckout = () => {
    // Always send users straight to the fixed Yoco payment link — no backend round-trip,
    // so there's no "payment system unavailable" failure mode. Appending the user's email
    // as a query param is a best-effort attempt at reconciliation; the reliable match happens
    // server-side in the /api/webhooks/payment handler.
    const email = profile?.email || "";
    const url = `https://pay.yoco.com/mergemega?amount=1600${email ? `&email=${encodeURIComponent(email)}` : ""}`;
    window.location.href = url;
  };

  const [isAuditing, setIsAuditing] = useState(isApproved);
  const [isAdminView, setIsAdminView] = useState(false);
  const [allProfiles, setAllProfiles] = useState<any[]>([]);
  const [loadingProfiles, setLoadingProfiles] = useState(false);

  // Local state for live social keyword searching inside Discovery Hub
  const [innerSearchValue, setInnerSearchValue] = useState("");
  const innerSearchTextareaRef = useRef<HTMLTextAreaElement>(null);
  const autoResizeInnerTextarea = (el: HTMLTextAreaElement | null) => {
    if (!el) return;
    el.style.height = "auto";
    el.style.height = Math.min(el.scrollHeight, 240) + "px";
  };
  const [activeQuery, setActiveQuery] = useState("");
  const [liveResults, setLiveResults] = useState<DemandResult[]>([]);
  const [selectedIntent, setSelectedIntent] = useState<DemandResult | null>(null);
  const [isLoadingResults, setIsLoadingResults] = useState(false);
  const [searchFeedback, setSearchFeedback] = useState<string | null>(null);
  const [isSearchingTransition, setIsSearchingTransition] = useState(false);
  const [correctedQuery, setCorrectedQuery] = useState<string | null>(null);

  // Consulting Intake Leads backup states
  const [consultingLeads, setConsultingLeads] = useState<any[]>([]);
  const [loadingConsultingLeads, setLoadingConsultingLeads] = useState(false);
  const [expandedLeadId, setExpandedLeadId] = useState<string | null>(null);

  useEffect(() => {
    // If Admin accesses, fetch registered accounts and backup consulting leads
    if (isOwner) {
      fetchProfiles();
      
      // Fetch backup consulting leads from server fallback database
      setLoadingConsultingLeads(true);
      fetch("/api/consulting-leads")
        .then(res => res.json())
        .then(data => {
          if (data.success && data.leads) {
            setConsultingLeads(data.leads);
          }
          setLoadingConsultingLeads(false);
        })
        .catch(err => {
          console.error("Error fetching backup consulting leads:", err);
          setLoadingConsultingLeads(false);
        });
    }
  }, [isAdminView, isOwner]);

  const fetchProfiles = async () => {
    setLoadingProfiles(true);
    const { data, error } = await supabase
      .from('profiles')
      .select('*')
      .order('created_at', { ascending: false });
    if (data) {
      setAllProfiles(data);
      // Auto-update standard profiles if they were modified
      const currentActiveFromDb = data.find((p: any) => p.id === activeWorkspace?.id);
      if (currentActiveFromDb) {
        setActiveWorkspace(currentActiveFromDb);
      }
    }
    setLoadingProfiles(false);
  };

  const approveUser = async (userId: string) => {
    const { error } = await supabase
      .from('profiles')
      .update({ is_approved: true })
      .eq('id', userId);
    if (!error) {
      await fetchProfiles();
    }
  };

  useEffect(() => {
    if (isAuditing) {
      const timer = setTimeout(() => {
        setIsAuditing(false);
      }, 2000);
      return () => clearTimeout(timer);
    }
  }, [isAuditing]);

  // Dynamic Workspace resolution
  const userKeywords = activeWorkspace?.customer_keywords || ['leads', 'sales', 'growth'];
  const userPhrases = activeWorkspace?.customer_phrases || [];
  const servicePricing = Number(activeWorkspace?.selling_region?.pricing) || 1500;
  const stateScope = activeWorkspace?.selling_region?.state || "California";
  const countyScope = activeWorkspace?.selling_region?.county || "Statewide";
  const integrationsList = activeWorkspace?.selling_region?.integrations || [];

  const totalReachNum = ['Instagram', 'TikTok', 'LinkedIn', 'YouTube', 'Twitter'].reduce(
    (acc, plat) => acc + getPlatformReach(userKeywords, plat), 0
  );
  
  // Real-time keyword fetching inside BIDashboard
  const userKeywordsStr = userKeywords.join(",");
  useEffect(() => {
    async function fetchSearch() {
      const q = activeQuery || userKeywordsStr.split(",")[0] || 'leads';
      setIsLoadingResults(true);
      setSearchFeedback(null);
      setCorrectedQuery(null);
      try {
        const res = await searchSocialMedia(q, profile?.email);
        if (res && (res as any)._paywalled) {
          const reason = (res as any).reason;
          setLiveResults([]);
          setSearchFeedback(
            reason === "free_search_used"
              ? "You've used your free search. Buy a $99 pack (150 leads) to keep searching."
              : "You've used all 150 leads in your pack. Purchase another $99 pack to keep searching."
          );
          setIsLoadingResults(false);
          return;
        }
        if (res && (res as any)._rateLimited) {
          setLiveResults(res || []);
          setSearchFeedback("AI Scanner is busy. Showing cached results.");
          if ((res as any).correctedQuery) {
            setCorrectedQuery((res as any).correctedQuery);
          }
        } else {
          setLiveResults(res || []);
          if ((res as any).correctedQuery) {
            setCorrectedQuery((res as any).correctedQuery);
          }
        }
        // The very first view an unpaid user gets (their default keyword search on load, or
        // whatever search brought them here) IS their one free search — consume it now so any
        // further explicit searches via handleLocalSearch are blocked.
        if (!hasPaid && !freeSearchUsed) {
          setFreeSearchUsed(true);
          if (profile?.id) {
            supabase.from('profiles').update({ free_search_used: true }).eq('id', profile.id);
          }
        }
      } catch (err) {
        setSearchFeedback("AI Scanner at capacity. Showing 2026 database fallback.");
      } finally {
        setIsLoadingResults(false);
      }
    }
    fetchSearch();
  }, [activeQuery, userKeywordsStr]);

  // Predict monthly earnings scaled-down to make it about $20,000 USD max.
  const minEarnings = Math.min(Math.round(totalReachNum * 0.005 * servicePricing), 8500) || 1200;
  const maxEarnings = Math.min(Math.round(totalReachNum * 0.015 * servicePricing), 20000) || 4500;

  const mockSalesData = [
    { name: 'Week 1', sales: Math.round(minEarnings / 4), leads: Math.round(totalReachNum * 0.005 / 4) },
    { name: 'Week 2', sales: Math.round(minEarnings / 4 * 1.15), leads: Math.round(totalReachNum * 0.005 / 4 * 1.3) },
    { name: 'Week 3', sales: Math.round(minEarnings / 4 * 0.92), leads: Math.round(totalReachNum * 0.005 / 4 * 0.85) },
    { name: 'Week 4', sales: Math.round(minEarnings / 4 * 1.25), leads: Math.round(totalReachNum * 0.005 / 4 * 1.1) },
  ];

  const dynamicPlatformData = [
    { name: 'Instagram', value: getPlatformReach(userKeywords, 'Instagram') },
    { name: 'TikTok', value: getPlatformReach(userKeywords, 'TikTok') },
    { name: 'LinkedIn', value: getPlatformReach(userKeywords, 'LinkedIn') },
    { name: 'YouTube', value: getPlatformReach(userKeywords, 'YouTube') },
    { name: 'Twitter', value: getPlatformReach(userKeywords, 'Twitter') },
  ];

  // Merge datasets for search queries inside BIDashboard
  const allResults = useMemo(() => {
    const clientsAsResults: DemandResult[] = mockClients.map(client => {
      let sourceUrl = `https://www.google.com/search?q=${encodeURIComponent(client.name + ' ' + client.handle)}`;
      
      const cleanHandle = client.handle.startsWith('@') ? client.handle.substring(1) : client.handle;
      
      if (client.platform === 'Twitter') {
        sourceUrl = `https://x.com/${cleanHandle}`;
      } else if (client.platform === 'LinkedIn') {
        sourceUrl = `https://www.linkedin.com/in/${cleanHandle}`;
      } else if (client.platform === 'Reddit') {
        sourceUrl = `https://www.reddit.com/${cleanHandle.startsWith('u/') ? cleanHandle : 'u/' + cleanHandle}`;
      } else if (client.platform === 'Instagram') {
        sourceUrl = `https://www.instagram.com/${cleanHandle}`;
      }

      return {
        id: `client-${client.id}`,
        platform: client.platform as any,
        content: client.intent,
        hashtags: [`${client.score}% Match`],
        location: client.location,
        contactStatus: 'Hot Prospect',
        time: '2026',
        sourceUrl
      };
    });

    return [...liveResults, ...tiktokDataset, ...instagramDataset, ...clientsAsResults];
  }, [liveResults]);

  const filteredResults = useMemo(() => {
    const q = correctedQuery || activeQuery || userKeywords[0] || "";
    if (!q) return allResults.slice(0, 10);
    const lowerQuery = q.toLowerCase();
    const targetCountry = detectQueryCountry(lowerQuery);
    
    return allResults.filter(item => {
      if (targetCountry) {
        const itemLoc = item.location.toLowerCase();
        const itemContent = item.content.toLowerCase();
        let isCountryMatch = false;

        if (targetCountry === "china" && (itemLoc.includes("china") || itemLoc.includes("hong kong") || itemLoc.includes("hongkong") || itemContent.includes("china") || itemContent.includes("chinese"))) isCountryMatch = true;
        else if (targetCountry === "philippines" && (itemLoc.includes("philippines") || itemLoc.includes("manila") || itemLoc.includes("philipines"))) isCountryMatch = true;
        else if (targetCountry === "thailand" && (itemLoc.includes("thailand") || itemLoc.includes("bangkok"))) isCountryMatch = true;
        else if (targetCountry === "vietnam" && (itemLoc.includes("vietnam") || itemLoc.includes("hanoi") || itemLoc.includes("viet nam"))) isCountryMatch = true;
        else if (targetCountry === "hong kong" && (itemLoc.includes("hong kong") || itemLoc.includes("hongkong"))) isCountryMatch = true;
        else if (targetCountry === "singapore" && itemLoc.includes("singapore")) isCountryMatch = true;
        else if (targetCountry === "sweden" && (itemLoc.includes("sweden") || itemLoc.includes("stockholm") || itemLoc.includes("gothenburg") || itemContent.includes("sweden") || itemContent.includes("swedish"))) isCountryMatch = true;
        else if (targetCountry === "switzerland" && (itemLoc.includes("switzerland") || itemLoc.includes("zurich") || itemLoc.includes("geneva") || itemLoc.includes("swiss") || itemContent.includes("switzerland") || itemContent.includes("swiss"))) isCountryMatch = true;
        else if (targetCountry === "italy" && (itemLoc.includes("italy") || itemLoc.includes("milan") || itemLoc.includes("italian") || itemContent.includes("italy") || itemContent.includes("italian"))) isCountryMatch = true;
        else if (targetCountry === "usa" && (itemLoc.includes("usa") || itemLoc.includes("united states") || itemLoc.includes("ny") || itemLoc.includes("ca") || itemLoc.includes("tx") || itemLoc.includes("fl") || itemLoc.includes("wa"))) isCountryMatch = true;
        else if (targetCountry === "uk" && (itemLoc.includes("uk") || itemLoc.includes("united kingdom") || itemLoc.includes("london") || itemLoc.includes("ireland"))) isCountryMatch = true;
        else if (targetCountry === "south africa" && (itemLoc.includes("south africa") || itemLoc.includes("johannesburg") || itemLoc.includes("cape town") || itemLoc.includes("durban") || itemLoc.includes("pretoria") || itemLoc.includes("port elizabeth") || itemLoc.includes("soweto") || itemLoc.includes("sandton") || itemLoc.includes("sa"))) isCountryMatch = true;
        else if (itemLoc.includes(targetCountry)) isCountryMatch = true;

        if (!isCountryMatch) return false;
      }

      return (
        item.content.toLowerCase().includes(lowerQuery) ||
        (item.hashtags && item.hashtags.some(tag => tag.toLowerCase().includes(lowerQuery))) ||
        item.location.toLowerCase().includes(lowerQuery) ||
        item.platform.toLowerCase().includes(lowerQuery) ||
        lowerQuery.split(' ').some(word => word.length > 2 && item.content.toLowerCase().includes(word))
      );
    });
  }, [correctedQuery, activeQuery, userKeywords, allResults]);

  const handleLocalSearch = (e: React.FormEvent) => {
    e.preventDefault();
    if (!innerSearchValue.trim()) return;

    // Unpaid users only get ONE search, ever. Block further searches and prompt to buy credits.
    if (!hasPaid && freeSearchUsed) {
      setSearchFeedback("You've used your free search. Buy credits to keep searching and unlock full lead access.");
      return;
    }
    
    // Save inner keyword search to Supabase
    saveSearchQuery(innerSearchValue, profile?.email);

    // If paid user, consume 1 credit
    if (hasPaid) {
      setCredits(prev => {
        const nextDaily = Math.max(0, prev.daily - 1);
        const nextTotal = Math.max(0, prev.total - 1);
        return { ...prev, daily: nextDaily, total: nextTotal };
      });
    } else {
      // Mark the free search as consumed, locally and in Supabase, so it can't be reused
      // by refreshing or logging back in.
      setFreeSearchUsed(true);
      if (profile?.id) {
        supabase.from('profiles').update({ free_search_used: true }).eq('id', profile.id);
      }
    }
    
    setIsSearchingTransition(true);
    setTimeout(() => {
      setActiveQuery(innerSearchValue);
      setIsSearchingTransition(false);
    }, 1500);
  };

  // Dynamic leads specific to workspace keywords
  const dynamicLeads = useMemo(() => {
    const defaultLeads = [
      { name: "Alpha Ventures", role: "Co-Founder", content: `urgently looking for expert solutions in ${userKeywords[0] || 'outreach'}. Must support workflows.`, platform: "LinkedIn", match: "94%", date: "Today, 10:14 AM" },
      { name: "@creator_flow", role: "Marketing Lead", content: `does anyone know the best tools to trigger active ${userKeywords[1] || 'branding'} campaigns in ${stateScope}?`, platform: "Instagram", match: "89%", date: "Today, 09:21 AM" },
      { name: "Digital Solutions LLC", role: "Ops Director", content: `Seeking consulting services regarding ${userKeywords[2] || 'automation'}. Paying premium.`, platform: "Twitter", match: "92%", date: "Yesterday" },
      { name: "Apex Global", role: "VP of Enterprise", content: `Can anyone recommend an n8n or Zapier developer for customized client onboarding in ${countyScope}?`, platform: "LinkedIn", match: "95%", date: "Yesterday" },
      { name: "@trend_master", role: "Brand Lead", content: `need urgent help optimizing video attention spikes on YouTube. DM me!`, platform: "YouTube", match: "86%", date: "2 days ago" },
      { name: "Vibe Tech Group", role: "Growth Hacker", content: `Looking for localized campaigns with hot conversion nodes. Budget is open.`, platform: "TikTok", match: "88%", date: "3 days ago" }
    ];
    return defaultLeads;
  }, [userKeywords, stateScope, countyScope]);

  // Attention capturing content hooks generator
  const attentionGrabbingContent = useMemo(() => {
    const k1 = userKeywords[0] || "Campaigns";
    const k2 = userKeywords[1] || "Growth";
    const k3 = userKeywords[2] || "Automation";
    return [
      { hook: `The 2026 Blueprint: Why ${k1} Is Outperforming Standard Channels`, reach: "14.2k", rate: "8.4% Integration", category: "High Impact" },
      { hook: `How we achieved rapid conversions in ${stateScope} utilizing automated signifiers`, reach: "9.8k", rate: "7.9% Match", category: "Localized" },
      { hook: `Stop using static lists — set up active nodes for ${k2} and ${k3}`, reach: "11.1k", rate: "9.1% Share Ratio", category: "Trending" },
      { hook: `A confidential guide to client retention using custom intelligence pipelines`, reach: "7.6k", rate: "8.2% Save Rate", category: "Premium Content" },
    ];
  }, [userKeywords, stateScope]);

  // Country Reach Breakdown
  const countryReachBreakdown = useMemo(() => {
    return [
      { country: "United States", percentage: 42, count: Math.round(totalReachNum * 0.42) },
      { country: "United Kingdom", percentage: 20, count: Math.round(totalReachNum * 0.20) },
      { country: "South Africa", percentage: 15, count: Math.round(totalReachNum * 0.15) },
      { country: "Canada", percentage: 13, count: Math.round(totalReachNum * 0.13) },
      { country: "Australia", percentage: 10, count: Math.round(totalReachNum * 0.10) },
    ];
  }, [totalReachNum]);

  // Hot Time Optimization slots
  const bestTimesToReach = useMemo(() => {
    return [
      { slot: "09:00 - 11:30 (AM)", engagement: "Peak YouTube & LinkedIn Search", indicator: "94% Hot" },
      { slot: "14:00 - 16:00 (PM)", engagement: "High Instagram & Twitter Retweets", indicator: "87% Active" },
      { slot: "18:00 - 20:30 (PM)", engagement: "Maximum TikTok Visual Spike", indicator: "98% Critical" }
    ];
  }, []);

  return (
    <div className="min-h-screen bg-gray-50 flex flex-col relative overflow-hidden">
      {/* Real-time Loader Overlay */}
      {isAuditing && (
        <div className="fixed inset-0 z-[200] flex items-center justify-center p-6 bg-white/40 backdrop-blur-md">
          <motion.div 
            initial={{ scale: 0.9, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            className="relative bg-white border border-orange-100 p-12 rounded-[3rem] shadow-2xl max-w-lg w-full text-center"
          >
            <div className="w-20 h-20 bg-orange-50 rounded-full flex items-center justify-center mx-auto mb-8 relative">
              <div className="absolute inset-0 rounded-full border-4 border-primary border-t-transparent animate-spin" />
              <Zap className="w-10 h-10 text-primary fill-primary" />
            </div>
            <h2 className="text-3xl font-black text-[#111] tracking-tight mb-4">Auditing Workspace...</h2>
            <p className="text-gray-500 font-medium mb-8">
              Your custom 2026 intelligence report and sales dashboard will be <span className="text-[#111] font-bold underline decoration-primary decoration-2">ready in the next few seconds.</span>
            </p>
            <div className="flex flex-col gap-3">
              <div className="flex justify-between items-center text-[10px] font-black uppercase text-gray-400">
                <span>Calibrating Neural Search Signifiers</span>
                <span>84%</span>
              </div>
              <div className="h-1.5 w-full bg-gray-100 rounded-full overflow-hidden">
                <div className="h-full bg-primary w-[84%] rounded-full shadow-[0_0_10px_rgba(249,115,36,0.5)]" />
              </div>
            </div>
          </motion.div>
        </div>
      )}

      {/* Main Header */}
      <header className="bg-white border-b border-gray-100 px-8 py-4 flex flex-col md:flex-row gap-4 items-center justify-between shadow-sm sticky top-0 z-40">
        <div className="flex items-center gap-3 w-full md:w-auto">
          <div className="bg-primary/10 p-2.5 rounded-2xl">
            <Zap className="w-6 h-6 text-primary fill-primary" />
          </div>
          <div>
            <h1 className="text-lg font-black tracking-tight text-[#111] flex items-center gap-2">
              <span>{activeWorkspace?.company_name || "Workspace Clients"} Intelligence Hub</span>
              {isOwner && (
                <span className="bg-[#111] text-white text-[9px] font-black px-2 py-0.5 rounded-md uppercase tracking-wider">
                  Admin Panel
                </span>
              )}
            </h1>
            <p className="text-[10px] text-gray-400 font-bold uppercase tracking-wider">
              Lead Hub Prospect Ledger
            </p>
          </div>
        </div>

        {/* Action Controls & Tab Switching */}
        <div className="flex flex-wrap items-center gap-3 w-full md:w-auto justify-end">
          {/* Main Workspace Navigation */}
          <div className="bg-gray-100 p-1.5 rounded-2xl flex gap-1 border border-gray-200/50">
            <button
              onClick={() => setActiveSection('leads')}
              className={`px-4 py-2 rounded-xl text-xs font-black uppercase tracking-wider transition-all ${
                activeSection === 'leads' ? 'bg-white text-[#111] shadow-sm' : 'text-gray-500 hover:text-[#111]'
              }`}
            >
              Lead Hub (Leads)
            </button>
            <button
              onClick={() => setActiveSection('social')}
              className={`px-4 py-2 rounded-xl text-xs font-black uppercase tracking-wider transition-all ${
                activeSection === 'social' ? 'bg-white text-[#111] shadow-sm' : 'text-gray-500 hover:text-[#111]'
              }`}
            >
              Social Audience
            </button>
          </div>

          {/* Admin Switch Board */}
          {isOwner && (
            <div className="flex items-center gap-2">
              <Button
                onClick={() => setIsAdminView(!isAdminView)}
                variant="outline"
                className={`rounded-xl font-bold h-11 text-xs px-4 uppercase tracking-wider transition-all ${
                  isAdminView
                    ? 'bg-primary border-primary text-white hover:bg-primary/95'
                    : 'border-gray-200 text-gray-700 hover:bg-gray-50'
                }`}
              >
                {isAdminView ? "Hide Admin Portal" : "Admin Approvals"}
              </Button>

              <div className="h-6 w-px bg-gray-200" />
              
              {/* Workspace Quick-Selector */}
              <div className="flex items-center gap-1.5 bg-gray-50 border border-gray-200 px-3 py-1.5 rounded-xl">
                <span className="text-[9px] font-black text-gray-400 uppercase">Viewing:</span>
                <select
                  className="bg-transparent border-none text-xs font-black text-[#111] focus:ring-0 cursor-pointer max-w-[140px]"
                  value={activeWorkspace?.id || ''}
                  onChange={(e) => {
                    const found = allProfiles.find((p: any) => p.id === e.target.value);
                    if (found) {
                      setActiveWorkspace(found);
                      setIsAdminView(false);
                    }
                  }}
                >
                  <option value={profile.id}>{profile.company_name} (Self)</option>
                  {allProfiles.filter((p: any) => p.id !== profile.id).map((p: any) => (
                    <option key={p.id} value={p.id}>
                      {p.company_name || p.email} ({p.is_approved ? 'Approved' : 'Pending'})
                    </option>
                  ))}
                </select>
              </div>
            </div>
          )}

          <div className="hidden lg:flex flex-col items-end px-3">
            <span className="text-[9px] font-black text-gray-400 uppercase tracking-wider">Access Tier</span>
            <span className="text-xs font-bold text-primary">{hasPaid ? "Premium Tier" : "Restricted Preview Tier"}</span>
          </div>

          {!hasPaid && (
            <Link
              to="/pricing"
              className="rounded-xl h-11 bg-primary hover:bg-orange-650 text-white text-xs font-black uppercase tracking-wider px-5 flex items-center gap-2 shadow-lg shadow-orange-500/10 transition-colors"
            >
              View Pricing <Zap className="w-3.5 h-3.5 fill-white" />
            </Link>
          )}

          <Button 
            onClick={handleLogout} 
            variant="outline" 
            className="rounded-xl h-11 border-gray-200 text-xs font-black uppercase text-gray-700 tracking-wider hover:bg-red-50 hover:text-red-600 hover:border-red-100"
          >
            Logout
          </Button>
        </div>
      </header>

      {/* Admin Approvals & User Management Drawer */}
      {isAdminView && isOwner && (
        <main className="p-8 max-w-7xl mx-auto w-full animate-in fade-in-50 slide-in-from-top-4 duration-200">
          <div className="bg-white rounded-[2rem] border border-orange-100 shadow-xl overflow-hidden">
            <div className="p-8 border-b border-gray-100 bg-orange-50/20 flex flex-col md:flex-row md:items-center justify-between gap-4">
              <div>
                <h2 className="text-xl font-black text-[#111] flex items-center gap-2">
                  <ShieldCheck className="w-5 h-5 text-primary" />
                  Administrator Approvals Panel
                </h2>
                <p className="text-xs text-gray-500 font-medium">Verify credentials and authorize unique workspace instances</p>
              </div>
              <div className="flex items-center gap-2 px-3 py-1.5 bg-white rounded-xl border border-gray-200 w-fit">
                <Users className="w-3.5 h-3.5 text-gray-400" />
                <span className="text-[10px] font-black uppercase text-gray-400">{allProfiles.length} Members Logged</span>
              </div>
            </div>
            
            <div className="overflow-x-auto">
              <table className="w-full text-left">
                <thead>
                  <tr className="border-b border-gray-100 bg-gray-50/50">
                    <th className="px-8 py-4 text-[10px] font-black text-gray-400 uppercase tracking-wider">Company & Client Registration</th>
                    <th className="px-8 py-4 text-[10px] font-black text-gray-400 uppercase tracking-wider">Scope Parameters</th>
                    <th className="px-8 py-4 text-[10px] font-black text-gray-400 uppercase tracking-wider">Status Verification</th>
                    <th className="px-8 py-4 text-right text-[10px] font-black text-gray-400 uppercase tracking-wider">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-50">
                  {allProfiles.map((user) => {
                    const isSelf = user.id === profile.id;
                    const reach = ['Instagram', 'TikTok', 'LinkedIn', 'YouTube', 'Twitter'].reduce(
                      (acc, plat) => acc + getPlatformReach(user.customer_keywords, plat), 0
                    );
                    return (
                      <tr key={user.id} className="hover:bg-gray-50/50 transition-colors">
                        <td className="px-8 py-6">
                          <div className="flex flex-col">
                            <span className="text-sm font-black text-[#111]">
                              {user.company_name || "New Registry"} {isSelf && " (You)"}
                            </span>
                            <span className="text-xs text-gray-400 font-medium">{user.email}</span>
                            <span className="text-[8px] text-gray-400 uppercase tracking-wider mt-1">ID: {user.id}</span>
                          </div>
                        </td>
                        <td className="px-8 py-6">
                          <div className="text-xs space-y-1">
                            <span className="font-bold text-gray-600 block">Pricing: <span className="text-primary">${user.selling_region?.pricing || 1500}</span></span>
                            <span className="text-[10px] font-medium text-gray-400 block truncate max-w-[200px]">
                              Keywords: {user.customer_keywords?.filter((k: any) => k).join(', ') || "None"}
                            </span>
                          </div>
                        </td>
                        <td className="px-8 py-6">
                          {user.is_approved ? (
                            <span className="inline-flex items-center gap-1.5 px-3 py-1 bg-green-50 text-green-600 rounded-full text-[10px] font-black uppercase">
                              <CheckCircle2 className="w-3.5 h-3.5 fill-green-50 text-green-600" /> Authorized
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1.5 px-3 py-1 bg-orange-50 text-orange-600 rounded-full text-[10px] font-black uppercase">
                              <Loader2 className="w-3 h-3 animate-spin" /> Pending Approval
                            </span>
                          )}
                        </td>
                        <td className="px-8 py-6 text-right">
                          <div className="flex items-center justify-end gap-3">
                            <Button
                              onClick={() => {
                                setActiveWorkspace(user);
                                setIsAdminView(false);
                              }}
                              className="bg-gray-100 hover:bg-gray-200 text-[#111] rounded-xl text-[10px] font-black uppercase tracking-wider px-4 h-9"
                            >
                              Explore Dashboard
                            </Button>
                            
                            {!user.is_approved && (
                              <Button 
                                onClick={() => approveUser(user.id)}
                                className="bg-primary hover:bg-orange-600 text-white rounded-xl text-[10px] font-black uppercase tracking-wider px-5 h-9"
                              >
                                Approve Access
                              </Button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Consulting Intake Leads Backup Section */}
            <div className="bg-white rounded-[2rem] border border-orange-100 shadow-xl overflow-hidden mt-10 animate-in fade-in-50 duration-300">
              <div className="p-8 border-b border-gray-100 bg-orange-50/20 flex flex-col md:flex-row md:items-center justify-between gap-4">
                <div>
                  <h2 className="text-xl font-black text-[#111] flex items-center gap-2">
                    <Zap className="w-5 h-5 text-primary" />
                    Consulting Intake Leads (Backup Repository)
                  </h2>
                  <p className="text-xs text-gray-500 font-medium">
                    100% durable local server backup of all consulting intakes. Prevents any data loss due to Google Forms setting restrictions.
                  </p>
                </div>
                <div className="flex items-center gap-2 px-3 py-1.5 bg-white rounded-xl border border-gray-200 w-fit">
                  <Clock className="w-3.5 h-3.5 text-gray-400" />
                  <span className="text-[10px] font-black uppercase text-gray-400">{consultingLeads.length} Intakes Saved</span>
                </div>
              </div>

              {loadingConsultingLeads ? (
                <div className="p-12 text-center text-xs text-gray-400 flex flex-col items-center gap-2">
                  <Loader2 className="w-5 h-5 animate-spin text-primary" />
                  <span>Loading local server database records...</span>
                </div>
              ) : consultingLeads.length === 0 ? (
                <div className="p-16 text-center text-xs text-gray-400">
                  <div className="bg-gray-50 max-w-sm mx-auto p-6 rounded-2xl border border-dashed border-gray-200">
                    <p className="font-bold text-gray-700 mb-1">No local leads found yet</p>
                    <p className="text-[11px] text-gray-500">When users submit the Consulting Intake form, their full profile and answers will be permanently archived and displayed here.</p>
                  </div>
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left">
                    <thead>
                      <tr className="border-b border-gray-100 bg-gray-50/50">
                        <th className="px-8 py-4 text-[10px] font-black text-gray-400 uppercase tracking-wider">Client & Contact Details</th>
                        <th className="px-8 py-4 text-[10px] font-black text-gray-400 uppercase tracking-wider">Business & Target Audience</th>
                        <th className="px-8 py-4 text-[10px] font-black text-gray-400 uppercase tracking-wider">Primary Service Interest</th>
                        <th className="px-8 py-4 text-right text-[10px] font-black text-gray-400 uppercase tracking-wider">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-50">
                      {consultingLeads.map((lead) => {
                        const isExpanded = expandedLeadId === lead.id;
                        
                        // Parse timestamp
                        const formattedTime = lead.timestamp 
                          ? new Date(lead.timestamp).toLocaleString()
                          : "Unknown time";

                        // Check primary service to style badge
                        const serviceStr = lead.primaryService || lead.primaryServiceInterest || "Not specified";
                        const isSoftware = serviceStr.includes("Software");
                        const isSocial = serviceStr.includes("Social");
                        const isAI = serviceStr.includes("AI");
                        const isMCP = serviceStr.includes("MCP");
                        
                        let badgeBg = "bg-gray-50 text-gray-600";
                        if (isSoftware) badgeBg = "bg-blue-50 text-blue-600";
                        else if (isSocial) badgeBg = "bg-pink-50 text-pink-600";
                        else if (isAI) badgeBg = "bg-purple-50 text-purple-600";
                        else if (isMCP) badgeBg = "bg-orange-50 text-orange-600";

                        return (
                          <React.Fragment key={lead.id}>
                            <tr className="hover:bg-gray-50/50 transition-colors">
                              <td className="px-8 py-5">
                                <div className="flex flex-col">
                                  <span className="text-sm font-black text-[#111]">{lead.name || "Anonymous Client"}</span>
                                  <span className="text-xs text-gray-500 font-medium flex items-center gap-1 mt-0.5">
                                    <Mail className="w-3 h-3 text-gray-400" /> {lead.email || "No email"}
                                  </span>
                                  {lead.whatsapp && (
                                    <span className="text-xs text-gray-500 font-medium flex items-center gap-1 mt-0.5">
                                      <Phone className="w-3 h-3 text-gray-400" /> {lead.whatsapp}
                                    </span>
                                  )}
                                  <span className="text-[9px] text-gray-400 flex items-center gap-1 mt-1.5 font-bold uppercase tracking-wider">
                                    <Calendar className="w-3 h-3" /> {formattedTime}
                                  </span>
                                </div>
                              </td>
                              <td className="px-8 py-5">
                                <div className="text-xs space-y-1">
                                  <span className="font-bold text-[#222] block">{lead.businessName || "No Business Name"}</span>
                                  <span className="text-[10px] text-gray-500 block line-clamp-1 max-w-[200px]" title={lead.businessDescription}>
                                    {lead.businessDescription || "No description provided"}
                                  </span>
                                  {lead.businessLocation && (
                                    <span className="text-[9px] font-black text-gray-400 block uppercase">
                                      Loc: {lead.businessLocation}
                                    </span>
                                  )}
                                </div>
                              </td>
                              <td className="px-8 py-5">
                                <div className="flex flex-col gap-1.5 items-start">
                                  <span className={`inline-flex px-2.5 py-1 rounded-full text-[9px] font-black uppercase tracking-wider ${badgeBg}`}>
                                    {serviceStr}
                                  </span>
                                  {lead.urgency && (
                                    <span className="text-[9px] font-bold text-orange-500 bg-orange-50 px-2 py-0.5 rounded uppercase">
                                      Urgency: {lead.urgency}
                                    </span>
                                  )}
                                </div>
                              </td>
                              <td className="px-8 py-5 text-right">
                                <Button
                                  onClick={() => setExpandedLeadId(isExpanded ? null : lead.id)}
                                  className="bg-gray-100 hover:bg-gray-200 text-[#111] rounded-xl text-[10px] font-black uppercase tracking-wider px-3.5 h-9 inline-flex items-center gap-1.5"
                                >
                                  {isExpanded ? (
                                    <>Collapse <ChevronUp className="w-3.5 h-3.5" /></>
                                  ) : (
                                    <>Expand Intake <ChevronDown className="w-3.5 h-3.5" /></>
                                  )}
                                </Button>
                              </td>
                            </tr>
                            
                            {/* Expanded details row */}
                            {isExpanded && (
                              <tr>
                                <td colSpan={4} className="px-8 py-6 bg-gray-50/60 border-y border-gray-100">
                                  <div className="bg-white p-6 rounded-2xl border border-gray-200 shadow-inner grid grid-cols-1 md:grid-cols-2 gap-6 animate-in slide-in-from-top-2 duration-200 text-left">
                                    <div className="md:col-span-2 border-b border-gray-100 pb-3 flex items-center justify-between">
                                      <h4 className="text-xs font-black text-[#111] uppercase tracking-wider flex items-center gap-1.5">
                                        <Zap className="w-3.5 h-3.5 text-primary" />
                                        Full Client Intake Assessment Form Answers
                                      </h4>
                                      <span className="text-[9px] text-gray-400 font-mono font-bold uppercase">ID: {lead.id}</span>
                                    </div>
                                    
                                    <div className="space-y-3">
                                      <div>
                                        <label className="text-[9px] font-black uppercase text-gray-400 tracking-wider">Business Challenge / Bottleneck</label>
                                        <p className="text-xs text-gray-750 font-medium bg-gray-55 p-2.5 rounded-xl border border-gray-100 mt-1 whitespace-pre-wrap">
                                          {lead.biggestChallenge || lead.businessDescription || "N/A"}
                                        </p>
                                      </div>
                                      
                                      <div>
                                        <label className="text-[9px] font-black uppercase text-gray-400 tracking-wider">Target Audience / Customer Base</label>
                                        <p className="text-xs text-gray-755 font-semibold mt-0.5">{lead.targetAudience || "N/A"}</p>
                                      </div>

                                      <div>
                                        <label className="text-[9px] font-black uppercase text-gray-400 tracking-wider">Platform Features & Scope Needed</label>
                                        <p className="text-xs text-gray-750 font-medium bg-gray-55 p-2.5 rounded-xl border border-gray-100 mt-1 whitespace-pre-wrap">
                                          {lead.features || lead.softwareFeatures || "N/A"}
                                        </p>
                                      </div>

                                      {lead.socialLinks && lead.socialLinks !== "N/A" && (
                                        <div>
                                          <label className="text-[9px] font-black uppercase text-gray-400 tracking-wider">Social Media Links</label>
                                          <p className="text-xs text-gray-750 font-medium mt-0.5 font-mono">{lead.socialLinks}</p>
                                        </div>
                                      )}
                                    </div>

                                    <div className="space-y-3">
                                      <div>
                                        <label className="text-[9px] font-black uppercase text-gray-400 tracking-wider">Branding & Visual Assets</label>
                                        <p className="text-xs text-gray-750 font-medium bg-gray-55 p-2.5 rounded-xl border border-gray-100 mt-1 whitespace-pre-wrap">
                                          {lead.businessBranding || "N/A"}
                                        </p>
                                      </div>

                                      <div className="grid grid-cols-2 gap-4">
                                        <div>
                                          <label className="text-[9px] font-black uppercase text-gray-400 tracking-wider">Has Domain?</label>
                                          <p className="text-xs text-gray-755 font-bold mt-0.5">{lead.hasDomain || "N/A"}</p>
                                        </div>
                                        <div>
                                          <label className="text-[9px] font-black uppercase text-gray-400 tracking-wider">Hosting Platform</label>
                                          <p className="text-xs text-gray-755 font-bold mt-0.5">{lead.hostingPlatform || "N/A"}</p>
                                        </div>
                                      </div>

                                      {lead.examples && lead.examples !== "None provided" && (
                                        <div>
                                          <label className="text-[9px] font-black uppercase text-gray-400 tracking-wider">Inspiration or Examples</label>
                                          <p className="text-xs text-gray-755 font-semibold mt-0.5">{lead.examples}</p>
                                        </div>
                                      )}

                                      <div>
                                        <label className="text-[9px] font-black uppercase text-gray-400 tracking-wider">Contact Preference & Intake Source</label>
                                        <p className="text-xs text-gray-750 font-medium bg-gray-55 p-2.5 rounded-xl border border-gray-100 mt-1 whitespace-pre-wrap">
                                          {lead.questions || "N/A"}
                                        </p>
                                      </div>
                                    </div>
                                  </div>
                                </td>
                              </tr>
                            )}
                          </React.Fragment>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        </main>
      )}

      {/* Main Panel Viewport */}
      {activeSection === 'social' && (
        <main className="p-4 sm:p-8 max-w-7xl mx-auto w-full text-[#1A1A1A]">
          <SocialAudience profile={profile} />
        </main>
      )}

      <div className={activeSection === 'social' ? 'hidden' : ''}>
      {activeTab === 'analytics' ? (
        /* ANALYTICAL DASHBOARD PAGE */
        <div className="relative w-full">
          {!isApproved && (
            <div className="absolute inset-0 z-10 flex flex-col items-center justify-center p-6 bg-white/20 backdrop-blur-[6px] select-none pointer-events-none">
              <div className="text-center max-w-lg mx-auto bg-white/95 border border-orange-100/80 shadow-2xl rounded-[2.5rem] p-10 flex flex-col items-center gap-6 animate-in zoom-in-95 duration-300 pointer-events-auto">
                <div className="w-16 h-16 bg-orange-50 rounded-2xl flex items-center justify-center shadow-inner relative animate-pulse">
                  <Lock className="w-8 h-8 text-primary" />
                </div>
                <div className="space-y-2">
                  <h3 className="text-xl font-black text-[#111] tracking-tight">Analytical Workspace Restricted</h3>
                  <p className="text-xs text-gray-500 font-semibold leading-relaxed">
                    This high-fidelity predictive workspace contains sensitive audience capture and conversion modeling datasets. Admin approval is required to unlock full access.
                  </p>
                </div>
                
                <div className="w-full bg-gray-50 border border-gray-100 p-4 rounded-2xl text-left flex items-start gap-4">
                  <ShieldCheck className="w-5 h-5 text-primary shrink-0 mt-0.5" />
                  <div className="space-y-1">
                    <p className="text-xs font-black text-gray-700">Workspace Authorization Pending</p>
                    <p className="text-[10px] text-gray-400 font-bold uppercase tracking-wider leading-relaxed">
                      Please contact your system administrator or wait for approval to unlock your 2026 intelligence pipeline.
                    </p>
                  </div>
                </div>
              </div>
            </div>
          )}


          <main className={`p-8 max-w-7xl mx-auto w-full grid grid-cols-1 lg:grid-cols-3 gap-8 text-[#1A1A1A] transition-all duration-300 ${!isApproved ? 'blur-md pointer-events-none select-none filter' : ''}`}>
          {/* Main Key metrics (Stats Grid) */}
          <div className="lg:col-span-3 grid grid-cols-1 md:grid-cols-4 gap-6">
            {[
              { label: "Platform Search Reach", value: `${totalReachNum.toLocaleString()} Users`, change: "Keyword Scoped", icon: Eye, desc: "Cumulative platform audience looking for your service offerings." },
              { label: "High-Intent Lead Yield", value: Math.round(totalReachNum * 0.005).toString(), change: "Filtered Target Nodes", icon: Zap, desc: "Leads with verifiable custom signifiers and purchase interest." },
              { label: "Conversion Rate Baseline", value: "1% - 3%", change: "Target Estimate", icon: CheckCircle2, desc: "Standard conversion metrics applied to estimated organic search reach." },
              { label: "Monthly Earnings Estimate", value: `$${minEarnings.toLocaleString()} - $${maxEarnings.toLocaleString()}`, change: "At 1%-3% CR", icon: Globe, desc: "Calculated prediction of potential monthly profit yields." }
            ].map((stat, i) => (
              <div key={i} className="bg-white p-6 rounded-3xl border border-gray-100 shadow-sm flex flex-col justify-between hover:shadow-md transition-all">
                <div>
                  <div className="flex justify-between items-start mb-4">
                    <div className="p-2.5 bg-gray-50 rounded-xl">
                      <stat.icon className={`w-5 h-5 ${i === 3 ? 'text-primary' : 'text-gray-400'}`} />
                    </div>
                    <span className="text-[9px] font-black text-green-600 bg-green-50 px-2 py-0.5 rounded-lg uppercase tracking-wider">{stat.change}</span>
                  </div>
                  <p className="text-[10px] font-black uppercase text-gray-400 tracking-wider mb-1">{stat.label}</p>
                  <p className={`text-2xl font-black text-[#111] leading-tight ${i === 3 ? 'text-primary' : ''}`}>{stat.value}</p>
                </div>
                <p className="text-[10px] text-gray-400 mt-4 leading-relaxed font-semibold">{stat.desc}</p>
              </div>
            ))}
          </div>

          {/* Analytics Predictions forecasting & charts */}
          <div className="lg:col-span-2 bg-white p-8 rounded-[2.5rem] border border-gray-100 shadow-sm min-h-[420px] flex flex-col justify-between">
            <div>
              <div className="flex items-center justify-between mb-2">
                <span className="text-[10px] font-black uppercase tracking-[0.1em] text-primary">Sales Predictive Analytics</span>
                <span className="inline-flex items-center gap-1 text-[10px] font-black uppercase text-green-600 bg-green-50 px-2 py-0.5 rounded-lg">
                  <TrendingUp className="w-3 h-3" /> Growth Curve 2026
                </span>
              </div>
              <h3 className="text-xl font-black text-[#111] tracking-tight mb-8">Estimated Projected Monthly Revenue Growth</h3>
            </div>
            
            <div className="h-[250px] w-full mt-4">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={mockSalesData}>
                  <defs>
                    <linearGradient id="colorSales" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#F97324" stopOpacity={0.15}/>
                      <stop offset="95%" stopColor="#F97324" stopOpacity={0}/>
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#E2E8F0" />
                  <XAxis dataKey="name" stroke="#94A3B8" fontSize={10} fontWeight="bold" axisLine={false} tickLine={false} />
                  <YAxis stroke="#94A3B8" fontSize={10} fontWeight="bold" axisLine={false} tickLine={false} tickFormatter={(v) => `$${v}`} />
                  <Tooltip 
                    contentStyle={{ backgroundColor: '#111', border: 'none', borderRadius: '16px', color: '#fff', fontSize: '11px', fontWeight: 'bold', padding: '12px' }}
                    itemStyle={{ color: '#F97324' }}
                  />
                  <Area type="monotone" dataKey="sales" stroke="#F97324" strokeWidth={3} fillOpacity={1} fill="url(#colorSales)" />
                  <Line type="monotone" dataKey="leads" stroke="#111" strokeWidth={2} />
                </AreaChart>
              </ResponsiveContainer>
            </div>
            
            <span className="text-[10px] text-gray-400 font-bold block mt-4 border-t border-gray-100 pt-4 uppercase tracking-wider text-center">
              Forecast is mathematically generated from a baseline customer pricing of ${servicePricing} USD at standard conversions.
            </span>
          </div>

          {/* Platform Reach Distribution */}
          <div className="bg-white p-8 rounded-[2.5rem] border border-gray-100 shadow-sm flex flex-col justify-between">
            <div>
              <span className="text-[10px] font-black uppercase tracking-[0.1em] text-gray-400 block mb-1">Platform reach parameters</span>
              <h3 className="text-xl font-black text-[#111] tracking-tight mb-6">Audience Platform Capture Ratio</h3>
            </div>

            <div className="h-[200px] w-full flex items-center justify-center">
              <ResponsiveContainer width="100%" height={100}>
                <PieChart>
                  <Pie
                    data={dynamicPlatformData}
                    cx="50%"
                    cy="50%"
                    innerRadius={60}
                    outerRadius={80}
                    paddingAngle={5}
                    dataKey="value"
                  >
                    {[
                      '#F97324', // Instagram
                      '#111111', // TikTok
                      '#0A66C2', // LinkedIn
                      '#FF0000', // YouTube
                      '#12B76A'  // Twitter
                    ].map((color, index) => (
                      <Cell key={`cell-${index}`} fill={color} />
                    ))}
                  </Pie>
                  <Tooltip />
                </PieChart>
              </ResponsiveContainer>
            </div>

            <div className="space-y-2.5 mt-6 border-t border-gray-50 pt-4">
              {[
                { name: "Instagram", color: "#F97324" },
                { name: "TikTok", color: "#111111" },
                { name: "LinkedIn", color: "#0A66C2" },
                { name: "YouTube", color: "#FF0000" },
                { name: "Twitter", color: "#12B76A" }
              ].map((plat, idx) => {
                const reach = getPlatformReach(userKeywords, plat.name);
                return (
                  <div key={plat.name} className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <div className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: plat.color }} />
                      <span className="text-xs font-bold text-gray-600">{plat.name}</span>
                    </div>
                    <span className="text-xs font-black text-[#111]">
                      {reach} searches ({((reach / totalReachNum) * 100).toFixed(0)}%)
                    </span>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Bento Grid Layer for Country Reach & Best times */}
          <div className="lg:col-span-2 bg-[#111] text-white p-8 rounded-[2.5rem] relative overflow-hidden flex flex-col justify-between">
            <div className="absolute top-0 right-0 w-32 h-32 bg-primary/20 blur-3xl -mr-16 -mt-16" />
            
            <div className="relative z-10 grid grid-cols-1 md:grid-cols-2 gap-8">
              {/* Country Reach */}
              <div className="space-y-6">
                <div className="space-y-1">
                  <span className="text-[10px] font-black uppercase tracking-wider text-primary">Regional demographics</span>
                  <h4 className="text-lg font-black tracking-tight">Geo-Country Reach Distribution</h4>
                </div>

                <div className="space-y-3.5">
                  {countryReachBreakdown.map((item) => (
                    <div key={item.country} className="space-y-1">
                      <div className="flex justify-between items-center text-xs font-bold text-gray-300">
                        <span className="flex items-center gap-1.5">
                          <Globe className="w-3.5 h-3.5 text-gray-500" />
                          {item.country}
                        </span>
                        <span>{item.percentage}% ({item.count} searchers)</span>
                      </div>
                      <div className="h-2 w-full bg-white/10 rounded-full overflow-hidden">
                        <div className="h-full bg-primary rounded-full" style={{ width: `${item.percentage}%` }} />
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* Best Times to Reach Audience */}
              <div className="space-y-6 border-t md:border-t-0 md:border-l border-white/15 pt-6 md:pt-0 md:pl-8">
                <div className="space-y-1">
                  <span className="text-[10px] font-black uppercase tracking-wider text-primary font-mono select-none">Temporal metrics</span>
                  <h4 className="text-lg font-black tracking-tight">Best Times For Maximum Engagement</h4>
                </div>

                <div className="space-y-4">
                  {bestTimesToReach.map((time, idx) => (
                    <div key={idx} className="bg-white/5 border border-white/10 p-3.5 rounded-2xl space-y-1.5 flex flex-col justify-between hover:border-primary/50 transition-colors">
                      <div className="flex items-center justify-between">
                        <span className="text-[10px] font-black uppercase text-gray-400 font-mono flex items-center gap-1">
                          <Clock className="w-3.5 h-3.5 text-primary" />
                          Slot #{idx+1}
                        </span>
                        <span className="text-[9px] font-black text-green-400 bg-green-500/10 px-2 py-0.5 rounded-md uppercase">
                          {time.indicator}
                        </span>
                      </div>
                      <div>
                        <p className="text-sm font-black text-white">{time.slot}</p>
                        <p className="text-[10px] text-gray-400 font-medium">{time.engagement}</p>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
            
            <p className="text-[9px] text-gray-500 font-bold uppercase mt-8 border-t border-white/10 pt-4 text-center">
              Temporal optimization based on historical 2026 cognitive activity models.
            </p>
          </div>

          {/* Audience Engagement - Content Attention Grabbers */}
          <div className="bg-white p-8 rounded-[2.5rem] border border-gray-100 shadow-sm flex flex-col justify-between">
            <div className="space-y-1 mb-6">
              <span className="text-[10px] font-black uppercase tracking-wider text-primary">Signifier response metrics</span>
              <h3 className="text-xl font-black text-[#111] tracking-tight">High-Attention Content Promoters</h3>
              <p className="text-xs text-gray-400 font-medium">Content hooks that generated interest on user keywords.</p>
            </div>

            <div className="space-y-4 flex-1">
              {attentionGrabbingContent.map((item, idx) => (
                <div key={idx} className="p-4 bg-gray-50 border border-gray-100 rounded-3xl space-y-1 flex flex-col justify-between">
                  <div className="flex justify-between items-center">
                    <span className="text-[9px] font-black text-primary bg-orange-50 px-2 py-0.5 rounded-lg uppercase tracking-wider">
                      {item.category}
                    </span>
                    <span className="text-[10px] font-bold text-gray-400 flex items-center gap-1">
                      <Zap className="w-3 h-3 text-primary" />
                      {item.reach} reach
                    </span>
                  </div>
                  <p className="text-xs font-bold text-gray-800 leading-relaxed italic mt-1.5">
                    "{item.hook}"
                  </p>
                  <span className="text-[9px] font-black uppercase text-gray-400 block mt-2">
                    Predicted interaction: {item.rate}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </main>
        </div>
      ) : activeTab === 'discovery' ? (
        /* DISCOVERY HUB (SOCIAL SEARCH ENGINE & LEADS) */
        <main className="p-4 sm:p-8 max-w-7xl mx-auto w-full text-[#1A1A1A] space-y-6 sm:space-y-12">
          {/* Section 1: Dynamic Social Media Search Engine */}
          <div className="bg-white rounded-2xl sm:rounded-[2.5rem] border border-gray-100 shadow-xl overflow-hidden p-4 sm:p-8 space-y-6">
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-gray-100 pb-6">
              <div>
                <h2 className="text-xl font-black text-[#111] tracking-tight flex items-center gap-2">
                  <Search className="w-5 h-5 text-primary" />
                  Intent Search Engine
                </h2>
                <p className="text-xs text-gray-500 font-medium">Scrape social channels (Instagram, TikTok, LinkedIn, Twitter, YouTube) for buyer signifiers</p>
              </div>

              <div className="flex flex-wrap items-center gap-3">
                {/* Credits Widget */}
                <div className="flex items-center gap-2 bg-orange-50 border border-orange-100/50 rounded-xl px-3 py-1.5 shadow-sm">
                  <Zap className="w-3.5 h-3.5 text-primary fill-primary" />
                  <div className="flex flex-col text-left">
                    <span className="text-[8px] font-black text-gray-400 uppercase tracking-wider leading-none">Daily Credit</span>
                    <span className="text-xs font-black text-[#111] leading-none mt-1">
                      {hasPaid ? `${credits.daily} / 5` : '0 / 0'}
                    </span>
                  </div>
                </div>

                <div className="flex items-center gap-2 bg-[#111] border border-gray-800 rounded-xl px-3 py-1.5 shadow-sm">
                  <Zap className="w-3.5 h-3.5 text-orange-400 fill-orange-400" />
                  <div className="flex flex-col text-left">
                    <span className="text-[8px] font-black text-gray-500 uppercase tracking-wider leading-none">Total Credit</span>
                    <span className="text-xs font-black text-white leading-none mt-1">
                      {hasPaid ? `${credits.total} / 150` : '0 / 150'}
                    </span>
                  </div>
                </div>

                <span className="text-[10px] font-black bg-orange-100 text-primary border border-primary/20 px-3 py-1.5 rounded-xl uppercase flex items-center gap-1">
                  <span className="w-1.5 h-1.5 rounded-full bg-primary animate-ping" />
                  {hasPaid ? "Premium Tier" : "Restricted Preview Tier (No Credits)"}
                </span>

                <span className="text-[10px] font-black bg-gray-100 border border-gray-200 text-gray-700 px-3 py-1.5 rounded-xl uppercase">
                  Workspace Keywords: {userKeywords.slice(0, 3).filter(k => k).join(', ') || "outreach"}
                </span>
              </div>
            </div>

            {/* Locked Content Container */}
            <div className="relative">
              <div className="space-y-6">
                {/* Keyword Search Field */}
                <form onSubmit={handleLocalSearch} className="relative w-full max-w-2xl mx-auto">
                  <div className="relative flex flex-col sm:flex-row items-stretch sm:items-end bg-gray-50 border border-gray-200 rounded-2xl p-2 gap-2 focus-within:border-primary focus-within:ring-2 focus-within:ring-primary/10 transition-all shadow-sm">
                    <div className="flex items-start flex-1">
                      <Search className="w-5 h-5 text-gray-400 ml-3 mt-2.5 shrink-0" />
                      <textarea
                        ref={innerSearchTextareaRef}
                        value={innerSearchValue}
                        onChange={(e) => {
                          setInnerSearchValue(e.target.value);
                          autoResizeInnerTextarea(e.target);
                        }}
                        onKeyDown={(e) => {
                          if (e.key === "Enter" && !e.shiftKey) {
                            e.preventDefault();
                            handleLocalSearch(e as unknown as React.FormEvent);
                          }
                        }}
                        disabled={!hasPaid && freeSearchUsed}
                        placeholder={!hasPaid && freeSearchUsed ? "Free search used — buy credits to search again" : "e.g. 'AI automation services' — just the client type, not your whole business"}
                        rows={1}
                        style={{ height: "auto", minHeight: "2.5rem", overflowY: "auto", maxHeight: "240px" }}
                        className="border-none shadow-none focus-visible:ring-0 focus:outline-none resize-none text-sm bg-transparent pl-2 pr-2 py-2.5 w-full font-bold placeholder:font-medium placeholder:text-gray-400 leading-snug"
                      />
                    </div>
                    <Button 
                      type="submit" 
                      disabled={isLoadingResults || isSearchingTransition || (!hasPaid && freeSearchUsed)} 
                      className="h-10 px-6 rounded-xl bg-primary hover:bg-orange-600 text-white text-xs font-black uppercase tracking-wider gap-2 shadow-md shadow-orange-500/20 shrink-0"
                    >
                      {isLoadingResults || isSearchingTransition ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                      ) : (
                        <>Run Agents <Zap className="w-3.5 h-3.5 fill-white" /></>
                      )}
                    </Button>
                  </div>
                  <p className="text-center text-[10px] text-gray-400 font-bold uppercase tracking-wider mt-3">
                    {activeQuery ? `Currently searching: "${activeQuery}"` : `Default matching workspace keyword: "${userKeywords[0] || 'leads'}"`}
                  </p>
                  {searchFeedback && (
                    <p className="text-center text-[10px] text-orange-600 font-black uppercase tracking-wider mt-2">
                      {searchFeedback}
                    </p>
                  )}
                </form>

                {correctedQuery && (
                  <div className="mt-3 bg-orange-50/50 border border-orange-100 rounded-2xl p-4 text-xs font-bold text-orange-750 max-w-2xl mx-auto text-center flex flex-col sm:flex-row items-center justify-center gap-2 shadow-sm shadow-orange-500/5">
                    <div className="flex items-center gap-1.5 shrink-0">
                      <span className="w-2 h-2 rounded-full bg-orange-500 animate-pulse" />
                      <span className="uppercase text-[9px] tracking-widest text-orange-850 font-black">Search Correction</span>
                    </div>
                    <span>
                      We found similar demand for <span className="underline decoration-2 underline-offset-2 text-primary font-black uppercase tracking-wider">"{correctedQuery}"</span> instead of <code className="bg-orange-100/50 px-1.5 py-0.5 rounded font-mono">"{activeQuery}"</code>.
                    </span>
                  </div>
                )}

                {/* Live Search Table View */}
                <div className="border border-gray-100 rounded-[2rem] overflow-hidden bg-gray-50/20 relative">
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse min-w-[1000px]">
                      <thead>
                        <tr className="border-b border-gray-100 bg-gray-100/30 text-[11px] font-black text-gray-400 uppercase tracking-wider">
                          <th className="px-8 py-5">Platform</th>
                          <th className="px-8 py-5">Demand Content & Intent</th>
                          <th className="px-8 py-5">Location</th>
                          <th className="px-8 py-5">Time</th>
                          <th className="px-8 py-5 text-right whitespace-nowrap">Source Profile</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-gray-50 bg-white">
                        {/* Unpaid users get exactly 3 full lead results from their one free search (no blur — the leads themselves are the free sample); the "Source" link stays locked until they buy credits. */}
                        {filteredResults.length > 0 && !isSearchingTransition ? (
                          (hasPaid ? filteredResults.slice(0, credits.maxTotal || 150) : filteredResults.slice(0, 3)).map((result, idx) => {
                            const isBlurred = false;
                            return (
                              <motion.tr 
                                key={result.id} 
                                initial={{ opacity: 0, y: 10 }}
                                animate={{ opacity: 1, y: 0 }}
                                transition={{ delay: idx * 0.02 }}
                                className={`hover:bg-orange-50/5 transition-colors group ${isBlurred ? "filter blur-[4px] select-none pointer-events-none opacity-40" : ""}`}
                              >
                              <td className="px-8 py-6">
                                <div className="flex items-center gap-2">
                                  <PlatformIcon platform={result.platform} />
                                  <div className="bg-gray-100 border border-gray-200 text-[9px] font-black uppercase tracking-wider px-2 py-0.5 rounded-lg text-gray-400">
                                    {result.platform}
                                  </div>
                                </div>
                              </td>
                              <td 
                                onClick={() => setSelectedIntent(result)}
                                className="px-8 py-6 max-w-md cursor-pointer group/intent hover:bg-orange-50/30 transition-all duration-200"
                                title="Click to view full details"
                              >
                                <p className="text-sm font-bold text-[#111] mb-2 line-clamp-2 leading-relaxed group-hover/intent:text-primary transition-colors">
                                  {scrubLocationFromContent(result.content, result.location)}
                                </p>
                                <div className="flex items-center gap-4 text-[10px] font-bold text-gray-400">
                                  <div className="flex gap-1">
                                    {result.hashtags && result.hashtags.filter(tag => !isLocationHashtag(tag, result.location)).map(tag => (
                                      <span key={tag} className="text-primary font-bold">{tag}</span>
                                    ))}
                                  </div>
                                </div>
                              </td>
                              <td className="px-8 py-6">
                                <div className="flex items-center gap-2 text-xs font-bold text-gray-500">
                                  <Globe className="w-3.5 h-3.5 text-gray-400" />
                                  {result.location}
                                </div>
                              </td>
                              <td className="px-8 py-6">
                                <span className="text-xs font-bold text-gray-400">
                                  {result.time}
                                </span>
                              </td>
                              <td className="px-8 py-6 text-right">
                                {result.locked || !result.sourceUrl ? (
                                  <button
                                    disabled
                                    className="inline-flex items-center rounded-xl border border-gray-200 bg-gray-50 text-gray-400 gap-2 text-[10px] font-black uppercase px-4 py-2 cursor-not-allowed select-none"
                                    title="Buy a $99 pack to unlock source links"
                                  >
                                    🔒 Locked
                                  </button>
                                ) : (
                                  <a 
                                    href={result.sourceUrl}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="inline-flex items-center rounded-xl border border-primary/25 bg-orange-50 text-primary hover:bg-primary hover:text-white transition-all gap-2 text-[10px] font-black uppercase px-4 py-2 transform hover:scale-[1.03]"
                                  >
                                    Open Source <ExternalLink className="w-3 h-3" />
                                  </a>
                                )}
                              </td>
                            </motion.tr>
                          ); })
                        ) : (
                          <tr>
                            <td colSpan={6} className="px-8 py-24 text-center">
                              <div className="flex flex-col items-center gap-4">
                                <Loader2 className="w-8 h-8 text-primary animate-spin" />
                                <p className="text-gray-400 text-xs font-black uppercase tracking-[0.1em]">AI Crawling Intent Databases...</p>
                              </div>
                            </td>
                          </tr>
                        )}
                      </tbody>
                    </table>
                  </div>

                  {!hasPaid && filteredResults.length > 0 && (
                    <div className="relative bg-gradient-to-t from-white via-white/95 to-transparent pt-16 pb-12 flex flex-col items-center justify-center text-center p-8 z-20 pointer-events-auto">
                      <div className="bg-white border border-orange-100 rounded-[2rem] p-8 max-w-lg shadow-2xl relative">
                        <div className="absolute -top-4 left-1/2 -translate-x-1/2 bg-primary text-white font-black px-5 py-2 rounded-full text-[9px] uppercase tracking-widest flex items-center gap-1 shadow-md">
                          <Zap className="w-3 h-3 fill-white" /> Free Search Used
                        </div>
                        <h3 className="text-base font-black text-gray-950 mb-3 mt-2 leading-snug uppercase tracking-tight">
                          You've seen your 15 free leads
                        </h3>
                        <p className="text-gray-650 text-xs font-bold leading-relaxed mb-6">
                          Buy credits (<strong className="text-primary font-black text-orange-600">R1,600</strong>) to unlock unlimited searches, 150 monthly credits, and every locked source link.
                        </p>
                        <div className="flex flex-col sm:flex-row gap-3 justify-center items-center">
                          <Link
  to="/pricing"
  className="w-full sm:w-auto text-center rounded-xl bg-primary hover:bg-orange-650 text-white px-6 py-3.5 text-xs font-black uppercase tracking-wider transition-all shadow-lg shadow-orange-500/10 flex items-center justify-center gap-2"
>
  View Plans <Zap className="w-3.5 h-3.5 fill-white" />
</Link>
                          <Link 
                            to="/digital-consulting-pros#payment-section"
                            className="w-full sm:w-auto text-center rounded-xl bg-gray-50 hover:bg-gray-150 text-gray-550 px-6 py-3.5 text-xs font-bold uppercase tracking-wider transition-all border border-gray-200"
                          >
                            See Pricing Setup
                          </Link>
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>


        </main>
      ) : (
        /* INTEL DATASET PAGE */
        <main className="p-4 sm:p-8 max-w-7xl mx-auto w-full text-[#1A1A1A] space-y-6">
          <DatasetViewer />
        </main>
      )}
      </div>

      {/* Demand Intent Detail Popup */}
      <AnimatePresence>
        {selectedIntent && (
          <div className="fixed inset-0 z-[110] flex items-center justify-center p-4 text-[#1A1A1A]">
            <motion.div 
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setSelectedIntent(null)}
              className="absolute inset-0 bg-black/60 backdrop-blur-sm"
            />
            <motion.div 
              initial={{ opacity: 0, scale: 0.95, y: 20 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 20 }}
              className="relative w-full max-w-xl bg-white rounded-[2.5rem] shadow-2xl overflow-hidden border border-gray-100"
            >
              <div className="p-10">
                <div className="flex justify-between items-center mb-6">
                  <div className="flex items-center gap-3">
                    <PlatformIcon platform={selectedIntent.platform} />
                    <div className="bg-orange-50 border border-orange-100 text-[10px] font-black uppercase tracking-wider px-3 py-1 rounded-xl text-primary">
                      {selectedIntent.platform}
                    </div>
                  </div>
                  <button 
                    onClick={() => setSelectedIntent(null)}
                    className="w-10 h-10 flex items-center justify-center rounded-full hover:bg-gray-100 text-gray-400 transition-colors"
                  >
                    <X className="w-5 h-5" />
                  </button>
                </div>

                <div className="space-y-6 text-left">
                  <div>
                    <h3 className="text-[10px] font-black uppercase tracking-wider text-gray-400 mb-2">Demand Content & Intent</h3>
                    <p className="text-base font-bold text-gray-900 leading-relaxed bg-gray-50 p-6 rounded-3xl border border-gray-100 font-sans whitespace-pre-wrap">
                      {scrubLocationFromContent(selectedIntent.content, selectedIntent.location)}
                    </p>
                  </div>

                  <div className="grid grid-cols-2 gap-4">
                    <div className="bg-gray-50 border border-gray-100 rounded-2xl p-4">
                      <p className="text-[9px] font-black uppercase tracking-wider text-gray-400 mb-1">Target Location</p>
                      <div className="flex items-center gap-1.5 text-xs font-bold text-gray-700">
                        <Globe className="w-3.5 h-3.5 text-primary" />
                        {selectedIntent.location}
                      </div>
                    </div>

                    <div className="bg-gray-50 border border-gray-100 rounded-2xl p-4">
                      <p className="text-[9px] font-black uppercase tracking-wider text-gray-400 mb-1">Posted Time</p>
                      <div className="flex items-center gap-1.5 text-xs font-bold text-gray-700">
                        <Clock className="w-3.5 h-3.5 text-primary" />
                        {selectedIntent.time}
                      </div>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-4">
                    <div className="bg-gray-50 border border-gray-100 rounded-2xl p-4">
                      <p className="text-[9px] font-black uppercase tracking-wider text-gray-400 mb-1">Platform</p>
                      <div className="flex items-center gap-1.5 text-xs font-bold text-gray-700">
                        {selectedIntent.platform}
                      </div>
                    </div>

                    <div className="bg-gray-50 border border-gray-100 rounded-2xl p-4">
                      <p className="text-[9px] font-black uppercase tracking-wider text-gray-400 mb-1">Status</p>
                      <div className="flex items-center gap-1.5 text-xs font-bold text-gray-700">
                        {selectedIntent.contactStatus}
                      </div>
                    </div>
                  </div>

                  {selectedIntent.hashtags && selectedIntent.hashtags.length > 0 && (
                    <div>
                      <p className="text-[9px] font-black uppercase tracking-wider text-gray-400 mb-2">Campaign Hashtags</p>
                      <div className="flex flex-wrap gap-1.5">
                        {selectedIntent.hashtags.filter(tag => !isLocationHashtag(tag, selectedIntent.location)).map(tag => (
                          <span key={tag} className="bg-orange-50 border border-orange-100/50 text-xs font-extrabold text-primary px-3 py-1 rounded-xl">
                            {tag}
                          </span>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
};

export default function Dashboard() {
  const [searchParams, setSearchParams] = useSearchParams();
  const query = searchParams.get("q") || "";
  const [searchValue, setSearchValue] = useState(query);
  const headerSearchTextareaRef = useRef<HTMLTextAreaElement>(null);
  const autoResizeHeaderTextarea = (el: HTMLTextAreaElement | null) => {
    if (!el) return;
    el.style.height = "auto";
    el.style.height = Math.min(el.scrollHeight, 160) + "px"; // smaller max — this is a compact header bar
  };

  // Lets free users download their search results as a CSV. Deliberately never touches
  // sourceUrl at all — only platform/content/location/time are exported — so a locked
  // result can't leak its real link through the download even by accident.
  const downloadResultsAsCSV = (results: DemandResult[]) => {
    if (!results || results.length === 0) return;
    const headers = ["Platform", "Content", "Location", "Time"];
    const escapeCsv = (val: string) => `"${String(val ?? "").replace(/"/g, '""')}"`;
    const rows = results.map(r => [r.platform, r.content, r.location, r.time].map(escapeCsv).join(","));
    const csvContent = [headers.map(escapeCsv).join(","), ...rows].join("\n");
    const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `signalmerge-leads-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const [liveResults, setLiveResults] = useState<DemandResult[]>([]);
  const [selectedIntent, setSelectedIntent] = useState<DemandResult | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [correctedQuery, setCorrectedQuery] = useState<string | null>(null);
  const [session, setSession] = useState<Session | null>(null);

  // --- Guest (not-signed-up) search limiting: 2 free searches, 5 leads each. ---
  // No account exists yet for a guest, so there's nothing server-side to tie a counter
  // to — this is tracked in localStorage instead. It's a soft limit (clearing storage
  // resets it), which is the right trade-off for a pre-signup trust-building preview,
  // not the actual paid-tier enforcement (that happens server-side once someone has an
  // account — see checkLeadAccessAndGetLimit in server.ts).
  const GUEST_SEARCH_LIMIT = 2;
  const GUEST_STORAGE_KEY = "sm_guest_searches_used";
  // Read synchronously from localStorage at decision time (not from React state) for the
  // actual gate check — state can be stale for a moment if a new search fires before a
  // previous one's state update has landed, which was very likely why the limit felt
  // inconsistent (blocking too early, or showing results and the limit popup together).
  const readGuestSearchesUsed = (): number => {
    try {
      return parseInt(localStorage.getItem(GUEST_STORAGE_KEY) || "0", 10) || 0;
    } catch {
      return 0;
    }
  };
  const [guestSearchesUsed, setGuestSearchesUsed] = useState<number>(readGuestSearchesUsed);
  const [showGuestLimitModal, setShowGuestLimitModal] = useState(false);
  const recordGuestSearch = () => {
    const next = readGuestSearchesUsed() + 1;
    try {
      localStorage.setItem(GUEST_STORAGE_KEY, String(next));
    } catch {}
    setGuestSearchesUsed(next); // for display only — the gate itself always re-reads localStorage directly
  };

  const [isAuthLoading, setIsAuthLoading] = useState(true);
  const [isAuthModalOpen, setIsAuthModalOpen] = useState(false);
  const [isUnlockChoiceModalOpen, setIsUnlockChoiceModalOpen] = useState(false);
  const [socialPlanJustPurchased, setSocialPlanJustPurchased] = useState(false);
  const [authEmail, setAuthEmail] = useState("");
  const [authPassword, setAuthPassword] = useState("");
  const [authStep, setAuthStep] = useState<'input' | 'sent' | 'loading'>('input');
  const [authMode, setAuthMode] = useState<'login' | 'signup'>('login');
  const [signupCompanyName, setSignupCompanyName] = useState("");
  const [signupLocation, setSignupLocation] = useState("");
  const authStepRef = React.useRef(authStep);
  useEffect(() => {
    authStepRef.current = authStep;
  }, [authStep]);

  useEffect(() => {
    if (isAuthModalOpen) {
      setAuthMode('login');
      setAuthError(null);
      setAuditError(null);
    }
  }, [isAuthModalOpen]);
  const [authError, setAuthError] = useState<string | null>(null);
  const [hasClickedYoco, setHasClickedYoco] = useState(false);
  const [isVerifyingPayment, setIsVerifyingPayment] = useState(false);
  const [verificationStatus, setVerificationStatus] = useState("Checking transactions...");

  useEffect(() => {
    console.log("Initializing Supabase Auth listeners...");
    supabase.auth.getSession().then(({ data: { session }, error }) => {
      if (error) console.error("Error getting session:", error);
      if (session) {
        console.log("Session detected:", session.user.email);
        setSession(session);
      }
      setIsAuthLoading(false);
    });

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, session) => {
      console.log("Auth state change event:", event, session?.user?.email);
      setSession(session);
      if (session && event === 'SIGNED_IN') {
        setIsAuthModalOpen(false);
      }
    });

    return () => subscription.unsubscribe();
  }, []);

  useEffect(() => {
    const action = searchParams.get("action");
    const paymentStatus = searchParams.get("payment");
    const paymentEmail = searchParams.get("email");
    const paymentPlan = searchParams.get("plan"); // "299" or "99" — set by Yoco's redirectOnPaymentSuccess, not browser storage

    if (paymentStatus === "success") {
      const emailToConfirm = paymentEmail || session?.user?.email;

      // Which plan was bought travels in the URL Yoco redirects back to (see
      // startCheckout in PricingPage.tsx), not in localStorage — so this works
      // correctly no matter which device actually completes the Yoco payment,
      // including a different device than the one that started checkout.
      const pendingPlan = paymentPlan === "299" ? "plan_299" : "plan_99";

      if (emailToConfirm && pendingPlan === "plan_299") {
        fetch('/api/auth/confirm-social-plan', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email: emailToConfirm })
        })
          .then(res => res.json())
          .then(data => {
            if (data && data.success) {
              setAuditCompleted(true);
              setSignupSuccess(true);
              setUserProfile((prev: any) => ({
                ...prev,
                hasPaid80: true,
                has_social_plan: true,
                is_approved: true,
                lead_credits: data.user?.leadCredits ?? prev?.lead_credits,
              }));
              setSocialPlanJustPurchased(true);
            }
          })
          .catch(() => {});
      } else if (emailToConfirm) {
        fetch('/api/auth/confirm-subscription', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email: emailToConfirm })
        })
          .then(res => res.json())
          .then(data => {
            if (data && data.success) {
              setAuditCompleted(true);
              setSignupSuccess(true);
              setUserProfile((prev: any) => ({ ...prev, hasPaid80: true, is_approved: true }));
            }
          })
          .catch(() => {});
      }
      const newParams = new URLSearchParams(searchParams);
      newParams.delete("payment");
      newParams.delete("email");
      newParams.delete("plan");
      setSearchParams(newParams);
    }

    if (action === "unlock" && !session) {
      setIsUnlockChoiceModalOpen(true);
      const newParams = new URLSearchParams(searchParams);
      newParams.delete("action");
      setSearchParams(newParams);
    }
  }, [searchParams, session, setSearchParams]);

  const handleLogin = () => {
    setIsAuthModalOpen(true);
    setAuthStep('input');
    setAuthError(null);
    setAuthPassword("");
  };

  const submitAuth = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanEmail = authEmail.trim().toLowerCase();
    
    console.log("submitAuth triggered with email:", cleanEmail);
    if (!authPassword) {
      setAuthError("Please provide your login password.");
      return;
    }

    setAuthStep('loading');
    setAuthError(null);

    try {
      const { data, error } = await supabase.auth.signInWithPassword({
        email: cleanEmail,
        password: authPassword
      });

      if (error) {
        console.error("Login authentication failure:", error);
        setAuthError(`Authentication failed: ${error.message}`);
        setAuthStep('input');
      } else {
        console.log("Signed in successfully!");
        setIsAuthModalOpen(false);
      }
    } catch (err: any) {
      console.error("Unexpected error during login:", err);
      setAuthError(`An unexpected error occurred: ${err.message || 'Unknown error'}`);
      setAuthStep('input');
    }
  };

  const handleLogout = async () => {
    await supabase.auth.signOut();
  };

  useEffect(() => {
    let cancelled = false; // guards against a slower, superseded request overwriting a newer one's state

    async function fetchLiveResults() {
      if (!query) {
        setLiveResults([]);
        setError(null);
        setCorrectedQuery(null);
        return;
      }

      // Guest search limit — read fresh from localStorage right now, not from React
      // state, which can be a render or two behind if searches fire in quick succession.
      if (!session && readGuestSearchesUsed() >= GUEST_SEARCH_LIMIT) {
        if (!cancelled) {
          setShowGuestLimitModal(true);
          setLiveResults([]);
          setIsLoading(false);
        }
        return;
      }
      
      // Save query input to Supabase
      saveSearchQuery(query, session?.user?.email);
      
      setIsLoading(true);
      setError(null);
      setCorrectedQuery(null);
      try {
        const results = await searchSocialMedia(query, session?.user?.email);
        if (cancelled) return; // a newer search superseded this one — don't apply stale results
        if (results && (results as any)._paywalled) {
          const reason = (results as any).reason;
          setLiveResults([]);
          setError(
            reason === "free_searches_exhausted"
              ? "You've used both free searches. Buy a $99 pack (150 leads) to keep searching."
              : "You've used all 150 leads in your pack. Purchase another $99 pack to keep searching."
          );
          setIsLoading(false);
          return;
        }
        if (results && (results as any)._rateLimited) {
          setLiveResults(results || []);
          setError("AI Scanner is busy. Showing results from 2026 database.");
          if ((results as any).correctedQuery) {
            setCorrectedQuery((results as any).correctedQuery);
          }
        } else {
          setLiveResults(results);
          if ((results as any).correctedQuery) {
            setCorrectedQuery((results as any).correctedQuery);
          }
        }
        if (!session) {
          recordGuestSearch();
        }
      } catch (err: any) {
        if (cancelled) return;
        console.error("Live search failed:", err);
        setError("AI Scanning is at capacity. Using 2026 discovery database.");
      } finally {
        if (!cancelled) setIsLoading(false);
      }
    }

    fetchLiveResults();
    return () => {
      cancelled = true;
    };
  }, [query]);

  const databaseResults = useMemo(() => {
    const clientsAsResults: DemandResult[] = mockClients.map(client => {
      let sourceUrl = `https://www.google.com/search?q=${encodeURIComponent(client.name + ' ' + client.handle)}`;
      
      const cleanHandle = client.handle.startsWith('@') ? client.handle.substring(1) : client.handle;
      
      if (client.platform === 'Twitter') {
        sourceUrl = `https://x.com/${cleanHandle}`;
      } else if (client.platform === 'LinkedIn') {
        sourceUrl = `https://www.linkedin.com/in/${cleanHandle}`;
      } else if (client.platform === 'Reddit') {
        sourceUrl = `https://www.reddit.com/${cleanHandle.startsWith('u/') ? cleanHandle : 'u/' + cleanHandle}`;
      } else if (client.platform === 'Instagram') {
        sourceUrl = `https://www.instagram.com/${cleanHandle}`;
      }

      return {
        id: `client-${client.id}`,
        platform: client.platform as any,
        content: client.intent,
        hashtags: [`${client.score}% Match`],
        location: client.location,
        contactStatus: 'Hot Prospect',
        time: '2026',
        sourceUrl
      };
    });

    return [...tiktokDataset, ...instagramDataset, ...clientsAsResults];
  }, []);

  const allResults = useMemo(() => {
    return [...liveResults, ...databaseResults];
  }, [liveResults, databaseResults]);

  const filteredResults = useMemo(() => {
    const source = allResults;
    const effectiveQuery = correctedQuery || query;

    if (!effectiveQuery) return source.slice(0, 10);
    const lowerQuery = effectiveQuery.toLowerCase();
    const targetCountry = detectQueryCountry(lowerQuery);
    
    // Filter results that match the query
    const matches = source.filter(item => {
      if (targetCountry) {
        const itemLoc = item.location.toLowerCase();
        const itemContent = item.content.toLowerCase();
        let isCountryMatch = false;

        if (targetCountry === "china" && (itemLoc.includes("china") || itemLoc.includes("hong kong") || itemLoc.includes("hongkong") || itemContent.includes("china") || itemContent.includes("chinese"))) isCountryMatch = true;
        else if (targetCountry === "philippines" && (itemLoc.includes("philippines") || itemLoc.includes("manila") || itemLoc.includes("philipines"))) isCountryMatch = true;
        else if (targetCountry === "thailand" && (itemLoc.includes("thailand") || itemLoc.includes("bangkok"))) isCountryMatch = true;
        else if (targetCountry === "vietnam" && (itemLoc.includes("vietnam") || itemLoc.includes("hanoi") || itemLoc.includes("viet nam"))) isCountryMatch = true;
        else if (targetCountry === "hong kong" && (itemLoc.includes("hong kong") || itemLoc.includes("hongkong"))) isCountryMatch = true;
        else if (targetCountry === "singapore" && itemLoc.includes("singapore")) isCountryMatch = true;
        else if (targetCountry === "sweden" && (itemLoc.includes("sweden") || itemLoc.includes("stockholm") || itemLoc.includes("gothenburg") || itemContent.includes("sweden") || itemContent.includes("swedish"))) isCountryMatch = true;
        else if (targetCountry === "switzerland" && (itemLoc.includes("switzerland") || itemLoc.includes("zurich") || itemLoc.includes("geneva") || itemLoc.includes("swiss") || itemContent.includes("switzerland") || itemContent.includes("swiss"))) isCountryMatch = true;
        else if (targetCountry === "italy" && (itemLoc.includes("italy") || itemLoc.includes("milan") || itemLoc.includes("italian") || itemContent.includes("italy") || itemContent.includes("italian"))) isCountryMatch = true;
        else if (targetCountry === "usa" && (itemLoc.includes("usa") || itemLoc.includes("united states") || itemLoc.includes("ny") || itemLoc.includes("ca") || itemLoc.includes("tx") || itemLoc.includes("fl") || itemLoc.includes("wa"))) isCountryMatch = true;
        else if (targetCountry === "uk" && (itemLoc.includes("uk") || itemLoc.includes("united kingdom") || itemLoc.includes("london") || itemLoc.includes("ireland"))) isCountryMatch = true;
        else if (targetCountry === "south africa" && (itemLoc.includes("south africa") || itemLoc.includes("johannesburg") || itemLoc.includes("cape town") || itemLoc.includes("durban") || itemLoc.includes("pretoria") || itemLoc.includes("port elizabeth") || itemLoc.includes("soweto") || itemLoc.includes("sandton") || itemLoc.includes("sa"))) isCountryMatch = true;
        else if (itemLoc.includes(targetCountry)) isCountryMatch = true;

        if (!isCountryMatch) return false;
      }

      return (
        item.content.toLowerCase().includes(lowerQuery) ||
        (item.hashtags && item.hashtags.some(tag => tag.toLowerCase().includes(lowerQuery))) ||
        item.location.toLowerCase().includes(lowerQuery) ||
        item.platform.toLowerCase().includes(lowerQuery) ||
        lowerQuery.split(' ').some(word => word.length > 2 && item.content.toLowerCase().includes(word))
      );
    });

    return matches;
  }, [correctedQuery, query, allResults]);

  const handleSearch = (e: React.FormEvent) => {
    e.preventDefault();
    if (!searchValue.trim()) return;
    
    setIsScanning(true);
    setTimeout(() => {
      setSearchParams({ q: searchValue });
      setIsScanning(false);
    }, 3500);
  };

  const handleDownloadResults = () => {
    const currentQuery = query || "All Signals";
    const appOrigin = window.location.origin;
    const exportDate = new Date().toLocaleDateString('en-US', {
      year: 'numeric',
      month: 'long',
      day: 'numeric'
    });

    const tableRows = filteredResults.map((result, idx) => {
      const isBlurred = idx >= 15;
      const displayContent = isBlurred 
        ? "This high-intent 2026 demand source contains direct contact information and verified location channel logs."
        : result.content;
      
      const hashtagsHtml = result.hashtags && result.hashtags.length > 0
        ? result.hashtags.map(tag => `<span style="color:#f97316; margin-right:6px; font-weight:bold;">#${tag.replace('#', '')}</span>`).join('')
        : '';

      return `
        <tr style="border-bottom: 1px solid #f3f4f6; transition: background-color 0.2s; ${isBlurred ? 'opacity: 0.5; user-select: none;' : ''}">
          <td style="padding: 20px 24px; font-size: 14px;">
            <span style="display: inline-block; padding: 4px 10px; font-size: 10px; font-weight: 900; text-transform: uppercase; border-radius: 8px; background-color: #f3f4f6; color: #4b5563; border: 1px solid #e5e7eb;">
              ${result.platform}
            </span>
          </td>
          <td style="padding: 20px 24px; max-width: 500px; vertical-align: top;">
            <div style="${isBlurred ? 'filter: blur(5px);' : ''}">
              <p style="font-size: 14px; font-weight: 700; color: #111827; line-height: 1.6; margin-bottom: 6px;">
                ${displayContent}
              </p>
              <div style="font-size: 10px; color: #9ca3af; font-weight: 700; display: flex; gap: 8px;">
                <span>${result.time}</span>
                <span>${hashtagsHtml}</span>
              </div>
            </div>
          </td>
          <td style="padding: 20px 24px; font-size: 14px; color: #4b5563; font-weight: 700; vertical-align: top;">
            <div style="display: flex; align-items: center; gap: 6px; ${isBlurred ? 'filter: blur(5px);' : ''}">
              📍 ${result.location}
            </div>
          </td>
          <td style="padding: 20px 24px; font-size: 12px; color: #9ca3af; font-weight: 600; vertical-align: top;">
            ${result.time}
          </td>
          <td style="padding: 20px 24px; text-align: right; vertical-align: top;">
            <button 
              onclick="window.open('${appOrigin}/?action=unlock', '_blank')"
              style="display: inline-flex; align-items: center; gap: 6px; border-radius: 12px; border: 1px solid #f97316; background-color: rgba(254, 243, 199, 0.5); color: #ea580c; font-size: 10px; font-weight: 900; text-transform: uppercase; padding: 10px 18px; transition: all 0.2s; cursor: pointer; box-shadow: 0 0 10px rgba(249,115,36,0.15);"
              onmouseover="this.style.backgroundColor='#f97316'; this.style.color='#ffffff'; this.style.boxShadow='0 0 15px rgba(249,115,36,0.35)';"
              onmouseout="this.style.backgroundColor='rgba(254, 243, 199, 0.5)'; this.style.color='#ea580c'; this.style.boxShadow='0 0 10px rgba(249,115,36,0.15)';"
            >
              Unlock Source ↗
            </button>
          </td>
        </tr>
      `;
    }).join('');

    const htmlContent = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Signalmerge Demand Results — ${currentQuery}</title>
  <style>
    @import url('https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;900&display=swap');
    body {
      font-family: 'Inter', sans-serif;
      background-color: #fcfcfc;
      margin: 0;
      color: #374151;
      -webkit-font-smoothing: antialiased;
    }
    .container {
      max-width: 1100px;
      margin: 0 auto;
      padding: 48px 16px;
    }
    .header-banner {
      background-color: #ffffff;
      border: 1px solid #ffedd5;
      border-radius: 32px;
      padding: 32px 48px;
      box-shadow: 0 10px 25px -5px rgba(249, 115, 36, 0.05);
      margin-bottom: 40px;
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: space-between;
      gap: 24px;
      position: relative;
      overflow: hidden;
    }
    @media (min-width: 768px) {
      .header-banner {
        flex-direction: row;
        text-align: left;
      }
    }
    .header-banner::after {
      content: "";
      position: absolute;
      right: -96px;
      top: -96px;
      width: 256px;
      height: 256px;
      background-color: #fff7ed;
      border-radius: 9999px;
      filter: blur(48px);
      opacity: 0.6;
      pointer-events: none;
    }
    .badge {
      display: inline-flex;
      align-items: center;
      gap: 8px;
      background-color: #ffedd5;
      color: #c2410c;
      padding: 4px 12px;
      border-radius: 9999px;
      font-size: 10px;
      font-weight: 900;
      text-transform: uppercase;
      letter-spacing: 0.05em;
      margin-bottom: 12px;
    }
    .title {
      font-size: 28px;
      font-weight: 900;
      color: #111827;
      letter-spacing: -0.025em;
      margin: 0 0 12px 0;
    }
    .subtitle {
      font-size: 14px;
      font-weight: 600;
      color: #9ca3af;
      margin: 0;
    }
    .btn-primary {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      height: 56px;
      padding: 0 32px;
      background-color: #f97324;
      color: #ffffff;
      border: none;
      border-radius: 16px;
      font-size: 12px;
      font-weight: 900;
      text-transform: uppercase;
      letter-spacing: 0.1em;
      transition: all 0.2s;
      box-shadow: 0 10px 15px -3px rgba(249, 115, 36, 0.2);
      cursor: pointer;
      text-decoration: none;
    }
    .btn-primary:hover {
      background-color: #ea580c;
      transform: translateY(-1px);
    }
    .table-card {
      background-color: #ffffff;
      border: 1px solid #f3f4f6;
      border-radius: 32px;
      box-shadow: 0 10px 25px -5px rgba(0, 0, 0, 0.02);
      overflow: hidden;
      margin-bottom: 40px;
    }
    .table-responsive {
      overflow-x: auto;
    }
    table {
      width: 100%;
      border-collapse: collapse;
      text-align: left;
      min-width: 800px;
    }
    th {
      border-bottom: 1px solid #f3f4f6;
      background-color: rgba(249, 250, 251, 0.5);
      padding: 16px 24px;
      font-size: 11px;
      font-weight: 900;
      color: #9ca3af;
      text-transform: uppercase;
      letter-spacing: 0.05em;
    }
    .footer-cta {
      margin-top: 40px;
      background-color: #111827;
      color: #ffffff;
      border-radius: 32px;
      padding: 48px;
      text-align: center;
      position: relative;
      overflow: hidden;
      box-shadow: 0 20px 25px -5px rgba(0, 0, 0, 0.1);
    }
    .footer-cta-title {
      font-size: 24px;
      font-weight: 900;
      letter-spacing: -0.025em;
      margin: 0 0 12px 0;
    }
    .footer-cta-desc {
      font-size: 14px;
      color: #9ca3af;
      font-weight: 500;
      line-height: 1.625;
      max-width: 600px;
      margin: 0 auto 24px auto;
    }
    .footer-actions {
      display: flex;
      flex-direction: column;
      justify-content: center;
      gap: 16px;
    }
    @media (min-width: 640px) {
      .footer-actions {
        flex-direction: row;
      }
    }
    .btn-secondary {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      height: 56px;
      padding: 0 32px;
      background-color: transparent;
      border: 1px solid #374151;
      color: #d1d5db;
      border-radius: 16px;
      font-size: 12px;
      font-weight: 900;
      text-transform: uppercase;
      letter-spacing: 0.1em;
      transition: all 0.2s;
      cursor: pointer;
    }
    .btn-secondary:hover {
      border-color: #4b5563;
      color: #ffffff;
    }
  </style>
</head>
<body>
  <div class="container">
    <header class="header-banner">
      <div>
        <div class="badge">⚡ Signalmerge Demand Export</div>
        <h1 class="title">Demand signals for "${currentQuery}"</h1>
        <p class="subtitle">Exported on ${exportDate} • Crawford Discovery Engine v4</p>
      </div>
      <div>
        <button onclick="window.open('${appOrigin}/?action=unlock', '_blank')" class="btn-primary">
          Unlock Workspace
        </button>
      </div>
    </header>

    <div class="table-card">
      <div class="table-responsive">
        <table>
          <thead>
            <tr>
              <th style="width: 15%;">Platform</th>
              <th style="width: 50%;">Demand Content & Intent</th>
              <th style="width: 15%;">Location</th>
              <th style="width: 10%;">Time</th>
              <th style="width: 10%; text-align: right;">Source</th>
            </tr>
          </thead>
          <tbody>
            ${tableRows}
          </tbody>
        </table>
      </div>
    </div>

    <div class="footer-cta">
      <h2 class="footer-cta-title">Want direct access to verified source channels?</h2>
      <p class="footer-cta-desc">
        Unlock usernames, real-time message links, and automatic follow-up workflows by logging in or building your own customized discovery engine workspace.
      </p>
      <div class="footer-actions">
        <button onclick="window.open('${appOrigin}/?action=unlock', '_blank')" class="btn-primary">
          Create Workspace & Unlock Feeds
        </button>
        <button onclick="window.open('${appOrigin}/?action=unlock', '_blank')" class="btn-secondary">
          Sign In
        </button>
      </div>
    </div>
  </div>
</body>
</html>`;

    const blob = new Blob([htmlContent], { type: 'text/html' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `signalmerge-demand-report-${currentQuery.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.html`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const [onboardingData, setOnboardingData] = useState({
    email: "",
    password: "",
    companyName: "",
    location: "",
    socials: {
      instagram: "",
      linkedin: "",
      facebook: "",
      tiktok: ""
    },
    customerPhrases: ["", "", "", "", ""],
    customerKeywords: ["", "", "", "", ""],
    usp: "",
    sellingRegion: {
      county: "",
      state: "",
      pricing: 1500,
      integrations: [] as string[]
    }
  });
  const [auditStep, setAuditStepIdx] = useState(0);
  const [auditCompleted, setAuditCompleted] = useState(false);
  const [showBIDashboard, setShowBIDashboard] = useState(false);
  const [isSigningUp, setIsSigningUp] = useState(false);
  const [signupSuccess, setSignupSuccess] = useState(false);
  const [userProfile, setUserProfile] = useState<any>(null);
  const [isProfileLoading, setIsProfileLoading] = useState(false);
  const [isScanning, setIsScanning] = useState(false);
  const [isTermsModalOpen, setIsTermsModalOpen] = useState(false);
  const [auditError, setAuditError] = useState<string | null>(null);

  const handleNextStep = (currentStep: number) => {
    setAuditError(null);
    setAuthError(null);
    
    if (currentStep === 0) {
      if (!onboardingData.companyName.trim()) {
        setAuditError("Company Name is required.");
        return;
      }
      if (!onboardingData.location.trim()) {
        setAuditError("Location / Headquarters is required.");
        return;
      }
      setAuditStepIdx(1);
    } else if (currentStep === 1) {
      if (!onboardingData.socials.instagram.trim()) {
        setAuditError("Instagram URL is required. Please provide a link as part of your Social Infrastructure.");
        return;
      }
      if (!onboardingData.socials.linkedin.trim()) {
        setAuditError("LinkedIn URL is required. Please provide a link as part of your Social Infrastructure.");
        return;
      }
      if (!onboardingData.socials.facebook.trim()) {
        setAuditError("Facebook URL is required. Please provide a link as part of your Social Infrastructure.");
        return;
      }
      if (!onboardingData.socials.tiktok.trim()) {
        setAuditError("TikTok URL is required. Please provide a link as part of your Social Infrastructure.");
        return;
      }
      setAuditStepIdx(2);
    } else if (currentStep === 2) {
      if (!onboardingData.usp.trim()) {
        setAuditError("Unique Selling Point (USP) is required.");
        return;
      }
      const unfilledPhraseIndex = onboardingData.customerPhrases.findIndex(p => !p.trim());
      if (unfilledPhraseIndex !== -1) {
        setAuditError(`Please fill in all 5 phrases describing your target. Phrase ${unfilledPhraseIndex + 1} is empty.`);
        return;
      }
      setAuditStepIdx(3);
    } else if (currentStep === 3) {
      const unfilledKeywordIndex = onboardingData.customerKeywords.findIndex(k => !k.trim());
      if (unfilledKeywordIndex !== -1) {
        setAuditError(`Please fill in all 5 core keywords. Keyword ${unfilledKeywordIndex + 1} is empty.`);
        return;
      }
      if (!onboardingData.sellingRegion.pricing || onboardingData.sellingRegion.pricing <= 0) {
        setAuditError("Offer Pricing is required and must be greater than zero.");
        return;
      }
      setAuditStepIdx(4);
    } else if (currentStep === 4) {
      if (!onboardingData.sellingRegion.integrations || onboardingData.sellingRegion.integrations.length === 0) {
        setAuditError("Please select at least one Core System Integration to continue.");
        return;
      }
      setAuditStepIdx(5);
    }
  };

  const handlePrevStep = (prevStep: number) => {
    setAuditError(null);
    setAuthError(null);
    setAuditStepIdx(prevStep);
  };

  useEffect(() => {
    const checkProfile = async () => {
      if (session?.user) {
        setIsProfileLoading(true);
        try {
          const { data, error } = await supabase
            .from('profiles')
            .select('*')
            .eq('id', session.user.id)
            .maybeSingle();

          // Diagnostic: shows exactly what Supabase returned for this account, so you can
          // confirm in DevTools -> Console whether lead_credits/has_paid_80 actually arrived
          // from the database as expected, or whether the row/columns weren't found.
          console.log('[Signalmerge] profiles row for', session.user.id, session.user.email, '=>', {
            error,
            lead_credits: data?.lead_credits,
            has_paid_80: data?.has_paid_80,
            is_approved: data?.is_approved,
            audit_completed: data?.audit_completed,
          });
          
          const isAdminSession = data?.role === 'admin';

          if (data) {
            setUserProfile(data);
            if (data.audit_completed || isAdminSession) {
              console.log("Existing audit or admin master session found, skipping onboarding");
              setOnboardingData(prev => ({
                ...prev,
                companyName: data.company_name || "",
                location: data.location || "",
                socials: data.socials || prev.socials,
                customerPhrases: data.customer_phrases || prev.customerPhrases,
                customerKeywords: data.customer_keywords || prev.customerKeywords,
                usp: data.usp || "",
                sellingRegion: {
                  state: data.selling_region?.state || "",
                  county: data.selling_region?.county || "",
                  pricing: data.selling_region?.pricing || 1500,
                  integrations: data.selling_region?.integrations || []
                }
              }));
              setAuditCompleted(true);
              setShowBIDashboard(true);
            }
          } else if (isAdminSession) {
            console.log("Admin session found but no database profile row exists yet, allowing dashboard access directly.");
            setAuditCompleted(true);
            setShowBIDashboard(true);
          }
        } catch (err) {
          console.error("Error checking profile:", err);
        } finally {
          setIsProfileLoading(false);
        }
      } else {
        setIsProfileLoading(false);
      }
    };
    checkProfile();
  }, [session]);

  const handleDirectSignup = async (signupCompany: string, signupLocation: string, signupEmail: string, signupPw: string) => {
    setAuditError(null);
    setAuthError(null);

    const emailVal = signupEmail.trim();
    const companyVal = signupCompany.trim();
    const locationVal = signupLocation.trim();
    const pwVal = signupPw.trim();

    if (!companyVal) {
      setAuditError("Company Name is required.");
      return;
    }
    if (!locationVal) {
      setAuditError("Location / Headquarters is required.");
      return;
    }
    if (!emailVal) {
      setAuditError("Email Address is required.");
      return;
    }
    if (!pwVal) {
      setAuditError("Secure Password is required.");
      return;
    }
    if (pwVal.length < 6) {
      setAuditError("Secure Password must be at least 6 characters.");
      return;
    }

    setIsSigningUp(true);

    try {
      // 1. Create the Auth account in Supabase / Mock backend
      const { data: authData, error: signUpError } = await supabase.auth.signUp({
        email: emailVal,
        password: pwVal,
        options: {
          emailRedirectTo: window.location.origin,
        }
      });

      if (signUpError) {
        setAuthError(`Registration failed: ${signUpError.message}`);
        setIsSigningUp(false);
        return;
      }

      const userId = authData.user?.id;
      if (userId) {
        // Use the searched keywords if any exist, or defaults
        const defaultKeywords = query ? [query, 'saas', 'marketing', 'ai', 'leads'] : ['saas', 'marketing', 'ai', 'leads', 'clients'];
        const defaultPhrases = ['looking for services', 'need recommendations', 'urgently hiring', 'anyone know of', 'looking for specialist'];
        
        // 2. Save the details directly to profiles
        const { error: upsertError } = await supabase
          .from('profiles')
          .upsert({
            id: userId,
            email: emailVal,
            company_name: companyVal,
            location: locationVal,
            socials: { instagram: "https://instagram.com", linkedin: "https://linkedin.com", facebook: "https://facebook.com", tiktok: "https://tiktok.com" },
            customer_phrases: defaultPhrases,
            customer_keywords: defaultKeywords,
            usp: "Registered workspace client waiting for admin activation.",
            selling_region: { state: "Global", county: "Worldwide", pricing: 1500, integrations: ["Zapier", "n8n"] },
            audit_completed: true,
            is_approved: true, // Admin approval requirement removed — workspace is active immediately on signup
            lead_credits: 0, // New users start with 0 leads — they buy 150 via "Buy Credits"
            updated_at: new Date().toISOString(),
          });

        if (upsertError) console.error("Error saving user profile:", upsertError);

        // Update the onboardingData state so the UI reflects them
        setOnboardingData(prev => ({
          ...prev,
          email: emailVal,
          companyName: companyVal,
          location: locationVal,
          customerKeywords: defaultKeywords,
          customerPhrases: defaultPhrases
        }));
      }

      // 3. Immediately log the user in to populate session and take them to the workspace
      try {
        const { data: signInData, error: signInError } = await supabase.auth.signInWithPassword({
          email: emailVal,
          password: pwVal
        });
        if (!signInError && signInData.session) {
          setSession(signInData.session);
        }
      } catch (logErr) {
        console.warn("Bypassed autologin trigger:", logErr);
      }

      setAuditCompleted(true);
      setStartedSignup(false);
      setIsAuthModalOpen(false); // Close auth modal if signing up from inside the modal
    } catch (err: any) {
      setAuthError(`An unexpected error occurred: ${err.message}`);
    } finally {
      setIsSigningUp(false);
    }
  };

  const handleActivateWorkspace = async () => {
    setIsVerifyingPayment(true);
    setVerificationStatus("Verifying transaction authorization with Yoco gateway...");
    
    // 1. Simulate secure transaction checking
    setTimeout(async () => {
      setVerificationStatus("Establishing secure node tunnels for Crawford Crawler...");
      
      setTimeout(async () => {
        setVerificationStatus("Registering paid license key with Signalmerge servers...");
        
        try {
          // 2. Call local `/api/auth/confirm-subscription` endpoint
          const emailInput = onboardingData.email || session?.user?.email;
          if (emailInput) {
            await fetch('/api/auth/confirm-subscription', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ email: emailInput })
            }).catch(() => {});
          }

          // 3. Update the database profile to `is_approved = true`
          const activeUserId = session?.user?.id;
          if (activeUserId) {
            await supabase
              .from('profiles')
              .update({ is_approved: true })
              .eq('id', activeUserId);
              
            // Also update the local state so it reflects immediately
            setUserProfile(prev => prev ? { ...prev, is_approved: true } : {
              id: activeUserId,
              email: emailInput || "",
              company_name: onboardingData.companyName,
              location: onboardingData.location,
              is_approved: true,
              role: 'user',
              customer_keywords: onboardingData.customerKeywords,
              customer_phrases: onboardingData.customerPhrases,
              usp: onboardingData.usp,
              selling_region: onboardingData.sellingRegion,
              created_at: new Date().toISOString()
            } as any);
          }

          setIsVerifyingPayment(false);
          setAuditCompleted(true);
          setSignupSuccess(true);
        } catch (err) {
          console.error("Verification error:", err);
          // Fallback to local success if any network hiccups during review
          setIsVerifyingPayment(false);
          setAuditCompleted(true);
          setSignupSuccess(true);
        }
      }, 1000);
    }, 1200);
  };

  const [startedSignup, setStartedSignup] = useState(false);

  // Sends the user straight to the fixed Yoco payment link (R1,600 / 150 leads unlock).
  // Used by all "Buy Credits"/"Unlock" buttons across the dashboard.
  const handleYocoCheckout = () => {
    const targetEmail = onboardingData.email || session?.user?.email || "";
    const url = `https://pay.yoco.com/mergemega?amount=1600${targetEmail ? `&email=${encodeURIComponent(targetEmail)}` : ""}`;
    window.location.href = url;
  };

  const toggleIntegration = (tool: string) => {
    const current = onboardingData.sellingRegion.integrations || [];
    let updated;
    if (current.includes(tool)) {
      updated = current.filter(t => t !== tool);
    } else {
      updated = [...current, tool];
    }
    setOnboardingData({
      ...onboardingData,
      sellingRegion: {
        ...onboardingData.sellingRegion,
        integrations: updated
      }
    });
  };

  const isUserOwner = userProfile?.role === 'admin';

  // Moved here (was previously declared AFTER the `startedSignup` early return below,
  // which is a React Rules of Hooks violation — a useMemo that only runs on some
  // renders and not others causes React to throw and crash the whole component. This
  // was very likely the actual cause of "the signup button leads nowhere": clicking it
  // set startedSignup=true, which changed which branch renders, which changed how many
  // hooks got called, which crashes React. Every hook must run unconditionally, on
  // every render, before any early return — this is now positioned correctly for that.
  const mergedProfile = useMemo(() => {
    if (!session) return null;
    return { ...(userProfile || {}), id: session.user.id, email: session.user.email, role: isUserOwner ? 'admin' : (userProfile?.role || 'user'), hasPaid80: session?.user?.hasPaid80 || userProfile?.has_paid_80 || isUserOwner, leadCredits: userProfile?.lead_credits ?? 0 };
  }, [session, userProfile, isUserOwner]);

  if (startedSignup && !auditCompleted) {
    return (
      <div className="min-h-screen bg-[#F9FAFB] flex flex-col items-center justify-center p-4 sm:p-6 pb-20 selection:bg-orange-100 selection:text-orange-600 animate-in fade-in duration-200">
        <div className="max-w-md w-full">
          {/* Back button */}
          <div className="mb-6 w-full flex flex-col gap-4">
            <button 
              onClick={() => {
                setStartedSignup(false);
                setSearchParams({});
              }}
              className="self-start flex items-center gap-2 text-gray-500 hover:text-primary transition-colors font-black text-xs uppercase tracking-wider bg-white px-4 py-2.5 rounded-xl border border-gray-100 shadow-sm transition-all hover:scale-[1.02] active:scale-[0.98]"
            >
              <ArrowLeft className="w-3.5 h-3.5 text-primary" />
              Back to Discovery Hub
            </button>
            <div className="flex items-center gap-3 mt-2">
              <div className="w-10 h-10 bg-primary rounded-xl flex items-center justify-center shadow-lg shadow-orange-500/20 shrink-0">
                <Zap className="text-white w-5 h-5 fill-white" />
              </div>
              <div>
                <h1 className="text-xl md:text-2xl font-black text-[#111] tracking-tight">Create Workspace</h1>
                <p className="text-gray-500 font-medium text-xs">Set up your customer intelligence workspace</p>
              </div>
            </div>
          </div>

          <motion.div 
            initial={{ opacity: 0, scale: 0.95 }}
            animate={{ opacity: 1, scale: 1 }}
            className="bg-white border border-gray-100 rounded-3xl p-8 md:p-10 shadow-2xl shadow-orange-500/5 relative overflow-hidden"
          >
            <div className="space-y-6">
              <div className="flex items-center gap-3 mb-4">
                <div className="p-2 bg-orange-50 rounded-lg">
                  <User className="w-5 h-5 text-primary" />
                </div>
                <h3 className="text-lg font-black text-[#111]">Workspace Setup</h3>
              </div>

              {authError && (
                <div className="p-4 bg-red-50 border border-red-100 rounded-2xl select-text">
                  <p className="text-xs text-red-600 font-bold">{authError}</p>
                </div>
              )}

              {auditError && (
                <div className="p-4 bg-red-50 border border-red-100 rounded-2xl select-text flex items-center gap-2">
                  <span className="w-2.5 h-2.5 rounded-full bg-red-500 animate-ping inline-block shrink-0" />
                  <p className="text-xs text-red-600 font-bold">{auditError}</p>
                </div>
              )}

              <form onSubmit={(e) => {
                e.preventDefault();
                handleDirectSignup(
                  onboardingData.companyName,
                  onboardingData.location,
                  onboardingData.email,
                  onboardingData.password
                );
              }} className="space-y-4">
                <div className="space-y-2">
                  <label className="text-[10px] font-black uppercase tracking-wider text-gray-400 ml-1">Company Name</label>
                  <div className="relative">
                    <User className="absolute left-4 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400 pointer-events-none" />
                    <Input 
                      type="text"
                      required
                      value={onboardingData.companyName}
                      onChange={e => setOnboardingData({...onboardingData, companyName: e.target.value})}
                      placeholder="e.g. Doe Consulting Group"
                      className="pl-12 h-14 rounded-2xl border-gray-100 bg-gray-50 focus:border-primary transition-all font-bold placeholder:font-medium placeholder:text-gray-400"
                    />
                  </div>
                </div>

                <div className="space-y-2">
                  <label className="text-[10px] font-black uppercase tracking-wider text-gray-400 ml-1">Headquarters / Location</label>
                  <div className="relative">
                    <Globe className="absolute left-4 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400 pointer-events-none" />
                    <Input 
                      type="text"
                      required
                      value={onboardingData.location}
                      onChange={e => setOnboardingData({...onboardingData, location: e.target.value})}
                      placeholder="e.g. San Francisco, CA"
                      className="pl-12 h-14 rounded-2xl border-gray-100 bg-gray-50 focus:border-primary transition-all font-bold placeholder:font-medium placeholder:text-gray-400"
                    />
                  </div>
                </div>

                <div className="space-y-2">
                  <label className="text-[10px] font-black uppercase tracking-wider text-gray-400 ml-1">Email Address</label>
                  <div className="relative">
                    <Mail className="absolute left-4 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400 pointer-events-none" />
                    <Input 
                      type="email"
                      required
                      value={onboardingData.email}
                      onChange={e => setOnboardingData({...onboardingData, email: e.target.value})}
                      placeholder="e.g. name@company.com"
                      className="pl-12 h-14 rounded-2xl border-gray-100 bg-gray-50 focus:border-primary transition-all font-bold placeholder:font-medium placeholder:text-gray-400"
                    />
                  </div>
                </div>

                <div className="space-y-2">
                  <label className="text-[10px] font-black uppercase tracking-wider text-gray-400 ml-1">Secure Password</label>
                  <div className="relative">
                    <Lock className="absolute left-4 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400 pointer-events-none" />
                    <Input 
                      type="password"
                      required
                      value={onboardingData.password}
                      onChange={e => setOnboardingData({...onboardingData, password: e.target.value})}
                      placeholder="••••••••"
                      className="pl-12 h-14 rounded-2xl border-gray-100 bg-gray-50 focus:border-primary transition-all font-bold placeholder:font-medium placeholder:text-gray-400"
                    />
                  </div>
                </div>

                <Button 
                  type="submit"
                  disabled={isSigningUp}
                  className="w-full h-14 mt-4 bg-primary hover:bg-orange-600 text-white rounded-2xl font-black text-sm uppercase tracking-widest shadow-lg shadow-orange-500/20 transition-all active:scale-[0.98] disabled:opacity-50"
                >
                  {isSigningUp ? (
                    <>Creating Workspace <Loader2 className="w-5 h-5 ml-2 animate-spin" /></>
                  ) : (
                    <>Register & Build Workspace <ArrowRight className="w-4 h-4 ml-2" /></>
                  )}
                </Button>
              </form>

              <div className="pt-4 border-t border-gray-100 text-center">
                <p className="text-xs text-gray-500 font-semibold">
                  Already have a workspace?{" "}
                  <button 
                    onClick={() => {
                      setStartedSignup(false);
                      setIsAuthModalOpen(true);
                      setAuthStep('input');
                    }}
                    className="text-primary font-bold hover:underline"
                  >
                    Log in here
                  </button>
                </p>
              </div>
            </div>
          </motion.div>
        </div>
        <TermsModal isOpen={isTermsModalOpen} onClose={() => setIsTermsModalOpen(false)} />
      </div>
    );
  }

  const legacyBypassed = () => {
    const currentReachTotal = ['Instagram', 'TikTok', 'LinkedIn', 'YouTube', 'Twitter'].reduce(
      (acc, plat) => acc + getPlatformReach(onboardingData.customerKeywords, plat), 0
    );
    const rawMin = Math.round(currentReachTotal * 0.005 * (onboardingData.sellingRegion.pricing || 1500));
    const rawMax = Math.round(currentReachTotal * 0.015 * (onboardingData.sellingRegion.pricing || 1500));
    const minEstEarn = Math.min(rawMin, 8500) || 1200;
    const maxEstEarn = Math.min(rawMax, 20000) || 4500;

    return (
      <div className="min-h-screen bg-[#F9FAFB] flex flex-col items-center justify-center p-4 sm:p-6 pb-20">
        <div className="max-w-2xl w-full">
          {/* Progress Header */}
          <div className="mb-6 md:mb-10 w-full flex flex-col gap-4">
            <button 
              onClick={() => {
                setStartedSignup(false);
                setSearchParams({});
              }}
              className="self-start flex items-center gap-2 text-gray-500 hover:text-primary transition-colors font-black text-xs uppercase tracking-wider bg-white px-4 py-2.5 rounded-xl border border-gray-100 shadow-sm transition-all hover:scale-[1.02] active:scale-[0.98]"
            >
              <ArrowLeft className="w-3.5 h-3.5 text-primary" />
              Back to Discovery Hub
            </button>
            <div className="flex items-center gap-3 mt-2">
              <div className="w-10 h-10 bg-primary rounded-xl flex items-center justify-center shadow-lg shadow-orange-500/20 shrink-0">
                <Zap className="text-white w-5 h-5 fill-white" />
              </div>
              <div>
                <h1 className="text-xl md:text-2xl font-black text-[#111] tracking-tight">Customer Audit Process</h1>
                <p className="text-gray-500 font-medium text-xs">Step {auditStep + 1} of 7 • Configure your 2026 intelligence engine</p>
              </div>
            </div>
            <div className="h-2 w-full bg-gray-100 rounded-full overflow-hidden">
              <motion.div 
                initial={{ width: 0 }}
                animate={{ width: `${((auditStep) / 6) * 100}%` }}
                className="h-full bg-primary"
              />
            </div>
          </div>

          <motion.div 
            key={auditStep}
            initial={{ opacity: 0, x: 20 }}
            animate={{ opacity: 1, x: 0 }}
            className="bg-white border border-gray-100 rounded-2xl md:rounded-[2.5rem] p-5 md:p-10 shadow-2xl shadow-orange-500/5 relative overflow-hidden"
          >
            {authError && (
              <div className="mb-6 p-4 bg-red-50 border border-red-100 rounded-2xl select-text">
                <p className="text-xs text-red-600 font-bold">{authError}</p>
              </div>
            )}

            {auditError && (
              <div className="mb-6 p-4 bg-red-50 border border-red-100 rounded-2xl select-text flex items-center gap-2">
                <span className="w-2.5 h-2.5 rounded-full bg-red-500 animate-ping inline-block shrink-0" />
                <p className="text-xs text-red-600 font-bold">{auditError}</p>
              </div>
            )}

            {auditStep === 0 && (
              <div className="space-y-6">
                <div className="flex items-center gap-3 mb-4">
                  <div className="p-2 bg-orange-50 rounded-lg">
                    <User className="w-5 h-5 text-primary" />
                  </div>
                  <h3 className="text-lg font-black text-[#111]">Business Profile</h3>
                </div>
                
                <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                  <div className="space-y-2">
                    <label className="text-[10px] font-black uppercase text-gray-400 ml-1">Company Name</label>
                    <Input 
                      placeholder="Signalmerge Inc."
                      value={onboardingData.companyName}
                      onChange={e => setOnboardingData({...onboardingData, companyName: e.target.value})}
                      className="h-14 rounded-2xl border-gray-100 bg-gray-50 font-bold"
                    />
                  </div>
                  <div className="space-y-2">
                    <label className="text-[10px] font-black uppercase text-gray-400 ml-1">Location / Headquarters</label>
                    <Input 
                      placeholder="New York, NY"
                      value={onboardingData.location}
                      onChange={e => setOnboardingData({...onboardingData, location: e.target.value})}
                      className="h-14 rounded-2xl border-gray-100 bg-gray-50 font-bold"
                    />
                  </div>
                </div>

                <Button onClick={() => handleNextStep(0)} className="w-full h-14 bg-primary hover:bg-orange-600 rounded-2xl text-white font-black uppercase tracking-widest">
                  Start Audit <ArrowRight className="w-4 h-4 ml-2" />
                </Button>

                <p className="text-center text-[10px] font-bold text-gray-400">
                  <button 
                    type="button" 
                    onClick={() => setIsTermsModalOpen(true)}
                    className="hover:text-primary underline cursor-pointer focus:outline-none transition-colors"
                  >
                    Terms and Conditions Apply
                  </button>
                </p>
              </div>
            )}

            {auditStep === 1 && (
              <div className="space-y-6">
                <div className="flex items-center gap-3 mb-4">
                  <div className="p-2 bg-orange-50 rounded-lg">
                    <Globe className="w-5 h-5 text-primary" />
                  </div>
                  <h3 className="text-lg font-black text-[#111]">Social Infrastructure</h3>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                  <div className="relative">
                    <Instagram className="absolute left-4 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
                    <Input 
                      placeholder="Instagram URL"
                      className="pl-12 h-14 rounded-2xl bg-gray-50 border-gray-100"
                      value={onboardingData.socials.instagram}
                      onChange={e => setOnboardingData({...onboardingData, socials: {...onboardingData.socials, instagram: e.target.value}})}
                    />
                  </div>
                  <div className="relative">
                    <Linkedin className="absolute left-4 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
                    <Input 
                      placeholder="LinkedIn URL"
                      className="pl-12 h-14 rounded-2xl bg-gray-50 border-gray-100"
                      value={onboardingData.socials.linkedin}
                      onChange={e => setOnboardingData({...onboardingData, socials: {...onboardingData.socials, linkedin: e.target.value}})}
                    />
                  </div>
                  <div className="relative">
                    <Search className="absolute left-4 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
                    <Input 
                      placeholder="Facebook URL"
                      className="pl-12 h-14 rounded-2xl bg-gray-50 border-gray-100"
                      value={onboardingData.socials.facebook}
                      onChange={e => setOnboardingData({...onboardingData, socials: {...onboardingData.socials, facebook: e.target.value}})}
                    />
                  </div>
                  <div className="relative">
                    <Music2 className="absolute left-4 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
                    <Input 
                      placeholder="TikTok URL"
                      className="pl-12 h-14 rounded-2xl bg-gray-50 border-gray-100"
                      value={onboardingData.socials.tiktok}
                      onChange={e => setOnboardingData({...onboardingData, socials: {...onboardingData.socials, tiktok: e.target.value}})}
                    />
                  </div>
                </div>
                <div className="flex gap-4">
                  <Button variant="outline" onClick={() => handlePrevStep(0)} className="flex-1 h-14 rounded-2xl border-gray-100 font-bold uppercase text-[10px]">Back</Button>
                  <Button onClick={() => handleNextStep(1)} className="flex-[2] h-14 bg-primary hover:bg-orange-600 rounded-2xl text-white font-black uppercase tracking-widest">Next Step</Button>
                </div>
              </div>
            )}

            {auditStep === 2 && (
              <div className="space-y-6">
                <div className="flex items-center gap-3 mb-4">
                  <div className="p-2 bg-orange-50 rounded-lg">
                    <Search className="w-5 h-5 text-primary" />
                  </div>
                  <h3 className="text-lg font-black text-[#111]">Customer Profiling</h3>
                </div>
                
                <div className="space-y-2">
                  <label className="text-[10px] font-black uppercase text-gray-400 ml-1">Unique Selling Point (USP)</label>
                  <Input 
                    placeholder="We provide the fastest AI customer discovery in 2026..."
                    className="h-14 rounded-2xl bg-gray-50 border-gray-100"
                    value={onboardingData.usp}
                    onChange={e => setOnboardingData({...onboardingData, usp: e.target.value})}
                  />
                </div>

                <div className="space-y-3">
                  <label className="text-[10px] font-black uppercase text-gray-400 ml-1">5 Phrases describing your target</label>
                  {onboardingData.customerPhrases.map((phrase, i) => (
                    <Input 
                      key={i}
                      placeholder={`Phrase ${i+1}: "looking for...."`}
                      className="h-12 rounded-xl bg-gray-50 border-gray-100 italic font-bold"
                      value={phrase}
                      onChange={e => {
                        const newPhrases = [...onboardingData.customerPhrases];
                        newPhrases[i] = e.target.value;
                        setOnboardingData({...onboardingData, customerPhrases: newPhrases});
                      }}
                    />
                  ))}
                </div>

                <div className="flex gap-4 pt-4">
                  <Button variant="outline" onClick={() => handlePrevStep(1)} className="flex-1 h-14 rounded-2xl border-gray-100 font-bold uppercase text-[10px]">Back</Button>
                  <Button onClick={() => handleNextStep(2)} className="flex-[2] h-14 bg-primary hover:bg-orange-600 rounded-2xl text-white font-black uppercase tracking-widest">Next Step</Button>
                </div>
              </div>
            )}

            {auditStep === 3 && (
              <div className="space-y-6">
                <div className="flex items-center gap-3 mb-4">
                  <div className="p-2 bg-orange-50 rounded-lg">
                    <X className="w-5 h-5 text-primary rotate-45" />
                  </div>
                  <h3 className="text-lg font-black text-[#111]">Keywords, Pricing & Revenue Reach</h3>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                  <div className="space-y-3">
                    <label className="text-[10px] font-black uppercase text-gray-400 ml-1">5 Core Keywords</label>
                    <div className="grid grid-cols-1 gap-2">
                      {onboardingData.customerKeywords.map((kw, i) => (
                        <Input 
                          key={i}
                          placeholder={`Search Keyword ${i+1}`}
                          className="h-11 rounded-xl bg-gray-50 border-gray-100 font-bold"
                          value={kw}
                          onChange={e => {
                            const newKeywords = [...onboardingData.customerKeywords];
                            newKeywords[i] = e.target.value;
                            setOnboardingData({...onboardingData, customerKeywords: newKeywords});
                          }}
                        />
                      ))}
                    </div>
                  </div>

                  <div className="space-y-4">
                    <div className="space-y-2">
                      <label className="text-[10px] font-black uppercase text-gray-400 ml-1">Offer Pricing ($ USD per Client)</label>
                      <div className="relative">
                        <span className="absolute left-4 top-1/2 -translate-y-1/2 font-black text-gray-400 text-sm">$</span>
                        <Input 
                          type="number"
                          placeholder="1500"
                          className="pl-8 h-14 rounded-2xl bg-gray-50 border-gray-100 font-bold text-primary text-lg"
                          value={onboardingData.sellingRegion.pricing || ""}
                          onChange={e => setOnboardingData({
                            ...onboardingData,
                            sellingRegion: {
                              ...onboardingData.sellingRegion,
                              pricing: Number(e.target.value) || 0
                            }
                          })}
                        />
                      </div>
                      <span className="text-[10px] font-semibold text-gray-400 block ml-1 leading-relaxed">
                        Specify how much you charge to approximate potential earnings.
                      </span>
                    </div>

                    <div className="p-5 bg-gray-50 border border-gray-100 rounded-3xl space-y-4">
                      <span className="text-[9px] font-black uppercase tracking-wider text-gray-400 block">Estimated Social Search Reach</span>
                      
                      <div className="space-y-2.5">
                        {[
                          { name: "Instagram", icon: Instagram, color: "text-[#E4405F]" },
                          { name: "TikTok", icon: Music2, color: "text-[#111]" },
                          { name: "LinkedIn", icon: Linkedin, color: "text-[#0A66C2]" },
                          { name: "YouTube", icon: Youtube, color: "text-[#FF0000]" },
                          { name: "Twitter", icon: Twitter, color: "text-[#1DA1F2]" }
                        ].map(plat => {
                          const reach = getPlatformReach(onboardingData.customerKeywords, plat.name);
                          const IconComp = plat.icon;
                          return (
                            <div key={plat.name} className="flex items-center justify-between">
                              <div className="flex items-center gap-2">
                                <IconComp className={`w-3.5 h-3.5 ${plat.color}`} />
                                <span className="text-xs font-bold text-gray-600">{plat.name}</span>
                              </div>
                              <span className="text-xs font-black text-[#111]">{reach.toLocaleString()} searchers</span>
                            </div>
                          );
                        })}
                      </div>

                      <div className="border-t border-gray-200/50 pt-3">
                        <span className="text-[9px] font-black uppercase text-gray-400 block mb-1">Projected Earnings (1%-3% CR)</span>
                        <span className="text-sm font-black text-primary block">
                          ${minEstEarn.toLocaleString()} - ${maxEstEarn.toLocaleString()} <span className="text-[10px] font-medium text-gray-500">USD / mo</span>
                        </span>
                      </div>
                    </div>
                  </div>
                </div>

                <div className="flex gap-4 pt-4">
                  <Button variant="outline" onClick={() => handlePrevStep(2)} className="flex-1 h-14 rounded-2xl border-gray-100 font-bold uppercase text-[10px]">Back</Button>
                  <Button onClick={() => handleNextStep(3)} className="flex-[2] h-14 bg-primary hover:bg-orange-600 rounded-2xl text-white font-black uppercase tracking-widest">Next Step</Button>
                </div>
              </div>
            )}

            {auditStep === 4 && (
              <div className="space-y-6">
                <div className="flex items-center gap-3 mb-4">
                  <div className="p-2 bg-orange-50 rounded-lg">
                    <X className="w-5 h-5 text-primary rotate-45" />
                  </div>
                  <h3 className="text-lg font-black text-[#111]">Core System Integrations</h3>
                </div>

                <p className="text-xs font-medium text-gray-500 leading-relaxed mb-4">
                  Select the customer lifecycle platforms and SaaS systems you want to automatically integrate with the Signalmerge workflow nodes:
                </p>

                <div className="grid grid-cols-2 md:grid-cols-3 gap-3">
                  {['Calendly', 'Google Calendar', 'Zapier', 'n8n', 'Make', 'Jotform', 'Other'].map(tool => {
                    const isSelected = onboardingData.sellingRegion.integrations?.includes(tool);
                    return (
                      <button
                        key={tool}
                        type="button"
                        onClick={() => toggleIntegration(tool)}
                        className={`p-4 h-16 rounded-2xl border text-xs font-black transition-all flex items-center justify-between text-left ${
                          isSelected
                            ? 'bg-orange-50/50 border-primary text-primary shadow-sm'
                            : 'bg-gray-50/50 border-gray-100 text-gray-700 hover:bg-gray-50'
                        }`}
                      >
                        <span>{tool}</span>
                        {isSelected ? (
                          <div className="w-4 h-4 bg-primary rounded-full flex items-center justify-center p-0.5">
                            <Check className="w-3 h-3 text-white" />
                          </div>
                        ) : (
                          <div className="w-4 h-4 border border-gray-200 rounded-full" />
                        )}
                      </button>
                    );
                  })}
                </div>

                <div className="flex gap-4 pt-6">
                  <Button variant="outline" onClick={() => handlePrevStep(3)} className="flex-1 h-14 rounded-2xl border-gray-100 font-bold uppercase text-[10px]">Back</Button>
                  <Button onClick={() => handleNextStep(4)} className="flex-[2] h-14 bg-primary hover:bg-orange-600 rounded-2xl text-white font-black uppercase tracking-widest">Next Step</Button>
                </div>
              </div>
            )}

            {auditStep === 5 && (
              <div className="space-y-6">
                <div className="flex items-center gap-3 mb-4">
                  <div className="p-2 bg-orange-50 rounded-lg">
                    <Mail className="w-5 h-5 text-primary" />
                  </div>
                  <h3 className="text-lg font-black text-[#111]">Finalize Intelligence Record</h3>
                </div>

                <div className="grid grid-cols-2 gap-4">
                  <div className="space-y-2">
                    <label className="text-[10px] font-black uppercase text-gray-400 ml-1">Email Address</label>
                    <Input 
                      type="email"
                      placeholder=""
                      className="h-14 rounded-2xl bg-gray-50 border-gray-100 font-bold"
                      value={onboardingData.email}
                      onChange={e => setOnboardingData({...onboardingData, email: e.target.value})}
                    />
                  </div>
                  <div className="space-y-2">
                    <label className="text-[10px] font-black uppercase text-gray-400 ml-1">Secure Password</label>
                    <Input 
                      type="password"
                      placeholder="••••••••"
                      className="h-14 rounded-2xl bg-gray-50 border-gray-100 font-bold"
                      value={onboardingData.password}
                      onChange={e => setOnboardingData({...onboardingData, password: e.target.value})}
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-4">
                  <div className="space-y-2">
                    <label className="text-[10px] font-black uppercase text-gray-400 ml-1">Sales State</label>
                    <Input 
                      placeholder="California"
                      className="h-14 rounded-2xl bg-gray-50 border-gray-100 font-bold"
                      value={onboardingData.sellingRegion.state}
                      onChange={e => setOnboardingData({...onboardingData, sellingRegion: {...onboardingData.sellingRegion, state: e.target.value}})}
                    />
                  </div>
                  <div className="space-y-2">
                    <label className="text-[10px] font-black uppercase text-gray-400 ml-1">Sales County / Area</label>
                    <Input 
                      placeholder="Los Angeles"
                      className="h-14 rounded-2xl bg-gray-50 border-gray-100 font-bold"
                      value={onboardingData.sellingRegion.county}
                      onChange={e => setOnboardingData({...onboardingData, sellingRegion: {...onboardingData.sellingRegion, county: e.target.value}})}
                    />
                  </div>
                </div>

                <div className="flex gap-4 pt-4">
                  <Button variant="outline" onClick={() => handlePrevStep(4)} className="flex-1 h-14 rounded-2xl border-gray-100 font-bold uppercase text-[10px]">Back</Button>
                  <Button 
                    onClick={() => {}} 
                    disabled={isSigningUp}
                    className="flex-[2] h-14 bg-[#111] hover:bg-black rounded-2xl text-white font-black uppercase tracking-widest shadow-xl disabled:opacity-50"
                  >
                    {isSigningUp ? (
                      <>Creating Account <Loader2 className="w-4 h-4 ml-2 animate-spin" /></>
                    ) : (
                      "Register & Proceed to Payment"
                    )}
                  </Button>
                </div>
              </div>
            )}

            {auditStep === 6 && (
              <div className="space-y-6">
                <div className="flex items-center gap-3 mb-4">
                  <div className="p-2 bg-orange-50 rounded-lg">
                    <Lock className="w-5 h-5 text-primary" />
                  </div>
                  <h3 className="text-lg font-black text-[#111]">Verify Subscription Payment</h3>
                </div>

                <div className="bg-orange-50/30 border border-orange-100 rounded-2xl p-6 text-left space-y-3 animate-in fade-in duration-300">
                  <div className="flex items-center gap-2">
                    <Zap className="w-4 h-4 text-primary fill-orange-500/20" />
                    <span className="text-xs font-black text-primary uppercase tracking-wider">Signals Locked & Reserved</span>
                  </div>
                  <p className="text-xs text-gray-705 leading-relaxed font-semibold">
                    Your custom intelligence workspace is fully configured for <strong>{onboardingData.companyName}</strong> using <strong>{onboardingData.customerKeywords.slice(0, 3).filter(k => k).join(', ') || 'AI'}</strong> tracking nodes.
                  </p>
                  <p className="text-xs text-gray-500 leading-relaxed font-semibold">
                    To activate your 2026 Crawford crawling servers and connect full platform feeds without limitation, please authorize your recurring monthly subscription fee of <strong>$99 USD</strong> (which unlocks 100 lists of potential clients) using our secure payment gateway.
                  </p>
                </div>

                <div className="space-y-4 pt-2">
                  <Button 
                    onClick={() => {
                      setHasClickedYoco(true);
                      handleYocoCheckout();
                    }}
                    className="w-full h-14 bg-primary hover:bg-orange-650 rounded-2xl text-white font-black uppercase tracking-widest shadow-xl flex items-center justify-center gap-2 text-xs transition-colors"
                  >
                    Pay Setup Fee ($99 USD) with Yoco <ExternalLink className="w-4 h-4" />
                  </Button>

                  {isVerifyingPayment ? (
                    <div className="w-full p-5 border border-orange-200 bg-orange-50/20 rounded-2xl text-center space-y-3 animate-pulse">
                      <Loader2 className="w-6 h-6 text-primary animate-spin mx-auto" />
                      <p className="text-xs font-bold text-[#111]">{verificationStatus}</p>
                      <p className="text-[10px] text-gray-400 font-bold uppercase tracking-wider leading-relaxed">
                        Establishing handshake with Yoco direct portal ledgers...
                      </p>
                    </div>
                  ) : (
                    <Button
                      onClick={handleActivateWorkspace}
                      className="w-full h-14 bg-black hover:bg-zinc-900 text-white rounded-2xl font-black uppercase tracking-widest text-xs"
                    >
                      Confirm Payment & Unlock Workspace
                    </Button>
                  )}
                </div>

                <p className="text-center text-[10px] font-bold text-gray-400">
                  🇿🇦 Secured South African Yoco payment gateway • Instant deployment
                </p>
              </div>
            )}
          </motion.div>
        </div>
        <TermsModal isOpen={isTermsModalOpen} onClose={() => setIsTermsModalOpen(false)} />
      </div>
    );
  };

  if (isAuthLoading || isProfileLoading) {
    return (
      <div className="min-h-screen bg-[#FDFDFD] flex flex-col items-center justify-center p-6 text-center">
        <motion.div 
          initial={{ opacity: 0, scale: 0.9 }}
          animate={{ opacity: 1, scale: 1 }}
          className="flex flex-col items-center"
        >
          <div className="w-16 h-16 bg-orange-50 rounded-2xl flex items-center justify-center mb-6 relative">
            <div className="absolute inset-x-0 bottom-0 h-1 bg-primary rounded-full animate-pulse" />
            <Zap className="w-8 h-8 text-primary fill-primary animate-pulse" />
          </div>
          <h2 className="text-xl font-black text-[#111] mb-2">Syncing Intelligence...</h2>
          <p className="text-gray-400 text-xs font-bold uppercase tracking-widest">Re-establishing 2026 Core Connection</p>
        </motion.div>
      </div>
    );
  }

  if (signupSuccess && !session) {
    return (
      <div className="min-h-screen bg-[#F9FAFB] flex flex-col items-center justify-center p-6 text-center">
        <div className="max-w-md w-full bg-white p-12 rounded-[3rem] shadow-2xl">
          <div className="w-20 h-20 bg-orange-50 rounded-full flex items-center justify-center mx-auto mb-8">
            <Mail className="w-10 h-10 text-primary" />
          </div>
          <h2 className="text-3xl font-black text-[#111] mb-4">Audit Record Locked.</h2>
          <p className="text-gray-500 font-medium mb-8">
            We've sent a verification link to <span className="text-[#111] font-bold">{onboardingData.email}</span>. Please confirm your email to access your Business Intelligence Dashboard.
          </p>
          <Button onClick={() => window.location.reload()} className="w-full h-14 bg-[#111] rounded-2xl text-white font-black uppercase">
            I've Confirmed my Email
          </Button>
        </div>
      </div>
    );
  }

  if (session && mergedProfile) {
    // Admins keep the full intelligence hub; everyone else lands on the opportunities list
    if (mergedProfile.role !== 'admin') return <OpportunitiesHub handleLogout={handleLogout} />;
    return <BIDashboard profile={mergedProfile} handleLogout={handleLogout} />;
  }

  return (
    <div className="min-h-screen bg-[#FDFDFD] text-[#1A1A1A] font-sans">
      {/* Header */}
      <header className="sticky top-0 z-50 bg-white/80 backdrop-blur-md border-b border-orange-100 px-4 sm:px-8 py-3 sm:py-4 shadow-sm">
        <div className="max-w-7xl mx-auto flex flex-col sm:flex-row items-center justify-between gap-4 sm:gap-8">
          <div className="flex flex-col sm:flex-row items-center gap-4 w-full sm:w-auto">
            <div className="flex items-center justify-between w-full sm:w-auto">
              <Link to="/" className="flex items-center gap-2 group">
                <div className="w-8 h-8 bg-primary rounded-lg flex items-center justify-center shadow-sm group-hover:bg-orange-600 transition-colors">
                  <Zap className="text-white w-5 h-5 fill-white" />
                </div>
                <span className="text-lg font-bold tracking-tight text-[#111]">Signalmerge</span>
              </Link>
              <div className="sm:hidden flex items-center gap-2">
                {!session && (
                  <Button 
                    onClick={() => setIsAuthModalOpen(true)}
                    variant="outline"
                    className="rounded-xl border-gray-200 text-gray-600 font-bold px-3 py-1 text-xs uppercase"
                  >
                    Login
                  </Button>
                )}
              </div>
            </div>
            
            <div className="h-4 w-px bg-orange-100 hidden sm:block" />
            
            <form onSubmit={handleSearch} className="relative w-full max-w-[280px] sm:max-w-none sm:w-80 mx-auto sm:mx-0">
              <div className="relative flex items-end bg-orange-50/30 border border-orange-100 rounded-2xl px-3 py-1 sm:px-4 sm:py-1.5 focus-within:border-primary transition-all shadow-sm shadow-orange-500/5">
                <textarea
                   ref={headerSearchTextareaRef}
                   value={searchValue}
                   onChange={(e) => {
                     setSearchValue(e.target.value);
                     autoResizeHeaderTextarea(e.target);
                   }}
                   onKeyDown={(e) => {
                     if (e.key === "Enter" && !e.shiftKey) {
                       e.preventDefault();
                       handleSearch(e as unknown as React.FormEvent);
                     }
                   }}
                    placeholder="e.g. 'AI automation services' — just the client type, not your whole business"
                   rows={1}
                   style={{ height: "auto", minHeight: "1.5em", overflowY: "auto", maxHeight: "160px" }}
                   className="border-none shadow-none focus-visible:ring-0 focus:outline-none resize-none text-xs bg-transparent p-0 placeholder:text-gray-400 font-bold w-full leading-snug"
                />
                <Button type="submit" disabled={isLoading} className="ml-2 h-6 sm:h-7 px-2.5 sm:px-3 rounded-xl bg-orange-100 hover:bg-orange-200 text-orange-700 text-[9px] sm:text-[10px] font-black uppercase gap-1 shrink-0 mb-0.5">
                  {isLoading ? (
                    <Loader2 className="w-2.5 h-2.5 animate-spin" />
                  ) : (
                    <>Agents <Zap className="w-2 h-2 sm:w-2.5 sm:h-2.5 fill-orange-700" /></>
                  )}
                </Button>
              </div>
            </form>
          </div>

          <div className="flex flex-wrap items-center justify-center gap-3 w-full sm:w-auto">
            <Link to="/connect-claude" className="w-full sm:w-auto">
              <Button 
                variant="outline"
                className="w-full sm:w-auto rounded-xl border-orange-200 text-primary hover:bg-orange-50 font-bold px-4 h-9 text-[11px] sm:text-xs uppercase"
              >
                Connect with Claude
              </Button>
            </Link>

            {!session && (
              <Button 
                onClick={() => setIsAuthModalOpen(true)}
                variant="outline"
                className="rounded-xl border-gray-200 text-gray-600 font-bold px-4 h-9 text-xs uppercase hover:bg-gray-50 hidden sm:inline-flex"
              >
                Login into Workspace
              </Button>
            )}
            {session && (
              <div className="flex items-center gap-3">
                <div className="hidden md:flex flex-col items-end">
                  <span className="text-[10px] font-black text-[#111] leading-none uppercase">Logged In</span>
                  <span className="text-[9px] font-bold text-gray-400 truncate max-w-[120px]">{session.user.email}</span>
                </div>
                <Button 
                  onClick={handleLogout}
                  variant="outline" 
                  className="rounded-xl border-gray-200 text-gray-600 font-bold px-4 hover:bg-red-50 hover:text-red-600 hover:border-red-100 transition-all"
                >
                  <LogOut className="w-4 h-4" />
                </Button>
              </div>
            )}
          </div>
        </div>
      </header>

      <main className="max-w-7xl mx-auto px-8 py-12">
        <div className="flex flex-col lg:flex-row gap-8">
          <div className="flex-1">
            {/* Dashboard Title */}
            <div className="mb-12">
              <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                <div>
                  <div className="flex items-center gap-3 mb-2">
                    <h1 className="text-3xl font-black text-[#111] tracking-tighter">Demand Results</h1>
                    {!session ? (
                      <div className="bg-[#111] text-white font-black px-4 py-1.5 rounded-xl text-[10px] uppercase tracking-wider flex items-center gap-2 shadow-lg">
                        <div className="w-2 h-2 bg-red-500 rounded-full animate-pulse" />
                        Preview Mode
                      </div>
                    ) : (
                      query && (
                        <div className="bg-orange-100 text-primary font-bold px-3 py-1 rounded-full text-[10px] uppercase tracking-wider animate-in fade-in zoom-in">
                          {query}
                        </div>
                      )
                    )}
                  </div>
                  <p className="text-gray-500 font-medium text-sm">
                    {session ? "Comprehensive results for your audited keywords." : ""}
                  </p>
                </div>
                <div className="flex gap-3">
                  {isLoading && (
                    <div className="flex items-center gap-2 text-[10px] font-black uppercase tracking-widest text-primary animate-pulse bg-orange-50 px-4 py-2 rounded-xl border border-orange-100">
                      <Loader2 className="w-3 h-3 animate-spin" />
                      Scanning 2026 Database...
                    </div>
                  )}
                  <Button 
                    onClick={handleDownloadResults}
                    disabled={filteredResults.length === 0 || isScanning}
                    variant="outline" 
                    className="rounded-xl border-orange-200 text-primary hover:bg-orange-50 gap-2 text-xs font-bold px-4 hover:border-primary transition-all shadow-sm"
                  >
                    <Download className="w-3.5 h-3.5 text-primary" /> Download Results
                  </Button>
                  <Button variant="outline" className="rounded-xl border-gray-200 text-gray-600 gap-2 text-xs font-bold px-4">
                    <Globe className="w-3 h-3" /> 2026 Global Scope
                  </Button>
                </div>
              </div>
            </div>

            {correctedQuery && (
              <div className="mb-6 bg-orange-50/50 border border-orange-100 rounded-3xl p-5 text-xs font-bold text-orange-750 max-w-4xl mx-auto text-center flex flex-col sm:flex-row items-center justify-center gap-3 shadow-md shadow-orange-500/5">
                <div className="flex items-center gap-1.5 shrink-0">
                  <span className="w-2 h-2 rounded-full bg-orange-500 animate-pulse" />
                  <span className="uppercase text-[9px] tracking-widest text-orange-850 font-black">Search Correction</span>
                </div>
                <span>
                  Showing demand signals for <span className="underline decoration-2 underline-offset-2 text-primary font-black uppercase tracking-wider text-sm">"{correctedQuery}"</span> instead of <code className="bg-orange-100/50 px-2 py-0.5 rounded font-mono">"{query}"</code>.
                </span>
              </div>
            )}

            {!session && (
              <div className="mb-6 bg-orange-50/60 border border-orange-100 rounded-3xl px-6 py-4 flex flex-col sm:flex-row items-center gap-2 sm:gap-3 max-w-4xl mx-auto text-center justify-center">
                <Zap className="w-4 h-4 text-primary shrink-0" />
                <p className="text-xs font-bold text-orange-900">
                  Free preview: <strong>{Math.max(0, GUEST_SEARCH_LIMIT - guestSearchesUsed)} of {GUEST_SEARCH_LIMIT} searches left</strong> (up to 5 leads each), no signup required. Sign up anytime to keep exploring — no payment until you choose to buy a 150-lead pack for $99.
                </p>
              </div>
            )}

            {/* Results Table */}
            <div className="bg-white border border-gray-100 rounded-[2rem] shadow-xl shadow-orange-500/5 overflow-hidden relative">
              {/* Preview Mode Badge + Download */}
              <div className="absolute top-6 right-8 z-10 flex items-center gap-2">
                {filteredResults.length > 0 && (
                  <button
                    onClick={() => downloadResultsAsCSV(filteredResults)}
                    className="flex items-center gap-1.5 bg-white text-gray-600 hover:text-primary hover:border-primary font-black px-3 py-1 rounded-full text-[9px] uppercase tracking-widest border border-gray-200 shadow-sm transition-colors"
                    title="Download these results as a CSV — source links are not included in unpaid downloads"
                  >
                    <Download className="w-3 h-3" /> Download
                  </button>
                )}
                <div className="bg-gray-100 text-gray-500 font-black px-3 py-1 rounded-full text-[9px] uppercase tracking-widest border border-gray-200 shadow-sm">
                  Preview mode
                </div>
              </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse min-w-[1000px]">
              <thead>
                <tr className="border-b border-gray-50 bg-gray-50/30 text-[11px] font-black text-gray-400 uppercase tracking-wider">
                  <th className="px-8 py-5">Platform</th>
                  <th className="px-8 py-5">Demand Content & Intent</th>
                  <th className="px-8 py-5">Location</th>
                  <th className="px-8 py-5">Time</th>
                  <th className="px-8 py-5 text-right whitespace-nowrap">Source</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-50">
                {/* Guest preview: capped to 5 leads for consistency with the logged-in free-search limit. */}
                {filteredResults.length > 0 && !isScanning ? (
                  filteredResults.slice(0, 3).map((result, idx) => {
                    const isActuallyBlurred = false;
                    return (
                      <motion.tr 
                        key={result.id} 
                        initial={{ opacity: 0, y: 10 }}
                        animate={{ opacity: 1, y: 0 }}
                        transition={{ delay: idx * 0.03 }}
                        className={`hover:bg-orange-50/10 transition-colors group ${isActuallyBlurred ? "filter blur-[4px] select-none pointer-events-none opacity-40 animate-pulse" : ""}`}
                      >
                      <td className="px-8 py-6">
                        <div className="flex items-center gap-2">
                          <PlatformIcon platform={result.platform} />
                          <div className="bg-gray-50 border border-gray-100 text-[9px] font-black uppercase tracking-wider px-2 py-0.5 rounded-lg text-gray-500">
                            {result.platform}
                          </div>
                        </div>
                      </td>
                      <td 
                                onClick={() => setSelectedIntent(result)}
                                className="px-8 py-6 max-w-md cursor-pointer group/intent hover:bg-orange-50/30 transition-all duration-200"
                                title="Click to view full details"
                              >
                                <p className="text-sm font-bold text-[#111] mb-2 line-clamp-2 leading-relaxed group-hover/intent:text-primary transition-colors">
                                  {scrubLocationFromContent(result.content, result.location)}
                                </p>
                        <div className="flex items-center gap-4 text-[10px] font-bold text-gray-400">
                          <div className="flex gap-1">
                            {result.hashtags && result.hashtags.filter(tag => !isLocationHashtag(tag, result.location)).map(tag => (
                              <span key={tag} className="text-primary">{tag}</span>
                            ))}
                          </div>
                        </div>
                      </td>
                      <td className="px-8 py-6">
                        <div className="flex items-center gap-2 text-xs font-bold text-gray-500">
                          <Globe className="w-3 h-3 text-gray-400" />
                          {result.location}
                        </div>
                      </td>
                      <td className="px-8 py-6">
                        <span className="text-xs font-bold text-gray-400">
                          {result.time}
                        </span>
                      </td>
                      <td className="px-8 py-6 text-right">
                        {result.locked || !result.sourceUrl ? (
                          <button
                            disabled
                            className="inline-flex items-center rounded-xl border border-gray-200 bg-gray-50 text-gray-400 gap-2 text-[10px] font-black uppercase px-4 py-2 cursor-not-allowed select-none"
                            title="Buy a $99 pack to unlock source links"
                          >
                            🔒 Locked
                          </button>
                        ) : (
                          <a
                            href={result.sourceUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center rounded-xl border gap-2 text-[10px] font-black uppercase px-4 py-2 transition-all transform hover:scale-105 active:scale-95 bg-[#111] text-white border-[#111] hover:bg-primary hover:border-primary"
                          >
                            Open Source <ExternalLink className="w-3 h-3" />
                          </a>
                        )}
                      </td>
                    </motion.tr>
                  ); })
                ) : (
                  <tr>
                    <td colSpan={6} className="px-8 py-32 text-center">
                       <motion.div 
                        initial={{ opacity: 0, y: 10 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0, y: -10 }}
                        className="flex flex-col items-center gap-6 justify-center"
                       >
                         {/* High-fidelity orange line loader */}
                         <div className="w-64 h-1.5 bg-orange-50 border border-orange-100/30 rounded-full overflow-hidden relative mx-auto">
                           <motion.div 
                             className="absolute top-0 bottom-0 bg-primary rounded-full animate-progress"
                             initial={{ left: "-45%", width: "45%" }}
                             animate={{ left: "100%", width: ["45%", "35%", "45%"] }}
                             transition={{ 
                               duration: 1.6, 
                               repeat: Infinity, 
                               ease: "easeInOut" 
                             }}
                           />
                         </div>
                         <p className="text-gray-400 text-xs font-black max-w-md mx-auto leading-relaxed uppercase tracking-[0.1em] text-center">
                           Begin audit process to get your own customer search engine built for better results.
                         </p>
                       </motion.div>
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>

          {filteredResults.length > 0 && (session || guestSearchesUsed >= GUEST_SEARCH_LIMIT) && (
            <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-white via-white/95 to-transparent pt-32 pb-12 flex flex-col items-center justify-center text-center p-8 z-20 pointer-events-auto">
              <div className="bg-white border border-orange-100 rounded-[2rem] p-8 max-w-lg shadow-2xl relative">
                <div className="absolute -top-4 left-1/2 -translate-x-1/2 bg-primary text-white font-black px-5 py-2 rounded-full text-[9px] uppercase tracking-widest flex items-center gap-1 shadow-md">
                  <Zap className="w-3 animate-pulse" /> Free Preview Used
                </div>
                {!session ? (
                  <>
                    <h3 className="text-base font-black text-gray-950 mb-3 mt-2 leading-snug uppercase tracking-tight">
                      You've used both free searches
                    </h3>
                    <p className="text-gray-650 text-xs font-bold leading-relaxed mb-6">
                      Please <strong>sign up</strong> or <strong>log in</strong> now to unlock more live customer leads and access their identity paths!
                    </p>
                    <div className="flex flex-col sm:flex-row gap-3 justify-center items-center">
                      <button 
                        onClick={() => setStartedSignup(true)}
                        className="w-full sm:w-auto text-center rounded-xl bg-primary hover:bg-orange-650 text-white px-6 py-3.5 text-xs font-black uppercase tracking-wider transition-all shadow-lg shadow-orange-500/10 flex items-center justify-center gap-1"
                      >
                        Sign Up Now <Zap className="w-4 h-4 fill-white" />
                      </button>
                      <button 
                        onClick={handleLogin}
                        className="w-full sm:w-auto text-center rounded-xl bg-gray-50 hover:bg-gray-100 text-gray-700 px-6 py-3.5 text-xs font-bold uppercase tracking-wider transition-all border border-gray-200"
                      >
                        Log In
                      </button>
                    </div>
                  </>
                ) : (
                  <>
                    <h3 className="text-base font-black text-gray-950 mb-3 mt-2 leading-snug uppercase tracking-tight">
                      Unlock 100 Lists of Potential Clients
                    </h3>
                    <p className="text-gray-650 text-xs font-bold leading-relaxed mb-6">
                 Pay <strong className="text-primary font-black text-orange-600">R1,600</strong> to unlock 100 lists of premium potential clients. </p>
                    <div className="flex flex-col sm:flex-row gap-3 justify-center items-center">
                      <Link
                        to="/pricing"
                        className="w-full sm:w-auto text-center rounded-xl bg-primary hover:bg-orange-650 text-white px-6 py-3.5 text-xs font-black uppercase tracking-wider transition-all shadow-lg shadow-orange-500/10 flex items-center justify-center gap-2"
                      >
                        View Plans <Zap className="w-3.5 h-3.5 fill-white" />
                      </Link>
                      <Link 
                        to="/digital-consulting-pros#payment-section"
                        className="w-full sm:w-auto text-center rounded-xl bg-gray-50 hover:bg-gray-150 text-gray-550 px-6 py-3.5 text-xs font-bold uppercase tracking-wider transition-all border border-gray-200"
                      >
                        See Pricing Setup
                      </Link>
                    </div>
                  </>
                )}
              </div>
            </div>
          )}
          </div>
        </div>

        {/* Right Sidebar: Quick Signals & Trending */}
        <aside className="w-full lg:w-80 flex flex-col gap-8">
          <div className="bg-white border border-gray-100 rounded-[2rem] p-8 shadow-xl shadow-orange-500/5">
            <h3 className="text-xs font-black uppercase tracking-[0.2em] text-gray-400 mb-6">Trending Signals</h3>
            <div className="flex flex-wrap gap-2">
              {['#saas', '#marketing', '#ai', '#realestate', '#fitness', '#crypto', '#webdesign', '#sales'].map(tag => (
                <button 
                  key={tag}
                  onClick={() => {
                    setSearchValue(tag);
                    setSearchParams({ q: tag });
                  }}
                  className="px-4 py-2 bg-orange-50/50 hover:bg-orange-100 border border-orange-100 rounded-xl text-xs font-bold text-orange-700 transition-all"
                >
                  {tag}
                </button>
              ))}
            </div>
          </div>


        </aside>
      </div>
    </main>

      {/* Footer */}
      <footer className="max-w-7xl mx-auto px-8 py-12 border-t border-orange-100 flex flex-col md:flex-row justify-between items-center gap-8 text-[10px] font-black text-gray-400 uppercase tracking-[0.2em]">
        <div className="flex items-center gap-2">
          <Zap className="w-4 h-4 text-primary fill-primary" />
          <span>Signalmerge Intelligence Engine v4.0</span>
        </div>
        <div className="flex gap-8 items-center">
          <Link to="/about" className="hover:text-primary cursor-pointer transition-colors font-bold text-[10px] uppercase tracking-[0.2em]">
            About
          </Link>
          <Link to="/consulting" className="hover:text-primary cursor-pointer transition-colors font-bold text-[10px] uppercase tracking-[0.2em] text-primary">
            Consulting
          </Link>
          <span className="text-primary flex items-center gap-1">
            <CheckCircle2 className="w-3 h-3" /> System Online
          </span>
          <button 
            type="button"
            onClick={() => setIsTermsModalOpen(true)}
            className="hover:text-primary cursor-pointer transition-colors focus:outline-none font-bold text-[10px] uppercase tracking-[0.2em]"
          >
            Terms
          </button>
        </div>
      </footer>

      {/* Unlock Choice Modal (Login or Sign up) */}
      <AnimatePresence>
        {isUnlockChoiceModalOpen && (
          <div className="fixed inset-0 z-[105] flex items-center justify-center p-4">
            <motion.div 
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setIsUnlockChoiceModalOpen(false)}
              className="absolute inset-0 bg-black/60 backdrop-blur-sm"
            />
            <motion.div 
              initial={{ opacity: 0, scale: 0.95, y: 20 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 20 }}
              className="relative w-full max-w-md bg-white rounded-[2.5rem] shadow-2xl overflow-hidden border border-orange-200 shadow-[0_0_24px_rgba(249,115,36,0.15)]"
            >
              <div className="p-10 text-center">
                <div className="flex justify-between items-center mb-6">
                  <div className="w-10 h-10 bg-orange-50 rounded-xl flex items-center justify-center shadow-md border border-orange-100">
                    <Lock className="text-primary w-5 h-5" />
                  </div>
                  <button 
                    onClick={() => setIsUnlockChoiceModalOpen(false)}
                    className="w-8 h-8 flex items-center justify-center rounded-full hover:bg-gray-100 text-gray-400 transition-colors"
                  >
                    <X className="w-5 h-5" />
                  </button>
                </div>

                <h3 className="text-xl font-black text-[#111] tracking-tight mb-3">
                  Unlock Source Information
                </h3>
                <p className="text-gray-500 font-medium text-sm mb-8 leading-relaxed">
                  To view active source handles, direct URLs, and regional campaign channels, please sign in or start your customized workspace audit.
                </p>

                <div className="space-y-3.5">
                  <button
                    onClick={() => {
                      setIsUnlockChoiceModalOpen(false);
                      setIsAuthModalOpen(true);
                    }}
                    className="w-full h-14 bg-white border border-gray-200 hover:border-primary text-gray-800 hover:text-primary rounded-2xl font-black uppercase tracking-wider text-xs transition-all duration-200 hover:bg-orange-50/20 shadow-sm flex items-center justify-center gap-2"
                  >
                    <User className="w-4 h-4 text-primary" />
                    Login to existing workspace
                  </button>

                  <button
                    onClick={() => {
                      setIsUnlockChoiceModalOpen(false);
                      setStartedSignup(true);
                    }}
                    className="w-full h-14 bg-primary hover:bg-orange-600 text-white rounded-2xl font-black uppercase tracking-widest text-xs transition-all duration-200 shadow-lg shadow-orange-500/10 hover:shadow-orange-500/20 flex items-center justify-center gap-2"
                  >
                    <Zap className="w-4 h-4 fill-white text-white" />
                    Sign up & Build Workspace
                  </button>
                </div>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* $299 Social Audience post-purchase confirmation — sets the 1-3 business day expectation */}
      <AnimatePresence>
        {socialPlanJustPurchased && (
          <div className="fixed inset-0 z-[110] flex items-center justify-center p-4">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="absolute inset-0 bg-black/60 backdrop-blur-sm"
            />
            <motion.div
              initial={{ opacity: 0, scale: 0.95, y: 20 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 20 }}
              className="relative w-full max-w-md bg-white rounded-[2.5rem] shadow-2xl overflow-hidden border border-orange-200"
            >
              <div className="p-10 text-center">
                <div className="w-12 h-12 bg-orange-50 rounded-2xl flex items-center justify-center mx-auto mb-6 border border-orange-100">
                  <Clock className="text-primary w-6 h-6" />
                </div>
                <h3 className="text-xl font-black text-[#111] tracking-tight mb-3">
                  Your $299 plan is active
                </h3>
                <p className="text-gray-500 font-medium text-sm mb-4 leading-relaxed">
                  500 credits have been added to your account, along with everything in the $99 plan.
                </p>
                <div className="bg-orange-50/50 border border-orange-100 rounded-2xl px-5 py-4 mb-8">
                  <p className="text-xs text-gray-700 font-bold leading-relaxed">
                    Your Social Audience setup is being prepared. Because your account requires additional
                    data processing and configuration, your results will be ready within{" "}
                    <strong className="text-primary">1-3 business days</strong>. We'll let you know as soon
                    as your setup is complete.
                  </p>
                </div>
                <button
                  onClick={() => setSocialPlanJustPurchased(false)}
                  className="w-full h-14 bg-primary hover:bg-orange-600 text-white rounded-2xl font-black uppercase tracking-widest text-xs transition-all shadow-lg shadow-orange-500/10"
                >
                  Got it
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Guest Free-Search-Limit Modal — shown once a not-signed-up visitor hits their
          2nd free search (5 leads each). Encourages signup + the $99 / 150-lead plan. */}
      <AnimatePresence>
        {showGuestLimitModal && (
          <div className="fixed inset-0 z-[105] flex items-center justify-center p-4">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setShowGuestLimitModal(false)}
              className="absolute inset-0 bg-black/60 backdrop-blur-sm"
            />
            <motion.div
              initial={{ opacity: 0, scale: 0.95, y: 20 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 20 }}
              className="relative w-full max-w-md bg-white rounded-[2.5rem] shadow-2xl overflow-hidden border border-orange-200 shadow-[0_0_24px_rgba(249,115,36,0.15)]"
            >
              <div className="p-10 text-center">
                <div className="flex justify-between items-center mb-6">
                  <div className="w-10 h-10 bg-orange-50 rounded-xl flex items-center justify-center shadow-md border border-orange-100">
                    <Zap className="text-primary w-5 h-5" />
                  </div>
                  <button
                    onClick={() => setShowGuestLimitModal(false)}
                    className="w-8 h-8 flex items-center justify-center rounded-full hover:bg-gray-100 text-gray-400 transition-colors"
                  >
                    <X className="w-5 h-5" />
                  </button>
                </div>

                <h3 className="text-xl font-black text-[#111] tracking-tight mb-3">
                  You've used both free searches
                </h3>
                <p className="text-gray-500 font-medium text-sm mb-8 leading-relaxed">
                  Sign up for a free Workspace to keep going, or subscribe now for <strong className="text-primary">$99</strong> to unlock 150 real leads, unlimited searches, and full source details.
                </p>

                <div className="space-y-3.5">
                  <button
                    onClick={() => {
                      setShowGuestLimitModal(false);
                      setStartedSignup(true);
                    }}
                    className="w-full h-14 bg-primary hover:bg-orange-600 text-white rounded-2xl font-black uppercase tracking-widest text-xs transition-all duration-200 shadow-lg shadow-orange-500/10 hover:shadow-orange-500/20 flex items-center justify-center gap-2"
                  >
                    <Zap className="w-4 h-4 fill-white text-white" />
                    Sign Up & Subscribe — $99
                  </button>

                  <button
                    onClick={() => {
                      setShowGuestLimitModal(false);
                      setIsAuthModalOpen(true);
                    }}
                    className="w-full h-14 bg-white border border-gray-200 hover:border-primary text-gray-800 hover:text-primary rounded-2xl font-black uppercase tracking-wider text-xs transition-all duration-200 hover:bg-orange-50/20 shadow-sm flex items-center justify-center gap-2"
                  >
                    <User className="w-4 h-4 text-primary" />
                    Just Sign Up (Free)
                  </button>
                </div>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Auth Modal */}
      <AnimatePresence>
        {isAuthModalOpen && (
          <div className="fixed inset-0 z-[100] flex items-center justify-center p-4">
            <motion.div 
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setIsAuthModalOpen(false)}
              className="absolute inset-0 bg-black/60 backdrop-blur-sm"
            />
            <motion.div 
              initial={{ opacity: 0, scale: 0.95, y: 20 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 20 }}
              className="relative w-full max-w-md bg-white rounded-[2.5rem] shadow-2xl overflow-hidden"
            >
              <div className="p-10">
                <div className="flex justify-between items-center mb-8">
                  <div className="w-10 h-10 bg-primary rounded-xl flex items-center justify-center shadow-lg shadow-orange-500/20">
                    <Zap className="text-white w-6 h-6 fill-white" />
                  </div>
                  <button 
                    onClick={() => setIsAuthModalOpen(false)}
                    className="w-8 h-8 flex items-center justify-center rounded-full hover:bg-gray-100 text-gray-400 transition-colors"
                  >
                    <X className="w-5 h-5" />
                  </button>
                </div>

                {authStep === 'input' || authStep === 'loading' ? (
                  <>
                    {authMode === 'login' ? (
                      <>
                        <h2 className="text-2xl font-black text-[#111] tracking-tight mb-2">Access Intelligence</h2>
                        <p className="text-gray-500 font-medium text-sm mb-8">
                          Sign in using your administrator or client credentials to manage workspaces.
                        </p>

                        {!isSupabaseConfigured && (
                          <div className="mb-6 p-4 bg-red-50 border border-red-100 rounded-2xl">
                            <p className="text-[10px] font-black uppercase text-red-600 mb-1">Configuration Warning</p>
                            <p className="text-xs text-red-700 font-bold leading-tight">
                              Supabase keys not found. Please add <code className="bg-red-100 px-1 rounded">VITE_SUPABASE_URL</code> and <code className="bg-red-100 px-1 rounded">VITE_SUPABASE_ANON_KEY</code> to your Settings.
                            </p>
                          </div>
                        )}

                        <form onSubmit={submitAuth} className="space-y-4">
                          <div className="space-y-2">
                            <label className="text-[10px] font-black uppercase tracking-wider text-gray-400 ml-1">Email Address</label>
                            <div className="relative">
                              <Mail className="absolute left-4 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400 pointer-events-none" />
                              <Input 
                                type="email"
                                required
                                value={authEmail}
                                onChange={(e) => setAuthEmail(e.target.value)}
                                placeholder="name@company.com"
                                className="pl-12 h-14 rounded-2xl border-gray-100 bg-gray-50 focus:border-primary transition-all font-bold placeholder:font-medium placeholder:text-gray-400"
                              />
                            </div>
                          </div>

                          <div className="space-y-2">
                            <label className="text-[10px] font-black uppercase tracking-wider text-gray-400 ml-1">Security Password</label>
                            <div className="relative">
                              <ShieldCheck className="absolute left-4 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400 pointer-events-none" />
                              <Input 
                                type="password"
                                required
                                value={authPassword}
                                onChange={(e) => setAuthPassword(e.target.value)}
                                placeholder="••••••••"
                                className="pl-12 h-14 rounded-2xl border-gray-100 bg-gray-50 focus:border-primary transition-all font-bold placeholder:font-medium placeholder:text-gray-400"
                              />
                            </div>
                          </div>

                          <div className="text-right -mt-2">
                            <Link to="/forgot-password" className="text-xs font-bold text-primary hover:underline">
                              Forgot password?
                            </Link>
                          </div>

                          {authError && (
                            <p className="text-xs font-bold text-red-500 ml-1 select-text">{authError}</p>
                          )}

                          <Button 
                            type="submit"
                            disabled={authStep === 'loading'}
                            className="w-full h-14 bg-primary hover:bg-orange-650 text-white rounded-2xl font-black text-sm uppercase tracking-widest shadow-lg shadow-orange-500/20 transition-all active:scale-[0.98]"
                          >
                            {authStep === 'loading' ? (
                              <Loader2 className="w-5 h-5 animate-spin mx-auto" />
                            ) : (
                              <>Verify Credentials <ArrowRight className="w-4 h-4 ml-2" /></>
                            )}
                          </Button>
                        </form>

                        <p className="mt-8 text-center text-xs text-gray-500 font-semibold">
                          Don't have a workspace?{" "}
                          <button 
                            type="button"
                            onClick={() => {
                              setAuthMode('signup');
                              setAuthError(null);
                            }}
                            className="text-primary font-bold hover:underline"
                          >
                            Create one here
                          </button>
                        </p>
                      </>
                    ) : (
                      <>
                        <h2 className="text-2xl font-black text-[#111] tracking-tight mb-2">Create Workspace</h2>
                        <p className="text-gray-500 font-medium text-sm mb-8">
                          Register and set up your real-time customer discovery workspace.
                        </p>

                        <form onSubmit={(e) => {
                          e.preventDefault();
                          handleDirectSignup(signupCompanyName, signupLocation, authEmail, authPassword);
                        }} className="space-y-4">
                          <div className="space-y-2">
                            <label className="text-[10px] font-black uppercase tracking-wider text-gray-400 ml-1">Company Name</label>
                            <div className="relative">
                              <User className="absolute left-4 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400 pointer-events-none" />
                              <Input 
                                type="text"
                                required
                                value={signupCompanyName}
                                onChange={(e) => setSignupCompanyName(e.target.value)}
                                placeholder="e.g. Acme SaaS"
                                className="pl-12 h-14 rounded-2xl border-gray-100 bg-gray-50 focus:border-primary transition-all font-bold placeholder:font-medium placeholder:text-gray-400"
                              />
                            </div>
                          </div>

                          <div className="space-y-2">
                            <label className="text-[10px] font-black uppercase tracking-wider text-gray-400 ml-1">Headquarters Location</label>
                            <div className="relative">
                              <Globe className="absolute left-4 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400 pointer-events-none" />
                              <Input 
                                type="text"
                                required
                                value={signupLocation}
                                onChange={(e) => setSignupLocation(e.target.value)}
                                placeholder="e.g. San Francisco, CA"
                                className="pl-12 h-14 rounded-2xl border-gray-100 bg-gray-50 focus:border-primary transition-all font-bold placeholder:font-medium placeholder:text-gray-400"
                              />
                            </div>
                          </div>

                          <div className="space-y-2">
                            <label className="text-[10px] font-black uppercase tracking-wider text-gray-400 ml-1">Email Address</label>
                            <div className="relative">
                              <Mail className="absolute left-4 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400 pointer-events-none" />
                              <Input 
                                type="email"
                                required
                                value={authEmail}
                                onChange={(e) => setAuthEmail(e.target.value)}
                                placeholder="name@company.com"
                                className="pl-12 h-14 rounded-2xl border-gray-100 bg-gray-50 focus:border-primary transition-all font-bold placeholder:font-medium placeholder:text-gray-400"
                              />
                            </div>
                          </div>

                          <div className="space-y-2">
                            <label className="text-[10px] font-black uppercase tracking-wider text-gray-400 ml-1">Security Password</label>
                            <div className="relative">
                              <ShieldCheck className="absolute left-4 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400 pointer-events-none" />
                              <Input 
                                type="password"
                                required
                                value={authPassword}
                                onChange={(e) => setAuthPassword(e.target.value)}
                                placeholder="••••••••"
                                className="pl-12 h-14 rounded-2xl border-gray-100 bg-gray-50 focus:border-primary transition-all font-bold placeholder:font-medium placeholder:text-gray-400"
                              />
                            </div>
                          </div>

                          {authError && (
                            <p className="text-xs font-bold text-red-500 ml-1 select-text">{authError}</p>
                          )}

                          {auditError && (
                            <p className="text-xs font-bold text-red-500 ml-1 select-text">{auditError}</p>
                          )}

                          <Button 
                            type="submit"
                            disabled={isSigningUp}
                            className="w-full h-14 bg-primary hover:bg-orange-650 text-white rounded-2xl font-black text-sm uppercase tracking-widest shadow-lg shadow-orange-500/20 transition-all active:scale-[0.98] disabled:opacity-50"
                          >
                            {isSigningUp ? (
                              <>Building Workspace <Loader2 className="w-5 h-5 animate-spin mx-auto" /></>
                            ) : (
                              <>Register & Build Workspace <ArrowRight className="w-4 h-4 ml-2" /></>
                            )}
                          </Button>
                        </form>

                        <p className="mt-8 text-center text-xs text-gray-500 font-semibold">
                          Already have a workspace?{" "}
                          <button 
                            type="button"
                            onClick={() => {
                              setAuthMode('login');
                              setAuthError(null);
                            }}
                            className="text-primary font-bold hover:underline"
                          >
                            Log in here
                          </button>
                        </p>
                      </>
                    )}
                  </>
                ) : null}
              </div>
              
              <div className="bg-gray-50 p-6 flex items-center justify-center gap-2 border-t border-gray-100">
                <Globe className="w-3 h-3 text-gray-400" />
                <span className="text-[10px] font-black text-gray-400 uppercase tracking-[0.2em]">Secure Authentication Gateway</span>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      <TermsModal isOpen={isTermsModalOpen} onClose={() => setIsTermsModalOpen(false)} />

      {/* Demand Intent Detail Popup */}
      <AnimatePresence>
        {selectedIntent && (
          <div className="fixed inset-0 z-[110] flex items-center justify-center p-4">
            <motion.div 
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setSelectedIntent(null)}
              className="absolute inset-0 bg-black/60 backdrop-blur-sm"
            />
            <motion.div 
              initial={{ opacity: 0, scale: 0.95, y: 20 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 20 }}
              className="relative w-full max-w-xl bg-white rounded-[2.5rem] shadow-2xl overflow-hidden border border-gray-100"
            >
              <div className="p-10">
                <div className="flex justify-between items-center mb-6">
                  <div className="flex items-center gap-3">
                    <PlatformIcon platform={selectedIntent.platform} />
                    <div className="bg-orange-50 border border-orange-100 text-[10px] font-black uppercase tracking-wider px-3 py-1 rounded-xl text-primary">
                      {selectedIntent.platform}
                    </div>
                  </div>
                  <button 
                    onClick={() => setSelectedIntent(null)}
                    className="w-10 h-10 flex items-center justify-center rounded-full hover:bg-gray-100 text-gray-400 transition-colors"
                  >
                    <X className="w-5 h-5" />
                  </button>
                </div>

                <div className="space-y-6">
                  <div>
                    <h3 className="text-[10px] font-black uppercase tracking-wider text-gray-400 mb-2">Demand Content & Intent</h3>
                    <p className="text-base font-bold text-gray-900 leading-relaxed bg-gray-50 p-6 rounded-3xl border border-gray-100 font-sans whitespace-pre-wrap">
                      {scrubLocationFromContent(selectedIntent.content, selectedIntent.location)}
                    </p>
                  </div>

                  <div className="grid grid-cols-2 gap-4">
                    <div className="bg-gray-50 border border-gray-100 rounded-2xl p-4">
                      <p className="text-[9px] font-black uppercase tracking-wider text-gray-400 mb-1">Target Location</p>
                      <div className="flex items-center gap-1.5 text-xs font-bold text-gray-700">
                        <Globe className="w-3.5 h-3.5 text-primary" />
                        {selectedIntent.location}
                      </div>
                    </div>

                    <div className="bg-gray-50 border border-gray-100 rounded-2xl p-4">
                      <p className="text-[9px] font-black uppercase tracking-wider text-gray-400 mb-1">Posted Time</p>
                      <div className="flex items-center gap-1.5 text-xs font-bold text-gray-700">
                        <Clock className="w-3.5 h-3.5 text-primary" />
                        {selectedIntent.time}
                      </div>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-4">
                    <div className="bg-gray-50 border border-gray-100 rounded-2xl p-4">
                      <p className="text-[9px] font-black uppercase tracking-wider text-gray-400 mb-1">Platform</p>
                      <div className="flex items-center gap-1.5 text-xs font-bold text-gray-700">
                        {selectedIntent.platform}
                      </div>
                    </div>

                    <div className="bg-gray-50 border border-gray-100 rounded-2xl p-4">
                      <p className="text-[9px] font-black uppercase tracking-wider text-gray-400 mb-1">Status</p>
                      <div className="flex items-center gap-1.5 text-xs font-bold text-gray-700">
                        {selectedIntent.contactStatus}
                      </div>
                    </div>
                  </div>

                  {selectedIntent.hashtags && selectedIntent.hashtags.length > 0 && (
                    <div>
                      <p className="text-[9px] font-black uppercase tracking-wider text-gray-400 mb-2">Campaign Hashtags</p>
                      <div className="flex flex-wrap gap-1.5">
                        {selectedIntent.hashtags.filter(tag => !isLocationHashtag(tag, selectedIntent.location)).map(tag => (
                          <span key={tag} className="bg-orange-50 border border-orange-100/50 text-xs font-extrabold text-primary px-3 py-1 rounded-xl">
                            {tag}
                          </span>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
}
