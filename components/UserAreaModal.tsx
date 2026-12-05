import React, { useState, useEffect, useRef } from 'react';
import { 
  X, 
  Crown, 
  Sparkles, 
  Clock, 
  Calendar, 
  Zap, 
  CheckCircle2, 
  Trash2, 
  ExternalLink, 
  Search, 
  FileText, 
  GraduationCap, 
  TrendingUp, 
  RefreshCw,
  AlertCircle,
  ArrowUpRight,
  ShieldCheck,
  Printer,
  CreditCard,
  Loader2
} from 'lucide-react';
import type { UserProfile, SavedWorksheet, GeneratedProblem } from '../types';
import { FREE_MONTHLY_QUOTA, TEACHER_MONTHLY_QUOTA, TEACHER_MONTHLY_PRICE, PRO_MONTHLY_PRICE } from '../constants';
import type { PaidPlanId } from '../services/stripeService';
import { motion, AnimatePresence } from 'motion/react';

interface UserAreaModalProps {
  isOpen: boolean;
  onClose: () => void;
  initialTab?: 'quota' | 'history' | 'upgrade';
  userProfile: UserProfile | null;
  history: SavedWorksheet[];
  onLoadWorksheet: (id: string) => void;
  onDeleteWorksheet: (id: string) => void;
  onStartStripeCheckout: (planId: PaidPlanId) => Promise<{ url: string; inIframe: boolean }>;
  onOpenStripePortal?: () => Promise<{ url: string; inIframe: boolean }>;
  checkoutStatus?: 'idle' | 'verifying' | 'success' | 'cancelled' | 'error';
  checkoutMessage?: string | null;
  onDirectLoadWorksheet?: (worksheet: GeneratedProblem, concept: string, grade: string, count: number) => void;
}

function isTrustedStripeUrl(url: string | null): url is string {
  if (!url) return false;
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' && (parsed.hostname === 'checkout.stripe.com' || parsed.hostname === 'billing.stripe.com');
  } catch {
    return false;
  }
}

