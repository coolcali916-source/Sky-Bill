import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  BookOpen,
  FileSpreadsheet,
  Inbox,
  LayoutDashboard,
  LogOut,
  Menu,
  MessageSquare,
  PhoneCall,
  SlidersHorizontal,
  Users,
  X,
} from 'lucide-react';
import { BillingChatView, type ChatMessageItem } from './components/BillingChatView.tsx';
import { Dsm5CatalogView } from './components/Dsm5CatalogView.tsx';
import {
  ClinicianSignInScreen,
  type MicrosoftDeviceCodeState,
} from './components/GoogleSignInButton.tsx';
import { OverviewView } from './components/OverviewView.tsx';
import { PatientsReferralsView } from './components/PatientsReferralsView.tsx';
import { PdfPreviewModal } from './components/PdfPreviewModal.tsx';
import {
  RatesPortalSettingsView,
  type PortalSettingsSubTab,
} from './components/RatesPortalSettingsView.tsx';
import { ScheduleVetInboxView } from './components/ScheduleVetInboxView.tsx';
import { SuperbillBuilderView } from './components/SuperbillBuilderView.tsx';
import { VoiceSmsModal } from './components/VoiceSmsModal.tsx';
import { apiJson } from './lib/api.ts';
import {
  initAuthListener,
  setMicrosoftSession,
  signInWithGoogleAndGmail,
  signOutClinician,
  type ClinicianSessionUser,
} from './lib/firebaseAuth.ts';
import type {
  Appointment,
  Authorization,
  Claim,
  CommunicationLog,
  DashboardSummary,
  Dsm5CodeEntry,
  EmailSyncLog,
  GoogleVoiceAccount,
  Patient,
  ProviderSettings,
  RateSheetEntry,
} from './types/skybill.ts';

type NavTab = 'overview' | 'inbox' | 'patients' | 'superbills' | 'dsm5' | 'portal' | 'chat';

const NAV_ITEMS: Array<{ id: NavTab; label: string; icon: React.ComponentType<{ className?: string }> }> = [
  { id: 'overview', label: 'Dashboard', icon: LayoutDashboard },
  { id: 'inbox', label: 'ScheduleVet Inbox', icon: Inbox },
  { id: 'patients', label: 'Patients & Referrals', icon: Users },
  { id: 'superbills', label: 'Superbill Builder', icon: FileSpreadsheet },
  { id: 'dsm5', label: 'DSM-5 & Plans', icon: BookOpen },
  { id: 'chat', label: 'Billing Assistant', icon: MessageSquare },
  { id: 'portal', label: 'Rates, FTP & Voice', icon: SlidersHorizontal },
];