export const UserAreaModal: React.FC<UserAreaModalProps> = ({
  isOpen,
  onClose,
  initialTab = 'quota',
  userProfile,
  history,
  onLoadWorksheet,
  onDeleteWorksheet,
  onStartStripeCheckout,
  onOpenStripePortal,
  checkoutStatus = 'idle',
  checkoutMessage = null,
  onDirectLoadWorksheet
}) => {
  const [activeTab, setActiveTab] = useState<'quota' | 'history' | 'upgrade'>(initialTab);
  const [searchTerm, setSearchTerm] = useState('');
  const [gradeFilter, setGradeFilter] = useState('all');
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [checkoutLoadingPlan, setCheckoutLoadingPlan] = useState<PaidPlanId | null>(null);
  const [isOpeningPortal, setIsOpeningPortal] = useState(false);
  const [stripeError, setStripeError] = useState<string | null>(null);
  const [pendingStripeUrl, setPendingStripeUrl] = useState<string | null>(null);
  const [pendingPortalUrl, setPendingPortalUrl] = useState<string | null>(null);
  const [previewWorksheet, setPreviewWorksheet] = useState<SavedWorksheet | null>(null);
  const contentScrollRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (isOpen) {
      setActiveTab(initialTab);
      setStripeError(null);
      setPendingStripeUrl(null);
      setPendingPortalUrl(null);
      setCheckoutLoadingPlan(null);
    }
  }, [isOpen, initialTab]);

  if (!isOpen) return null;

  const plan = userProfile?.plan || 'free';
  const isUnlimited = plan === 'unlimited';
  const isTeacherPlan = plan === 'teacher';
  const isFreePlan = !isUnlimited && !isTeacherPlan;
  const quotaLimit = userProfile?.quotaLimit ?? (isTeacherPlan ? TEACHER_MONTHLY_QUOTA : FREE_MONTHLY_QUOTA);
  const used = userProfile?.generationsUsedThisMonth ?? 0;
  const remaining = isUnlimited ? Infinity : Math.max(0, quotaLimit - used);
  const percentUsed = isUnlimited ? 100 : Math.min(100, Math.round((used / quotaLimit) * 100));

  // Compute next month reset date (1st of next month)
  const getNextResetDate = () => {
    const now = new Date();
    const nextMonth = new Date(now.getFullYear(), now.getMonth() + 1, 1);
    return nextMonth.toLocaleDateString(undefined, { month: 'long', day: 'numeric', year: 'numeric' });
  };

  const launchExternalStripeUrl = (url: string) => {
    const link = document.createElement('a');
    link.href = url;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    link.style.display = 'none';
    document.body.appendChild(link);
    link.click();
    link.remove();
  };

  const handleStripeUpgrade = async (planId: PaidPlanId) => {
    setCheckoutLoadingPlan(planId);
    setStripeError(null);
    setPendingStripeUrl(null);
    try {
      const { url, inIframe } = await onStartStripeCheckout(planId);
      if (inIframe && isTrustedStripeUrl(url)) {
        setPendingStripeUrl(url);
        launchExternalStripeUrl(url);
        contentScrollRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
      }
    } catch (err: any) {
      setStripeError(err?.message || 'Unable to start Stripe checkout. Please try again.');
      contentScrollRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
    } finally {
      setCheckoutLoadingPlan(null);
    }
  };

  const handleManageBilling = async () => {
    if (!onOpenStripePortal) return;
    setIsOpeningPortal(true);
    setStripeError(null);
    setPendingPortalUrl(null);
    try {
      const { url, inIframe } = await onOpenStripePortal();
      if (inIframe && isTrustedStripeUrl(url)) {
        setPendingPortalUrl(url);
        launchExternalStripeUrl(url);
        contentScrollRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
      }
    } catch (err: any) {
      setStripeError(err?.message || 'Unable to open Stripe billing portal.');
      contentScrollRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
    } finally {
      setIsOpeningPortal(false);
    }
  };

  const filteredHistory = history.filter(item => {
    const matchesSearch = item.mathConcept?.toLowerCase().includes(searchTerm.toLowerCase());
    const matchesGrade = gradeFilter === 'all' || item.gradeLevel === gradeFilter;
    return matchesSearch && matchesGrade;
  });

  return (
    <div className="fixed inset-0 z-[110] flex items-center justify-center p-3 sm:p-6 bg-slate-900/60 backdrop-blur-md">
      <motion.div
        initial={{ opacity: 0, scale: 0.95, y: 10 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.95, y: 10 }}
        className="w-full max-w-5xl h-[88vh] bg-white rounded-[2.5rem] shadow-2xl border border-slate-100 flex flex-col overflow-hidden"
      >
        {/* Top Header */}
        <div className="bg-[#182449] px-6 py-5 flex items-center justify-between text-white flex-shrink-0">
          <div className="flex items-center gap-3.5">
            <img 
              src="/logo.png" 
              alt="Logo" 
              className="w-11 h-11 rounded-2xl object-contain border border-white/20 bg-white/10 p-1 flex-shrink-0 shadow-lg shadow-purple-950/40" 
              referrerPolicy="no-referrer"
            />
            <div>
              <div className="flex items-center gap-2.5">
                <h2 className="text-xl font-black tracking-tight">Teacher Account & Workspace</h2>
                <span className={`px-2.5 py-0.5 rounded-full text-[11px] font-black uppercase tracking-wider flex items-center gap-1 ${
                  isUnlimited 
                    ? 'bg-amber-400 text-slate-950 shadow-sm shadow-amber-500/20' 
                    : isTeacherPlan
                    ? 'bg-indigo-400 text-slate-950 shadow-sm shadow-indigo-500/20'
                    : 'bg-purple-500/30 text-purple-200 border border-purple-400/30'
                }`}>
                  {isUnlimited ? (
                    <>
                      <Crown className="h-3 w-3 fill-slate-950" />
                      Unlimited Pro
                    </>
                  ) : isTeacherPlan ? (
                    <>
                      <Sparkles className="h-3 w-3" />
                      The Teacher ({remaining} left)
                    </>
                  ) : (
                    <>Free Tier ({remaining} left)</>
                  )}
                </span>
              </div>
              <p className="text-xs text-slate-300 mt-0.5">
                {userProfile?.email || 'Logged in teacher'} • Manage your monthly quota, past generations, and plan
              </p>
            </div>
          </div>

          <button
            onClick={onClose}
            className="p-2 text-slate-400 hover:text-white rounded-xl hover:bg-slate-800 transition-colors cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Tab Navigation */}
        <div className="bg-slate-50 border-b border-slate-200 px-6 pt-3 flex gap-2 flex-shrink-0">
          <button
            onClick={() => setActiveTab('quota')}
            className={`flex items-center gap-2 px-4 py-2.5 rounded-t-xl text-xs md:text-sm font-bold border-b-2 transition-all cursor-pointer ${
              activeTab === 'quota'
                ? 'bg-white border-purple-600 text-purple-700 shadow-sm'
                : 'border-transparent text-slate-600 hover:text-slate-900 hover:bg-slate-100/80'
            }`}
          >
            <Zap className="h-4 w-4 text-purple-600" />
            <span>My Quota</span>
            <span className="ml-1 px-2 py-0.5 rounded-full text-[10px] bg-slate-100 text-slate-600 font-extrabold">
              {isUnlimited ? '∞' : `${remaining}/${quotaLimit}`}
            </span>
          </button>

          <button
            onClick={() => setActiveTab('history')}
            className={`flex items-center gap-2 px-4 py-2.5 rounded-t-xl text-xs md:text-sm font-bold border-b-2 transition-all cursor-pointer ${
              activeTab === 'history'
                ? 'bg-white border-purple-600 text-purple-700 shadow-sm'
                : 'border-transparent text-slate-600 hover:text-slate-900 hover:bg-slate-100/80'
            }`}
          >
            <Clock className="h-4 w-4 text-purple-600" />
            <span>My Past Generations</span>
            <span className="ml-1 px-2 py-0.5 rounded-full text-[10px] bg-purple-100 text-purple-700 font-extrabold">
              {history.length}
            </span>
          </button>

          <button
            onClick={() => setActiveTab('upgrade')}
            className={`flex items-center gap-2 px-4 py-2.5 rounded-t-xl text-xs md:text-sm font-bold border-b-2 transition-all cursor-pointer ${
              activeTab === 'upgrade'
                ? 'bg-white border-amber-500 text-amber-700 shadow-sm'
                : 'border-transparent text-slate-600 hover:text-amber-800 hover:bg-slate-100/80'
            }`}
          >
            <Crown className="h-4 w-4 text-amber-500" />
            <span>{isUnlimited ? 'Plan Status' : 'Upgrade Plan'}</span>
            {!isUnlimited && (
              <span className="px-2 py-0.5 rounded-full text-[9px] bg-amber-400 text-slate-950 font-black">
                From {TEACHER_MONTHLY_PRICE}/mo
              </span>
            )}
          </button>
        </div>

        {/* Tab Content Panels */}
        <div ref={contentScrollRef} className="flex-1 overflow-y-auto p-6 bg-slate-50/60">
          
          {/* TAB 1: QUOTA OVERVIEW */}
          {activeTab === 'quota' && (
            <div className="max-w-3xl mx-auto space-y-6">
              
              {/* Main Quota Status Card */}
              <div className="bg-white rounded-3xl p-6 md:p-8 border border-slate-200/90 shadow-sm space-y-6">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div>
                    <span className="text-xs font-black uppercase tracking-wider text-slate-400">Monthly Allowance</span>
                    <h3 className="text-2xl md:text-3xl font-black text-slate-900 mt-0.5">
                      {isUnlimited ? (
                        <span className="text-indigo-600 flex items-center gap-2">
                          Unlimited Generations <Crown className="h-6 w-6 text-amber-500 fill-amber-400" />
                        </span>
                      ) : (
                        <span>
                          <strong className="text-indigo-600">{remaining}</strong> of {quotaLimit} Left This Month
                        </span>
                      )}
                    </h3>
                    <p className="text-xs text-slate-500 mt-1">
                      {isUnlimited 
                        ? 'Your account has active Unlimited Pro status with zero generation limits.'
                        : isTeacherPlan
                        ? `Your The Teacher plan includes ${quotaLimit} word problem generations per calendar month. Quota resets on ${getNextResetDate()}.`
                        : `Every free teacher account receives ${quotaLimit} word problem generations per calendar month. Quota resets on ${getNextResetDate()}.`
                      }
                    </p>
                  </div>

                  {!isUnlimited && (
                    <button
                      onClick={() => setActiveTab('upgrade')}
                      className="flex items-center justify-center gap-2 px-5 py-3 bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-400 hover:to-amber-500 text-slate-950 font-black text-xs md:text-sm rounded-2xl shadow-md shadow-amber-500/20 transition-all hover:scale-105 active:scale-95 cursor-pointer whitespace-nowrap"
                    >
                      <Crown className="h-4 w-4 fill-slate-950" />
                      <span>
                        {isTeacherPlan
                          ? `Upgrade to Pro — ${PRO_MONTHLY_PRICE}/mo`
                          : `Upgrade — From ${TEACHER_MONTHLY_PRICE}/mo`}
                      </span>
                    </button>
                  )}
                </div>

                {/* Visual Progress Meter */}
                {!isUnlimited ? (
                  <div className="space-y-2">
                    <div className="flex justify-between text-xs font-bold text-slate-600">
                      <span>{used} Generations Used</span>
                      <span>{remaining} Remaining</span>
                    </div>
                    <div className="h-3.5 w-full bg-slate-100 rounded-full overflow-hidden p-0.5 border border-slate-200">
                      <div 
                        className={`h-full rounded-full transition-all duration-500 ${
                          remaining <= (isTeacherPlan ? 5 : 1)
                            ? 'bg-gradient-to-r from-amber-500 to-rose-500' 
                            : 'bg-gradient-to-r from-blue-500 via-indigo-600 to-purple-600'
                        }`}
                        style={{ width: `${used === 0 ? 0 : Math.max(6, percentUsed)}%` }}
                      />
                    </div>
                    <div className="flex justify-between items-center text-[11px] text-slate-400 pt-1">
                      <span>Cycle: {userProfile?.currentMonth || 'Current Month'}</span>
                      <span>Resets on {getNextResetDate()}</span>
                    </div>
                  </div>
                ) : (
                  <div className="p-4 bg-emerald-50 border border-emerald-200 rounded-2xl flex items-center gap-3 text-emerald-800">
                    <ShieldCheck className="h-6 w-6 text-emerald-600 flex-shrink-0" />
                    <div className="text-xs">
                      <p className="font-bold">No Limits Active</p>
                      <p className="text-emerald-700">Generate as many word problem worksheets as you need for all your classrooms without monthly restrictions.</p>
                    </div>
                  </div>
                )}
              </div>

              {/* Usage Breakdown Stats */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div className="bg-white rounded-2xl p-5 border border-slate-200/80 shadow-sm">
                  <div className="flex items-center gap-2 text-slate-500 text-xs font-bold">
                    <TrendingUp className="h-4 w-4 text-indigo-500" />
                    <span>Total Generated</span>
                  </div>
                  <p className="text-2xl font-black text-slate-900 mt-2">{history.length}</p>
                  <p className="text-[11px] text-slate-400 mt-0.5">Saved in your cloud archive</p>
                </div>

                <div className="bg-white rounded-2xl p-5 border border-slate-200/80 shadow-sm">
                  <div className="flex items-center gap-2 text-slate-500 text-xs font-bold">
                    <Calendar className="h-4 w-4 text-blue-500" />
                    <span>Current Month</span>
                  </div>
                  <p className="text-2xl font-black text-slate-900 mt-2">{used}</p>
                  <p className="text-[11px] text-slate-400 mt-0.5">Generations used this month</p>
                </div>

                <div className="bg-white rounded-2xl p-5 border border-slate-200/80 shadow-sm">
                  <div className="flex items-center gap-2 text-slate-500 text-xs font-bold">
                    <Crown className="h-4 w-4 text-amber-500" />
                    <span>Current Plan</span>
                  </div>
                  <p className="text-2xl font-black text-slate-900 mt-2">
                    {isUnlimited ? 'Unlimited Pro' : isTeacherPlan ? 'The Teacher' : 'Free Teacher'}
                  </p>
                  <p className="text-[11px] text-slate-400 mt-0.5">
                    {isUnlimited
                      ? `Unlimited access (${PRO_MONTHLY_PRICE}/month)`
                      : isTeacherPlan
                      ? `${quotaLimit}/month (${TEACHER_MONTHLY_PRICE}/month)`
                      : `${quotaLimit} free/month`}
                  </p>
                </div>
              </div>

              {/* Tips & Info */}
              <div className="bg-blue-50/70 border border-blue-200/60 rounded-2xl p-4 flex items-start gap-3 text-xs text-blue-900">
                <AlertCircle className="h-5 w-5 text-blue-600 flex-shrink-0 mt-0.5" />
                <div className="space-y-1">
                  <p className="font-bold text-blue-950">How Quota Works</p>
                  <p className="text-blue-800 leading-relaxed">
                    Your quota is automatically deducted by 1 each time you generate a new set of word problems. 
                    Loading and printing previously saved worksheets from your <strong>Past Generations</strong> does not consume any quota!
                  </p>
                </div>
              </div>

            </div>
          )}

          {/* TAB 2: MY PAST GENERATIONS */}
          {activeTab === 'history' && (
            <div className="space-y-4">
              
              {/* Filter / Search bar */}
              <div className="bg-white p-4 rounded-2xl border border-slate-200 flex flex-col sm:flex-row items-center justify-between gap-3">
                <div className="relative w-full sm:w-80">
                  <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400 pointer-events-none" />
                  <input
                    type="text"
                    placeholder="Search your past worksheets..."
                    value={searchTerm}
                    onChange={(e) => setSearchTerm(e.target.value)}
                    className="w-full pl-9 pr-4 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-medium text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                </div>

                <div className="flex items-center gap-3 w-full sm:w-auto justify-between sm:justify-end">
                  <div className="flex items-center gap-1.5 text-xs text-slate-600">
                    <span>Grade:</span>
                    <select
                      value={gradeFilter}
                      onChange={(e) => setGradeFilter(e.target.value)}
                      className="bg-slate-50 border border-slate-200 rounded-lg px-2.5 py-1.5 text-xs font-bold text-slate-700 focus:outline-none"
                    >
                      <option value="all">All Grades</option>
                      {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].map(g => (
                        <option key={g} value={g.toString()}>Grade {g}</option>
                      ))}
                    </select>
                  </div>
                  <span className="text-xs font-bold text-slate-500">
                    {filteredHistory.length} saved
                  </span>
                </div>
              </div>

              {/* Generations List */}
              {filteredHistory.length === 0 ? (
                <div className="bg-white rounded-3xl p-12 text-center border border-slate-200 space-y-3">
                  <FileText className="h-10 w-10 text-slate-300 mx-auto" />
                  <h4 className="text-base font-bold text-slate-700">No Past Generations Found</h4>
                  <p className="text-xs text-slate-400 max-w-sm mx-auto">
                    {searchTerm 
                      ? 'No worksheets matched your search query. Try clearing the filter.' 
                      : 'When you generate word problems, they will automatically be saved here so you can reload or print them anytime without consuming quota.'
                    }
                  </p>
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {filteredHistory.map(item => {
                    const dateStr = item.createdAt ? new Date(item.createdAt).toLocaleDateString() : '';
                    const timeStr = item.createdAt ? new Date(item.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '';
                    
                    return (
                      <div
                        key={item.id}
                        className="bg-white rounded-2xl border border-slate-200/90 p-5 shadow-sm hover:shadow-md transition-all flex flex-col justify-between space-y-4"
                      >
                        <div className="space-y-2">
                          <div className="flex items-start justify-between gap-2">
                            <h4 className="font-black text-slate-900 text-base line-clamp-1">
                              {item.mathConcept}
                            </h4>
                            <span className="text-[10px] font-bold px-2.5 py-0.5 rounded-full bg-indigo-100 text-indigo-700 flex-shrink-0">
                              Grade {item.gradeLevel}
                            </span>
                          </div>

                          <div className="flex items-center gap-3 text-xs text-slate-400">
                            <span className="flex items-center gap-1">
                              <Calendar className="h-3.5 w-3.5" />
                              {dateStr} at {timeStr}
                            </span>
                            <span>•</span>
                            <span>{item.numberOfQuestions || 5} problems</span>
                          </div>
                        </div>

                        {/* Actions */}
                        <div className="flex items-center justify-between pt-2 border-t border-slate-100">
                          <div className="flex items-center gap-2">
                            <button
                              onClick={() => {
                                onLoadWorksheet(item.id);
                                onClose();
                              }}
                              className="flex items-center gap-1.5 px-3.5 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-bold shadow-sm transition-all cursor-pointer"
                            >
                              <ExternalLink className="h-3 w-3" />
                              <span>Load into Studio</span>
                            </button>
                            <button
                              onClick={() => setPreviewWorksheet(item)}
                              className="px-3 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-bold transition-all cursor-pointer"
                            >
                              Quick View
                            </button>
                          </div>

                          <button
                            onClick={() => setDeletingId(item.id)}
                            className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-colors cursor-pointer"
                            title="Delete Worksheet"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

            </div>
          )}

          {/* TAB 3: PLANS & UPGRADE */}
          {activeTab === 'upgrade' && (
            <div className="max-w-5xl mx-auto space-y-6">
              
              {checkoutStatus === 'verifying' && (
                <div className="p-4 bg-indigo-50 border border-indigo-300 rounded-2xl flex items-center gap-3 text-indigo-900 shadow-sm">
                  <Loader2 className="h-6 w-6 text-indigo-600 animate-spin flex-shrink-0" />
                  <div>
                    <p className="font-black text-sm">Verifying Stripe Payment...</p>
                    <p className="text-xs text-indigo-700">{checkoutMessage || 'Confirming your subscription with Stripe and upgrading your account.'}</p>
                  </div>
                </div>
              )}

              {checkoutStatus === 'success' && (
                <div className="p-4 bg-emerald-50 border border-emerald-300 rounded-2xl flex items-center gap-3 text-emerald-900 shadow-sm">
                  <CheckCircle2 className="h-6 w-6 text-emerald-600 flex-shrink-0" />
                  <div>
                    <p className="font-black text-sm">
                      {isTeacherPlan
                        ? 'Payment Confirmed — Welcome to The Teacher Plan!'
                        : 'Payment Confirmed — Welcome to Unlimited Pro!'}
                    </p>
                    <p className="text-xs text-emerald-700">
                      {checkoutMessage ||
                        (isTeacherPlan
                          ? `Your account now includes ${TEACHER_MONTHLY_QUOTA} word problem generations every month.`
                          : 'You can now generate unlimited curriculum-aligned word problems without monthly limits.')}
                    </p>
                  </div>
                </div>
              )}

              {checkoutStatus === 'cancelled' && (
                <div className="p-4 bg-amber-50 border border-amber-300 rounded-2xl flex items-center gap-3 text-amber-900 shadow-sm">
                  <AlertCircle className="h-5 w-5 text-amber-600 flex-shrink-0" />
                  <div>
                    <p className="font-bold text-sm">Checkout Cancelled</p>
                    <p className="text-xs text-amber-800">{checkoutMessage || 'No charge was made. You can upgrade anytime below.'}</p>
                  </div>
                </div>
              )}

              {(checkoutStatus === 'error' || stripeError) && (
                <div className="p-4 bg-rose-50 border border-rose-300 rounded-2xl flex items-center gap-3 text-rose-900 shadow-sm">
                  <AlertCircle className="h-5 w-5 text-rose-600 flex-shrink-0" />
                  <div>
                    <p className="font-bold text-sm">Stripe Checkout Notice</p>
                    <p className="text-xs text-rose-800">{stripeError || checkoutMessage}</p>
                  </div>
                </div>
              )}

              {isTrustedStripeUrl(pendingStripeUrl) && (
                <div className="p-4 bg-indigo-950 text-white border border-amber-400/60 rounded-2xl flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-lg">
                  <div className="space-y-0.5">
                    <p className="font-black text-sm flex items-center gap-2">
                      <CreditCard className="h-4 w-4 text-amber-400" />
                      <span>Your Stripe Checkout Session is Ready</span>
                    </p>
                    <p className="text-xs text-slate-300">
                      Complete payment on Stripe; once paid, you will be redirected back here and upgraded automatically.
                    </p>
                  </div>
                  <a
                    href={pendingStripeUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center justify-center gap-2 px-5 py-2.5 bg-gradient-to-r from-amber-400 to-amber-500 hover:from-amber-300 hover:to-amber-400 text-slate-950 font-black text-xs rounded-xl shadow-md whitespace-nowrap transition-all"
                  >
                    <span>Continue to Stripe</span>
                    <ArrowUpRight className="h-4 w-4" />
                  </a>
                </div>
              )}

              {isTrustedStripeUrl(pendingPortalUrl) && (
                <div className="p-4 bg-slate-900 text-white border border-slate-700 rounded-2xl flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-lg">
                  <div className="space-y-0.5">
                    <p className="font-black text-sm">Stripe Billing Portal Ready</p>
                    <p className="text-xs text-slate-300">Open Stripe to update your payment method, view invoices, or manage your subscription.</p>
                  </div>
                  <a
                    href={pendingPortalUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center justify-center gap-2 px-5 py-2.5 bg-white text-slate-900 hover:bg-slate-100 font-black text-xs rounded-xl shadow-md whitespace-nowrap transition-all"
                  >
                    <span>Open Billing Portal</span>
                    <ArrowUpRight className="h-4 w-4" />
                  </a>
                </div>
              )}

              {/* 3-Tier Plans Comparison */}
              <div className="grid grid-cols-1 md:grid-cols-3 gap-5 items-stretch pt-4 pb-2">
                
                {/* Left: Free Teacher Plan Card */}
                <div className={`bg-white rounded-3xl p-6 border-2 transition-all flex flex-col justify-between ${
                  isFreePlan ? 'border-indigo-600 shadow-lg' : 'border-slate-200'
                }`}>
                  <div className="space-y-4">
                    <div className="flex justify-between items-center">
                      <span className="text-xs font-bold text-slate-400 uppercase tracking-wider">Starter Tier</span>
                      {isFreePlan && (
                        <span className="px-2.5 py-0.5 rounded-full bg-indigo-100 text-indigo-700 text-xs font-bold">
                          Current Plan
                        </span>
                      )}
                    </div>
                    <div>
                      <h3 className="text-2xl font-black text-slate-900">Free Teacher</h3>
                      <p className="text-xs text-slate-500 mt-1">Perfect for trying out differentiated worksheets</p>
                    </div>
                    <div className="text-3xl font-black text-slate-900">
                      C$0 <span className="text-xs font-normal text-slate-400">/ forever</span>
                    </div>

                    <div className="space-y-2.5 pt-2 text-xs text-slate-600">
                      <div className="flex items-center gap-2">
                        <CheckCircle2 className="h-4 w-4 text-indigo-600 flex-shrink-0" />
                        <span><strong>{FREE_MONTHLY_QUOTA} Free Generations</strong> every month</span>
                      </div>
                      <div className="flex items-center gap-2">
                        <CheckCircle2 className="h-4 w-4 text-indigo-600 flex-shrink-0" />
                        <span>Differentiated problems (3 tiers)</span>
                      </div>
                      <div className="flex items-center gap-2">
                        <CheckCircle2 className="h-4 w-4 text-indigo-600 flex-shrink-0" />
                        <span>Full teacher solutions & step hints</span>
                      </div>
                      <div className="flex items-center gap-2">
                        <CheckCircle2 className="h-4 w-4 text-indigo-600 flex-shrink-0" />
                        <span>Save & Print anytime</span>
                      </div>
                    </div>
                  </div>
                </div>

                {/* Middle (Raised & Highlighted): The Teacher Plan Card */}
                <div className="relative bg-gradient-to-b from-purple-700 via-indigo-800 to-indigo-950 text-white rounded-3xl p-6 border-2 border-amber-400 shadow-2xl shadow-purple-900/35 ring-4 ring-amber-400/20 md:-translate-y-3 md:scale-[1.03] z-10 flex flex-col justify-between transition-all">
                  {/* Most Popular Pill */}
                  <div className="absolute -top-3.5 left-1/2 -translate-x-1/2 bg-gradient-to-r from-amber-300 via-amber-400 to-yellow-400 text-slate-950 px-3.5 py-1 rounded-full text-[10px] font-black uppercase tracking-wider shadow-lg whitespace-nowrap">
                    Most Popular
                  </div>

                  <div className="space-y-4 pt-1">
                    <div className="flex items-center justify-between gap-2">
                      <div className="text-xs font-bold text-amber-300 uppercase tracking-wider flex items-center gap-1.5">
                        <Sparkles className="h-4 w-4 text-amber-300" />
                        <span>Educator Choice</span>
                      </div>
                      {isTeacherPlan && (
                        <span className="px-2.5 py-0.5 rounded-full bg-emerald-400 text-slate-950 text-[10px] font-black uppercase">
                          Current Plan
                        </span>
                      )}
                    </div>
                    <div>
                      <h3 className="text-2xl font-black text-white">The Teacher</h3>
                      <p className="text-xs text-indigo-100/90 mt-1">Ideal for daily classroom lesson prep</p>
                    </div>
                    <div className="text-3xl font-black text-white">
                      {TEACHER_MONTHLY_PRICE} <span className="text-xs font-normal text-amber-300">/ month</span>
                    </div>

                    <div className="space-y-2.5 pt-2 text-xs text-slate-100">
                      <div className="flex items-center gap-2">
                        <CheckCircle2 className="h-4 w-4 text-amber-300 flex-shrink-0" />
                        <span>60 Generations every month</span>
                      </div>
                      <div className="flex items-center gap-2">
                        <CheckCircle2 className="h-4 w-4 text-amber-300 flex-shrink-0" />
                        <span>Low monthly quota restriction</span>
                      </div>
                      <div className="flex items-center gap-2">
                        <CheckCircle2 className="h-4 w-4 text-amber-300 flex-shrink-0" />
                        <span>Very fast streaming generation speed</span>
                      </div>
                      <div className="flex items-center gap-2">
                        <CheckCircle2 className="h-4 w-4 text-amber-300 flex-shrink-0" />
                        <span>Unlimited cloud worksheet storage</span>
                      </div>
                      <div className="flex items-center gap-2">
                        <CheckCircle2 className="h-4 w-4 text-amber-300 flex-shrink-0" />
                        <span>Secure monthly billing via Stripe</span>
                      </div>
                    </div>
                  </div>

                  <div className="pt-6 space-y-2.5">
                    {isTeacherPlan ? (
                      <>
                        <div className="p-3 bg-white/10 rounded-2xl text-center text-xs font-bold text-amber-300 border border-amber-400/30 flex items-center justify-center gap-2">
                          <CheckCircle2 className="h-4 w-4" />
                          <span>Active Plan: The Teacher ({TEACHER_MONTHLY_PRICE}/month)</span>
                        </div>
                        {onOpenStripePortal && userProfile?.stripeCustomerId && (
                          <button
                            type="button"
                            onClick={handleManageBilling}
                            disabled={isOpeningPortal}
                            className="w-full py-2.5 px-4 bg-white/10 hover:bg-white/20 text-white border border-white/20 rounded-xl text-xs font-bold flex items-center justify-center gap-2 transition-all cursor-pointer disabled:opacity-50"
                          >
                            <CreditCard className="h-3.5 w-3.5" />
                            <span>{isOpeningPortal ? 'Opening Stripe Portal...' : 'Manage Billing & Subscription'}</span>
                          </button>
                        )}
                      </>
                    ) : isUnlimited ? (
                      <div className="p-3 bg-white/10 rounded-2xl text-center text-xs font-bold text-indigo-100 border border-white/15">
                        Included in Unlimited Pro
                      </div>
                    ) : (
                      <>
                        <button
                          type="button"
                          onClick={() => handleStripeUpgrade('teacher')}
                          disabled={checkoutLoadingPlan !== null || checkoutStatus === 'verifying'}
                          className="w-full py-3 px-4 bg-gradient-to-r from-amber-300 via-amber-400 to-yellow-400 hover:from-amber-200 hover:to-amber-300 text-slate-950 font-black text-xs sm:text-sm rounded-2xl shadow-lg shadow-amber-500/30 transition-all hover:scale-[1.02] active:scale-95 cursor-pointer disabled:opacity-50 flex items-center justify-center gap-2"
                        >
                          {checkoutLoadingPlan === 'teacher' ? (
                            <>
                              <Loader2 className="h-4 w-4 animate-spin" />
                              <span>Connecting to Stripe...</span>
                            </>
                          ) : (
                            <>
                              <CreditCard className="h-4 w-4 flex-shrink-0" />
                              <span>Upgrade to The Teacher — {TEACHER_MONTHLY_PRICE}/mo</span>
                              <ArrowUpRight className="h-4 w-4 flex-shrink-0" />
                            </>
                          )}
                        </button>
                        <p className="text-[11px] text-center text-indigo-200">
                          Sends {TEACHER_MONTHLY_PRICE}/mo plan directly to Stripe checkout.
                        </p>
                      </>
                    )}
                  </div>
                </div>

                {/* Right: Unlimited Pro Plan Card (normal unhighlighted style) */}
                <div className={`bg-white text-slate-900 rounded-3xl p-6 border-2 transition-all flex flex-col justify-between ${
                  isUnlimited ? 'border-indigo-600 shadow-lg' : 'border-slate-200'
                }`}>
                  <div className="space-y-4">
                    <div className="flex justify-between items-center">
                      <span className="text-xs font-bold text-slate-400 uppercase tracking-wider flex items-center gap-1.5">
                        <Crown className="h-4 w-4 text-slate-400" />
                        <span>Professional Tier</span>
                      </span>
                      {isUnlimited && (
                        <span className="px-2.5 py-0.5 rounded-full bg-indigo-100 text-indigo-700 text-xs font-bold">
                          Current Plan
                        </span>
                      )}
                    </div>
                    <div>
                      <h3 className="text-2xl font-black text-slate-900">Unlimited Pro</h3>
                      <p className="text-xs text-slate-500 mt-1">For active teachers, grade teams & tutors</p>
                    </div>
                    <div className="text-3xl font-black text-slate-900">
                      {PRO_MONTHLY_PRICE} <span className="text-xs font-normal text-slate-400">/ month</span>
                    </div>

                    <div className="space-y-2.5 pt-2 text-xs text-slate-600">
                      <div className="flex items-center gap-2">
                        <CheckCircle2 className="h-4 w-4 text-indigo-600 flex-shrink-0" />
                        <span><strong>∞ Unlimited Generations</strong> every month</span>
                      </div>
                      <div className="flex items-center gap-2">
                        <CheckCircle2 className="h-4 w-4 text-indigo-600 flex-shrink-0" />
                        <span>Zero monthly quota restriction</span>
                      </div>
                      <div className="flex items-center gap-2">
                        <CheckCircle2 className="h-4 w-4 text-indigo-600 flex-shrink-0" />
                        <span>Priority streaming generation speed</span>
                      </div>
                      <div className="flex items-center gap-2">
                        <CheckCircle2 className="h-4 w-4 text-indigo-600 flex-shrink-0" />
                        <span>Unlimited cloud worksheet storage</span>
                      </div>
                      <div className="flex items-center gap-2">
                        <CheckCircle2 className="h-4 w-4 text-indigo-600 flex-shrink-0" />
                        <span>Secure monthly billing via Stripe</span>
                      </div>
                    </div>
                  </div>

                  <div className="pt-6 space-y-2.5">
                    {isUnlimited ? (
                      <>
                        <div className="p-3 bg-indigo-50 rounded-2xl text-center text-xs font-bold text-indigo-800 border border-indigo-200 flex items-center justify-center gap-2">
                          <CheckCircle2 className="h-4 w-4 text-indigo-600" />
                          <span>Active Plan: Unlimited Pro ({PRO_MONTHLY_PRICE}/month)</span>
                        </div>
                        {onOpenStripePortal && userProfile?.stripeCustomerId && (
                          <button
                            type="button"
                            onClick={handleManageBilling}
                            disabled={isOpeningPortal}
                            className="w-full py-2.5 px-4 bg-slate-100 hover:bg-slate-200 text-slate-800 border border-slate-200 rounded-xl text-xs font-bold flex items-center justify-center gap-2 transition-all cursor-pointer disabled:opacity-50"
                          >
                            <CreditCard className="h-3.5 w-3.5" />
                            <span>{isOpeningPortal ? 'Opening Stripe Portal...' : 'Manage Billing & Subscription'}</span>
                          </button>
                        )}
                      </>
                    ) : (
                      <>
                        <button
                          type="button"
                          onClick={() => handleStripeUpgrade('unlimited')}
                          disabled={checkoutLoadingPlan !== null || checkoutStatus === 'verifying'}
                          className="w-full py-3 px-4 bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-xs sm:text-sm rounded-2xl shadow-sm transition-all active:scale-95 cursor-pointer disabled:opacity-50 flex items-center justify-center gap-2"
                        >
                          {checkoutLoadingPlan === 'unlimited' ? (
                            <>
                              <Loader2 className="h-4 w-4 animate-spin" />
                              <span>Connecting to Stripe...</span>
                            </>
                          ) : (
                            <>
                              <CreditCard className="h-4 w-4 flex-shrink-0" />
                              <span>Upgrade to Unlimited — {PRO_MONTHLY_PRICE}/mo</span>
                              <ArrowUpRight className="h-4 w-4 flex-shrink-0" />
                            </>
                          )}
                        </button>
                        <p className="text-[11px] text-center text-slate-400">
                          Redirects to Stripe secure checkout.
                        </p>
                      </>
                    )}
                  </div>
                </div>

              </div>

            </div>
          )}

        </div>

        {/* Quick View Worksheet Modal */}
        <AnimatePresence>
          {previewWorksheet && (
            <div className="fixed inset-0 z-[130] flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm">
              <motion.div
                initial={{ opacity: 0, scale: 0.9 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.9 }}
                className="bg-white rounded-3xl shadow-2xl p-6 max-w-2xl w-full max-h-[80vh] flex flex-col overflow-hidden border border-slate-200"
              >
                <div className="flex items-center justify-between pb-3 border-b border-slate-100 flex-shrink-0">
                  <div>
                    <h3 className="text-lg font-black text-slate-900">{previewWorksheet.mathConcept}</h3>
                    <p className="text-xs text-slate-400">Grade {previewWorksheet.gradeLevel} • {new Date(previewWorksheet.createdAt).toLocaleDateString()}</p>
                  </div>
                  <button onClick={() => setPreviewWorksheet(null)} className="p-1 text-slate-400 hover:text-slate-600 rounded-lg">
                    <X className="h-5 w-5" />
                  </button>
                </div>

                <div className="flex-1 overflow-y-auto py-4 space-y-4">
                  {(['scaffolded', 'onLevel', 'challenge'] as const).map(level => {
                    const problems = previewWorksheet.content?.studentWorksheet?.[level] || [];
                    if (problems.length === 0) return null;
                    return (
                      <div key={level} className="space-y-2">
                        <span className="text-xs font-black uppercase text-indigo-700 tracking-wider">
                          {level === 'scaffolded' ? 'Scaffolded' : level === 'onLevel' ? 'On-Level' : 'Challenge'}
                        </span>
                        {problems.map((p, idx) => (
                          <div key={idx} className="p-3 bg-slate-50 rounded-xl text-xs text-slate-800 border border-slate-100">
                            <p className="font-semibold">{idx + 1}. {p.problemText}</p>
                          </div>
                        ))}
                      </div>
                    );
                  })}
                </div>

                <div className="pt-3 border-t border-slate-100 flex justify-end gap-2 flex-shrink-0">
                  <button
                    onClick={() => {
                      onLoadWorksheet(previewWorksheet.id);
                      setPreviewWorksheet(null);
                      onClose();
                    }}
                    className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-xs rounded-xl transition-all"
                  >
                    Load into Studio
                  </button>
                </div>
              </motion.div>
            </div>
          )}
        </AnimatePresence>

        {/* Delete Confirmation Modal */}
        <AnimatePresence>
          {deletingId && (
            <div className="fixed inset-0 z-[130] flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-sm">
              <motion.div
                initial={{ opacity: 0, scale: 0.9 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.9 }}
                className="bg-white rounded-3xl shadow-2xl p-6 md:p-8 max-w-sm w-full border border-slate-100 text-center"
              >
                <div className="w-14 h-14 bg-rose-50 rounded-2xl flex items-center justify-center mb-4 mx-auto">
                  <Trash2 className="h-7 w-7 text-rose-500" />
                </div>
                <h3 className="text-lg font-bold text-slate-800 mb-1">Delete Worksheet?</h3>
                <p className="text-slate-500 text-xs mb-6">
                  This worksheet will be removed from your past generations.
                </p>
                <div className="flex gap-2.5">
                  <button
                    onClick={() => setDeletingId(null)}
                    className="flex-1 px-4 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold rounded-xl text-sm transition-colors"
                  >
                    Cancel
                  </button>
                  <button
                    onClick={() => {
                      onDeleteWorksheet(deletingId);
                      setDeletingId(null);
                    }}
                    className="flex-1 px-4 py-2.5 bg-rose-600 hover:bg-rose-700 text-white font-bold rounded-xl text-sm shadow-md transition-colors"
                  >
                    Delete
                  </button>
                </div>
              </motion.div>
            </div>
          )}
        </AnimatePresence>

      </motion.div>
    </div>
  );
};