export default function App() {
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<ClinicianSessionUser | null>(null);
  const [hasGmailToken, setHasGmailToken] = useState(false);
  const [isSigningIn, setIsSigningIn] = useState(false);
  const [signingInProvider, setSigningInProvider] = useState<
    'google' | 'microsoft' | 'microsoft_code' | null
  >(null);
  const [authError, setAuthError] = useState<string | null>(null);
  const [deviceCodeInfo, setDeviceCodeInfo] = useState<MicrosoftDeviceCodeState | null>(null);
  const [authProviders, setAuthProviders] = useState<{
    google: boolean;
    microsoftConfigured: boolean;
    microsoftCallbackUrl?: string;
  }>({ google: true, microsoftConfigured: false });
  const msPopupWatcherRef = useRef<number | null>(null);
  const msDevicePollRef = useRef<number | null>(null);

  const [activeTab, setActiveTab] = useState<NavTab>('overview');
  const [portalSubTab, setPortalSubTab] = useState<PortalSettingsSubTab>('rates');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [chatMessages, setChatMessages] = useState<ChatMessageItem[]>([]);

  // Core SQLite-backed clinical billing state
  const [loadingData, setLoadingData] = useState(false);
  const [summary, setSummary] = useState<DashboardSummary | null>(null);
  const [settings, setSettings] = useState<ProviderSettings | null>(null);
  const [patients, setPatients] = useState<Patient[]>([]);
  const [authorizations, setAuthorizations] = useState<Authorization[]>([]);
  const [appointments, setAppointments] = useState<Appointment[]>([]);
  const [claims, setClaims] = useState<Claim[]>([]);
  const [rates, setRates] = useState<RateSheetEntry[]>([]);
  const [dsm5Codes, setDsm5Codes] = useState<Dsm5CodeEntry[]>([]);
  const [emailLogs, setEmailLogs] = useState<EmailSyncLog[]>([]);
  const [communications, setCommunications] = useState<CommunicationLog[]>([]);
  const [googleVoiceAccounts, setGoogleVoiceAccounts] = useState<GoogleVoiceAccount[]>([]);

  // Cross-view handoff state
  const [selectedClaimId, setSelectedClaimId] = useState<number | null>(null);
  const [draftSuperbillSeed, setDraftSuperbillSeed] = useState<{
    patientId: number;
    appointment?: Appointment;
    authorization?: Authorization;
  } | null>(null);

  // Modals & toast
  const [pdfModal, setPdfModal] = useState<{
    title: string;
    subtitle?: string;
    url: string;
    requiresAuth?: boolean;
    filename?: string;
  } | null>(null);

  const [voiceModal, setVoiceModal] = useState<{
    patientId: number;
    patientName: string;
    phoneNumber: string;
    appointmentId?: number | null;
    appointmentDate?: string;
    appointmentTime?: string;
  } | null>(null);

  const [toast, setToast] = useState<{ message: string; tone: 'success' | 'error' } | null>(null);

  const notify = useCallback((message: string, tone: 'success' | 'error' = 'success') => {
    setToast({ message, tone });
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 4500);
    return () => clearTimeout(t);
  }, [toast]);

  const refreshAllData = useCallback(async () => {
    setLoadingData(true);
    try {
      const [dash, pts, auths, appts, clms, rt, dsm5, logs, comms, gvAccounts] = await Promise.all([
        apiJson<{ summary: DashboardSummary; settings: ProviderSettings }>('/api/dashboard'),
        apiJson<Patient[]>('/api/patients'),
        apiJson<Authorization[]>('/api/authorizations'),
        apiJson<Appointment[]>('/api/appointments'),
        apiJson<Claim[]>('/api/claims'),
        apiJson<RateSheetEntry[]>('/api/rates'),
        apiJson<Dsm5CodeEntry[]>('/api/dsm5'),
        apiJson<EmailSyncLog[]>('/api/emails/logs'),
        apiJson<CommunicationLog[]>('/api/communications'),
        apiJson<GoogleVoiceAccount[]>('/api/google-voice/accounts'),
      ]);
      setSummary(dash.summary);
      setSettings(dash.settings);
      setPatients(pts);
      setAuthorizations(auths);
      setAppointments(appts);
      setClaims(clms);
      setRates(rt);
      setDsm5Codes(dsm5);
      setEmailLogs(logs);
      setCommunications(comms);
      setGoogleVoiceAccounts(gvAccounts);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to load billing records.', 'error');
    } finally {
      setLoadingData(false);
    }
  }, [notify]);

  useEffect(() => {
    const unsub = initAuthListener(
      (signedInUser, gmailAvailable) => {
        setUser(signedInUser);
        setHasGmailToken(gmailAvailable);
        setAuthReady(true);
      },
      () => {
        setUser(null);
        setHasGmailToken(false);
        setAuthReady(true);
      }
    );
    return () => unsub();
  }, []);

  useEffect(() => {
    if (user) {
      void refreshAllData();
    }
  }, [user, refreshAllData]);

  // Discover enabled auth providers & Microsoft callback URL
  useEffect(() => {
    let active = true;
    fetch('/api/auth/providers')
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (active && data) {
          setAuthProviders({
            google: Boolean(data.google),
            microsoftConfigured: Boolean(data.microsoftConfigured),
            microsoftCallbackUrl:
              typeof data.microsoftCallbackUrl === 'string' ? data.microsoftCallbackUrl : undefined,
          });
        }
      })
      .catch(() => {
        // Non-blocking metadata fetch
      });
    return () => {
      active = false;
    };
  }, []);

  // Listen for Microsoft OAuth sign-in popup completion
  useEffect(() => {
    const handleMessage = async (event: MessageEvent) => {
      const origin = event.origin || '';
      const isTrustedOrigin =
        origin === window.location.origin ||
        origin.endsWith('.run.app') ||
        origin.startsWith('http://localhost:') ||
        origin.startsWith('http://127.0.0.1:');
      if (!isTrustedOrigin) return;

      if (
        event.data?.type === 'MICROSOFT_SIGNIN_ERROR' &&
        typeof event.data.error === 'string'
      ) {
        if (msPopupWatcherRef.current !== null) {
          window.clearInterval(msPopupWatcherRef.current);
          msPopupWatcherRef.current = null;
        }
        setAuthError(event.data.error);
        notify(event.data.error, 'error');
        setIsSigningIn(false);
        setSigningInProvider(null);
        return;
      }

      if (
        event.data?.type === 'MICROSOFT_SIGNIN_CODE' &&
        typeof event.data.exchangeCode === 'string'
      ) {
        if (msPopupWatcherRef.current !== null) {
          window.clearInterval(msPopupWatcherRef.current);
          msPopupWatcherRef.current = null;
        }
        try {
          const res = await fetch('/api/auth/microsoft/exchange', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ exchangeCode: event.data.exchangeCode }),
          });
          const data = await res.json();
          if (!res.ok) {
            throw new Error(data?.error || 'Failed to complete Microsoft sign-in.');
          }
          const sessionUser = setMicrosoftSession(data.sessionToken, data.user);
          setUser(sessionUser);
          setHasGmailToken(false);
          setAuthError(null);
          notify(
            `Signed in with Microsoft (${sessionUser.email || sessionUser.displayName}).`,
            'success'
          );
        } catch (err: any) {
          const message = err?.message || 'Microsoft sign-in failed.';
          setAuthError(message);
          notify(message, 'error');
        } finally {
          setIsSigningIn(false);
          setSigningInProvider(null);
        }
      }
    };

    window.addEventListener('message', handleMessage);
    return () => {
      window.removeEventListener('message', handleMessage);
      if (msPopupWatcherRef.current !== null) {
        window.clearInterval(msPopupWatcherRef.current);
        msPopupWatcherRef.current = null;
      }
    };
  }, [notify]);

  const handleSignIn = async (forceConsent = false) => {
    setIsSigningIn(true);
    setSigningInProvider('google');
    setAuthError(null);
    try {
      const result = await signInWithGoogleAndGmail(forceConsent);
      setUser(result.user);
      setHasGmailToken(Boolean(result.gmailAccessToken));
      if (forceConsent && result.gmailAccessToken) {
        notify('Gmail read-only access connected for ScheduleVet sync.', 'success');
      }
    } catch (err: any) {
      const message =
        err?.code === 'auth/popup-closed-by-user'
          ? 'Sign-in window was closed before completing.'
          : err?.message || 'Google sign-in failed.';
      setAuthError(message);
      notify(message, 'error');
    } finally {
      setIsSigningIn(false);
      setSigningInProvider(null);
    }
  };

  const stopDevicePolling = useCallback(() => {
    if (msDevicePollRef.current !== null) {
      window.clearInterval(msDevicePollRef.current);
      msDevicePollRef.current = null;
    }
  }, []);

  useEffect(() => {
    return () => {
      stopDevicePolling();
    };
  }, [stopDevicePolling]);

  const handleMicrosoftSignIn = async (usePersonalOutlook = true) => {
    setIsSigningIn(true);
    setSigningInProvider('microsoft');
    setAuthError(null);
    try {
      const originParam = encodeURIComponent(window.location.origin);
      const accountTypeParam = usePersonalOutlook ? '&accountType=personal' : '';
      const res = await fetch(`/api/auth/microsoft/url?origin=${originParam}${accountTypeParam}`);
      const data = await res.json();
      if (!res.ok || !data?.url) {
        throw new Error(
          data?.error ||
            'Microsoft Sign-In requires MICROSOFT_CLIENT_ID and MICROSOFT_CLIENT_SECRET in Settings > Secrets.'
        );
      }

      const popup = window.open(
        data.url,
        'skybill_microsoft_signin',
        'width=600,height=720,scrollbars=yes,resizable=yes'
      );
      if (!popup) {
        throw new Error('Popup was blocked by your browser. Please allow popups and try again.');
      }

      if (msPopupWatcherRef.current !== null) {
        window.clearInterval(msPopupWatcherRef.current);
      }
      msPopupWatcherRef.current = window.setInterval(() => {
        if (popup.closed) {
          if (msPopupWatcherRef.current !== null) {
            window.clearInterval(msPopupWatcherRef.current);
            msPopupWatcherRef.current = null;
          }
          setIsSigningIn(false);
          setSigningInProvider(null);
        }
      }, 500);
    } catch (err: any) {
      const message = err?.message || 'Microsoft sign-in failed.';
      setAuthError(message);
      notify(message, 'error');
      setIsSigningIn(false);
      setSigningInProvider(null);
    }
  };

  const handleCancelMicrosoftDeviceCode = () => {
    stopDevicePolling();
    setDeviceCodeInfo(null);
    setIsSigningIn(false);
    setSigningInProvider(null);
  };

  const handleStartMicrosoftDeviceCode = async (usePersonalOutlook = true) => {
    stopDevicePolling();
    setIsSigningIn(true);
    setSigningInProvider('microsoft_code');
    setAuthError(null);
    try {
      const res = await fetch('/api/auth/microsoft/device-code', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          accountType: usePersonalOutlook ? 'personal' : 'tenant',
        }),
      });
      const data = await res.json();
      if (!res.ok || !data?.pollId || !data?.userCode) {
        throw new Error(data?.error || 'Failed to generate Microsoft sign-in code.');
      }

      const info: MicrosoftDeviceCodeState = {
        pollId: data.pollId,
        userCode: data.userCode,
        verificationUri: data.verificationUri || 'https://microsoft.com/devicelogin',
      };
      setDeviceCodeInfo(info);

      const pollMs = Math.max(3000, Number(data.interval || 5) * 1000);
      msDevicePollRef.current = window.setInterval(async () => {
        try {
          const pollRes = await fetch('/api/auth/microsoft/device-poll', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ pollId: info.pollId }),
          });
          const pollData = await pollRes.json();
          if (pollData?.status === 'pending') {
            return;
          }
          stopDevicePolling();
          if (pollRes.ok && pollData?.status === 'authenticated' && pollData?.sessionToken) {
            const sessionUser = setMicrosoftSession(pollData.sessionToken, pollData.user);
            setDeviceCodeInfo(null);
            setUser(sessionUser);
            setHasGmailToken(false);
            setAuthError(null);
            setIsSigningIn(false);
            setSigningInProvider(null);
            notify(
              `Signed in with Microsoft (${sessionUser.email || sessionUser.displayName}).`,
              'success'
            );
            return;
          }
          const errMsg = pollData?.error || 'Microsoft sign-in code expired or was declined.';
          setDeviceCodeInfo(null);
          setAuthError(errMsg);
          notify(errMsg, 'error');
          setIsSigningIn(false);
          setSigningInProvider(null);
        } catch {
          // Transient poll network error; retry on next tick
        }
      }, pollMs);
    } catch (err: any) {
      const message = err?.message || 'Failed to start Microsoft Device Code sign-in.';
      setAuthError(message);
      notify(message, 'error');
      setIsSigningIn(false);
      setSigningInProvider(null);
    }
  };

  const handleSignOut = async () => {
    stopDevicePolling();
    setDeviceCodeInfo(null);
    await signOutClinician();
    setUser(null);
    setHasGmailToken(false);
    setGoogleVoiceAccounts([]);
  };

  const openPortalSubTab = useCallback((target: PortalSettingsSubTab) => {
    setPortalSubTab(target);
    setActiveTab('portal');
  }, []);

  const handleStartSuperbillFromAppointment = (appt: Appointment) => {
    const auth = authorizations.find((a) => a.id === appt.authorizationId) ||
      authorizations.find((a) => a.patientId === appt.patientId);
    setSelectedClaimId(null);
    setDraftSuperbillSeed({ patientId: appt.patientId, appointment: appt, authorization: auth });
    setActiveTab('superbills');
  };

  const handleStartSuperbillForPatient = (patient: Patient, auth?: Authorization) => {
    setSelectedClaimId(null);
    setDraftSuperbillSeed({ patientId: patient.id, authorization: auth });
    setActiveTab('superbills');
  };

  const handleOpenClaim = (claimId: number) => {
    setDraftSuperbillSeed(null);
    setSelectedClaimId(claimId);
    setActiveTab('superbills');
  };

  if (!authReady) {
    return (
      <div className="min-h-screen bg-[#F8FAFC] flex items-center justify-center text-sm text-slate-500">
        Loading SkyBill...
      </div>
    );
  }

  if (!user) {
    return (
      <ClinicianSignInScreen
        onSignInGoogle={() => void handleSignIn(false)}
        onSignInMicrosoft={(usePersonal) => void handleMicrosoftSignIn(usePersonal)}
        onStartMicrosoftDeviceCode={(usePersonal) => void handleStartMicrosoftDeviceCode(usePersonal)}
        onCancelMicrosoftDeviceCode={handleCancelMicrosoftDeviceCode}
        deviceCodeInfo={deviceCodeInfo}
        isSigningIn={isSigningIn}
        signingInProvider={signingInProvider}
        microsoftConfigured={authProviders.microsoftConfigured}
        microsoftCallbackUrl={authProviders.microsoftCallbackUrl}
        error={authError}
      />
    );
  }

  const currentNavLabel = NAV_ITEMS.find((n) => n.id === activeTab)?.label || 'Dashboard';

  return (
    <div className="min-h-screen bg-[#F8FAFC] flex">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:flex-col lg:w-60 bg-[#0F172A] text-slate-200 shrink-0 border-r border-slate-800">
        <div className="h-16 px-6 flex items-center border-b border-slate-800">
          <span className="font-display text-lg font-bold tracking-tight text-white whitespace-nowrap">
            SkyBill
          </span>
        </div>

        <nav className="flex-1 px-3 py-5 space-y-1">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`w-full flex items-center gap-2.5 px-3 py-2.5 text-sm font-medium rounded-md transition-colors whitespace-nowrap ${
                  isActive
                    ? 'bg-[#1E293B] text-white'
                    : 'text-slate-300 hover:bg-slate-800/60 hover:text-white'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0 text-sky-400" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-slate-800 space-y-3 text-xs">
          <div>
            <div className="font-medium text-white truncate">
              {settings?.renderingProviderName || 'Dr. Jason Smith, PsyD'}
            </div>
            <div className="text-slate-400 truncate mt-0.5">
              {user.email || user.displayName}
            </div>
            <div className="text-[11px] text-sky-300/90 mt-0.5">
              {user.provider === 'microsoft' ? 'Microsoft Account' : 'Google Account'}
            </div>
            <div className="font-mono text-slate-400 tabular-nums mt-1">
              NPI {settings?.npi || '1689363368'}
            </div>
          </div>
          <button
            type="button"
            onClick={() => openPortalSubTab('voice')}
            className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-medium text-sky-200 bg-slate-800/90 border border-slate-700 rounded hover:bg-slate-800 transition-colors"
          >
            <PhoneCall className="w-3.5 h-3.5 text-sky-400" />
            {googleVoiceAccounts.length > 0
              ? `Google Voice (${googleVoiceAccounts.length})`
              : 'Connect Google Voice'}
          </button>
          <button
            type="button"
            onClick={() => void handleSignOut()}
            className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-200 bg-slate-800 rounded hover:bg-slate-700 transition-colors"
          >
            <LogOut className="w-3.5 h-3.5" />
            Sign Out
          </button>
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-40 lg:hidden flex">
          <div className="w-64 bg-[#0F172A] text-slate-200 flex flex-col">
            <div className="h-14 px-5 flex items-center justify-between border-b border-slate-800">
              <span className="font-display text-base font-bold text-white">SkyBill</span>
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                className="p-1 text-slate-300"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <nav className="flex-1 p-3 space-y-1">
              {NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                const isActive = activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setActiveTab(item.id);
                      setMobileMenuOpen(false);
                    }}
                    className={`w-full flex items-center gap-2.5 px-3 py-2.5 text-sm font-medium rounded-md ${
                      isActive ? 'bg-[#1E293B] text-white' : 'text-slate-300'
                    }`}
                  >
                    <Icon className="w-4 h-4 text-sky-400" />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </nav>
            <div className="p-4 border-t border-slate-800">
              <button
                type="button"
                onClick={() => void handleSignOut()}
                className="w-full px-3 py-2 text-xs font-medium text-slate-200 bg-slate-800 rounded"
              >
                Sign Out
              </button>
            </div>
          </div>
          <div
            className="flex-1 bg-slate-900/50"
            onClick={() => setMobileMenuOpen(false)}
          />
        </div>
      )}

      {/* Main Content Column */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Clean 3-Zone Top Header */}
        <header className="h-16 bg-white border-b border-slate-200 px-6 flex items-center justify-between gap-6 sticky top-0 z-30">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open menu"
              className="lg:hidden p-1.5 text-slate-600 hover:text-slate-900 rounded"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="text-sm text-slate-500 truncate">
              <span>SkyBill</span>
              <span className="mx-2 text-slate-300">/</span>
              <span className="font-semibold text-slate-900">{currentNavLabel}</span>
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={() => {
                if (patients[0]) {
                  handleStartSuperbillForPatient(patients[0]);
                } else {
                  setActiveTab('superbills');
                }
              }}
              className="px-4 py-2 text-xs font-medium text-white bg-[#0369A1] rounded hover:bg-[#075985] transition-colors whitespace-nowrap shrink-0"
            >
              New Superbill
            </button>
          </div>
        </header>

        {/* Feedback Toast */}
        {toast && (
          <div
            role="status"
            className={`mx-6 mt-4 px-4 py-2.5 rounded border text-xs font-medium flex items-center justify-between ${
              toast.tone === 'error'
                ? 'bg-red-50 border-red-200 text-red-800'
                : 'bg-emerald-50 border-emerald-200 text-emerald-800'
            }`}
          >
            <span>{toast.message}</span>
            <button
              type="button"
              onClick={() => setToast(null)}
              className="ml-4 opacity-70 hover:opacity-100"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* Active View Canvas */}
        <main className="flex-1 p-6 max-w-[1320px] w-full mx-auto">
          {loadingData && !summary ? (
            <div className="bg-white border border-slate-200 rounded-lg p-8 text-sm text-slate-500">
              Loading clinical billing workspace...
            </div>
          ) : (
            <>
              {activeTab === 'overview' && (
                <OverviewView
                  summary={summary}
                  settings={settings}
                  appointments={appointments}
                  claims={claims}
                  patients={patients}
                  authorizations={authorizations}
                  rates={rates}
                  dsm5Codes={dsm5Codes}
                  onNavigate={setActiveTab}
                  onStartSuperbillFromAppointment={handleStartSuperbillFromAppointment}
                  onStartSuperbillForPatient={handleStartSuperbillForPatient}
                  onOpenClaim={handleOpenClaim}
                  onPreviewPdf={setPdfModal}
                  onOpenVoiceSms={setVoiceModal}
                  onOpenShareFileSettings={() => openPortalSubTab('sharefile')}
                  onRefreshAll={refreshAllData}
                  onNotify={notify}
                />
              )}

              {activeTab === 'inbox' && (
                <ScheduleVetInboxView
                  authProvider={user.provider}
                  hasGmailToken={hasGmailToken}
                  onReconnectGmail={() => handleSignIn(true)}
                  appointments={appointments}
                  patients={patients}
                  emailLogs={emailLogs}
                  onRefreshAll={refreshAllData}
                  onStartSuperbillFromAppointment={handleStartSuperbillFromAppointment}
                  onPreviewPdf={setPdfModal}
                  onOpenVoiceSms={setVoiceModal}
                  onNotify={notify}
                />
              )}

              {activeTab === 'patients' && (
                <PatientsReferralsView
                  patients={patients}
                  authorizations={authorizations}
                  onRefreshAll={refreshAllData}
                  onStartSuperbillForPatient={handleStartSuperbillForPatient}
                  onPreviewPdf={setPdfModal}
                  onOpenVoiceSms={setVoiceModal}
                  onNotify={notify}
                />
              )}

              {activeTab === 'superbills' && (
                <SuperbillBuilderView
                  claims={claims}
                  patients={patients}
                  authorizations={authorizations}
                  rates={rates}
                  dsm5Codes={dsm5Codes}
                  settings={settings}
                  initialClaimId={selectedClaimId}
                  draftSeed={draftSuperbillSeed}
                  onClearDraftSeed={() => setDraftSuperbillSeed(null)}
                  onRefreshAll={refreshAllData}
                  onPreviewPdf={setPdfModal}
                  onOpenShareFileSettings={() => openPortalSubTab('sharefile')}
                  onNotify={notify}
                />
              )}

              {activeTab === 'dsm5' && (
                <Dsm5CatalogView
                  dsm5Codes={dsm5Codes}
                  claims={claims}
                  onOpenClaim={handleOpenClaim}
                  onRefreshAll={refreshAllData}
                  onNotify={notify}
                />
              )}

              {activeTab === 'chat' && (
                <BillingChatView
                  messages={chatMessages}
                  onChangeMessages={setChatMessages}
                  onNotify={notify}
                />
              )}

              {activeTab === 'portal' && (
                <RatesPortalSettingsView
                  rates={rates}
                  claims={claims}
                  communications={communications}
                  googleVoiceAccounts={googleVoiceAccounts}
                  settings={settings}
                  userEmail={user.email || ''}
                  initialSubTab={portalSubTab}
                  onRefreshAll={refreshAllData}
                  onPreviewPdf={setPdfModal}
                  onNotify={notify}
                />
              )}
            </>
          )}
        </main>
      </div>

      {/* In-App PDF Viewer Modal */}
      {pdfModal && (
        <PdfPreviewModal
          title={pdfModal.title}
          subtitle={pdfModal.subtitle}
          sourceUrl={pdfModal.url}
          requiresAuth={pdfModal.requiresAuth}
          downloadFilename={pdfModal.filename}
          onClose={() => setPdfModal(null)}
        />
      )}

      {/* Google Voice Call & SMS Reminder Modal */}
      {voiceModal && (
        <VoiceSmsModal
          patientId={voiceModal.patientId}
          patientName={voiceModal.patientName}
          phoneNumber={voiceModal.phoneNumber}
          appointmentId={voiceModal.appointmentId}
          appointmentDate={voiceModal.appointmentDate}
          appointmentTime={voiceModal.appointmentTime}
          providerPhone={settings?.phone || '463-666-0887'}
          voiceAccounts={googleVoiceAccounts}
          onOpenVoiceSettings={() => {
            setVoiceModal(null);
            openPortalSubTab('voice');
          }}
          onClose={() => setVoiceModal(null)}
          onLogged={async () => {
            notify(`Logged Google Voice outreach for ${voiceModal.patientName}.`, 'success');
            await refreshAllData();
          }}
        />
      )}
    </div>
  );
}
