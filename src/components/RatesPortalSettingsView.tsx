import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  CloudUpload,
  Copy,
  Database,
  ExternalLink,
  FileText,
  Folder,
  FolderOpen,
  Globe,
  Link2,
  MessageSquare,
  PhoneCall,
  Plus,
  RefreshCw,
  Save,
  Shield,
  Star,
  Trash2,
  XCircle,
} from 'lucide-react';
import { apiDownloadFile, apiJson } from '../lib/api.ts';
import { linkGoogleAccountForVoice } from '../lib/firebaseAuth.ts';
import type {
  Claim,
  CommunicationLog,
  GoogleVoiceAccount,
  ProviderSettings,
  RateSheetEntry,
} from '../types/skybill.ts';

export type PortalSettingsSubTab = 'rates' | 'sharefile' | 'portal' | 'voice' | 'settings';

interface ShareFileStatusResponse {
  host: string;
  port: number;
  security: string;
  defaultUsername: string;
  primaryUsername: string;
  alternateUsername: string;
  defaultFolder: string;
  passwordConfiguredInSecrets: boolean;
}

interface ShareFileFolderItem {
  name: string;
  path: string;
  isDirectory: boolean;
  size: number;
  modifiedAt: string;
}

interface SecretCheckResult {
  id: string;
  name: string;
  envVars: string[];
  configured: boolean;
  status: 'pass' | 'warn' | 'fail' | 'missing';
  detail: string;
}

interface RatesPortalSettingsViewProps {
  rates: RateSheetEntry[];
  claims: Claim[];
  communications: CommunicationLog[];
  googleVoiceAccounts: GoogleVoiceAccount[];
  settings: ProviderSettings | null;
  userEmail?: string;
  initialSubTab?: PortalSettingsSubTab;
  onRefreshAll: () => Promise<void>;
  onPreviewPdf: (opts: { title: string; subtitle?: string; url: string; requiresAuth?: boolean; filename?: string }) => void;
  onNotify: (msg: string, tone?: 'success' | 'error') => void;
}

export function RatesPortalSettingsView({
  rates,
  claims,
  communications,
  googleVoiceAccounts,
  settings,
  userEmail,
  initialSubTab = 'rates',
  onRefreshAll,
  onPreviewPdf,
  onNotify,
}: RatesPortalSettingsViewProps) {
  const [subTab, setSubTab] = useState<PortalSettingsSubTab>(initialSubTab);
  const [rateSearch, setRateSearch] = useState('');

  // ShareFile Implicit FTPS (Port 990) state (session password stays in memory only, never persisted)
  const [sharefileConfig, setSharefileConfig] = useState<ShareFileStatusResponse | null>(null);
  const [sfUsername, setSfUsername] = useState(settings?.sharefileUsername || 'u56f28bf6f');
  const [sfFolder, setSfFolder] = useState(settings?.sharefileFolder || '/');
  const [sfSessionPassword, setSfSessionPassword] = useState('');
  const [sfTesting, setSfTesting] = useState(false);
  const [sfSavingPrefs, setSfSavingPrefs] = useState(false);
  const [sfConnectedInfo, setSfConnectedInfo] = useState<{
    usernameUsed: string;
    currentFolder: string;
    items: ShareFileFolderItem[];
    checkedAt: string;
  } | null>(null);
  const [sfUploadingClaimId, setSfUploadingClaimId] = useState<number | null>(null);
  const [sfBatchUploading, setSfBatchUploading] = useState(false);

  // Connected Google Voice Accounts state
  const [gvConnectLabel, setGvConnectLabel] = useState('Clinic Google Voice');
  const [gvConnectPhone, setGvConnectPhone] = useState(settings?.googleVoiceNumber || settings?.phone || '463-666-0887');
  const [gvLinkingGoogle, setGvLinkingGoogle] = useState(false);
  const [gvManualEmail, setGvManualEmail] = useState('');
  const [gvManualLabel, setGvManualLabel] = useState('Secondary Voice Line');
  const [gvManualPhone, setGvManualPhone] = useState('');
  const [gvManualDefault, setGvManualDefault] = useState(false);
  const [gvSavingManual, setGvSavingManual] = useState(false);
  const [gvBusyId, setGvBusyId] = useState<number | null>(null);

  // Portal live reachability & runtime-only session credential helper (never persisted in source or DB)
  const [portalCheck, setPortalCheck] = useState<{
    reachable: boolean;
    statusCode: number;
    credentialsConfiguredInSecrets: boolean;
    checkedAt: string;
    error?: string;
  } | null>(null);
  const [checkingPortal, setCheckingPortal] = useState(false);
  const [runtimePortalUser, setRuntimePortalUser] = useState(
    settings?.email || 'psychologistdr.jasonsmith@outlook.com'
  );
  const [copiedUser, setCopiedUser] = useState(false);

  // Settings form
  const [form, setForm] = useState<Partial<ProviderSettings>>(settings || {});
  const [savingSettings, setSavingSettings] = useState(false);

  // Live Server Secrets Verification
  const [verifyingSecrets, setVerifyingSecrets] = useState(false);
  const [secretVerification, setSecretVerification] = useState<{
    checkedAt: string;
    appUrlConfigured: boolean;
    checks: SecretCheckResult[];
  } | null>(null);

  useEffect(() => {
    setSubTab(initialSubTab);
  }, [initialSubTab]);

  useEffect(() => {
    if (settings) {
      setForm(settings);
      if (settings.email) setRuntimePortalUser(settings.email);
      if (settings.sharefileUsername) setSfUsername(settings.sharefileUsername);
      if (settings.sharefileFolder) setSfFolder(settings.sharefileFolder);
      if (settings.googleVoiceNumber || settings.phone) {
        setGvConnectPhone(settings.googleVoiceNumber || settings.phone);
      }
    }
  }, [settings]);

  useEffect(() => {
    let active = true;
    apiJson<ShareFileStatusResponse>('/api/sharefile/status')
      .then((res) => {
        if (!active) return;
        setSharefileConfig(res);
        setSfUsername(res.defaultUsername);
        setSfFolder(res.defaultFolder);
      })
      .catch(() => {
        // non-blocking
      });
    return () => {
      active = false;
    };
  }, []);

  const handleTestShareFile = async (targetFolder?: string, savePrefs = false) => {
    const folderToUse = targetFolder ?? sfFolder;
    setSfTesting(true);
    try {
      const res = await apiJson<{
        connected: boolean;
        usernameUsed: string;
        currentFolder: string;
        items: ShareFileFolderItem[];
        checkedAt: string;
        config?: ShareFileStatusResponse;
      }>('/api/sharefile/test', {
        method: 'POST',
        body: JSON.stringify({
          username: sfUsername,
          password: sfSessionPassword.trim() || undefined,
          folder: folderToUse,
          savePreferences: savePrefs,
        }),
      });
      setSfFolder(res.currentFolder);
      setSfConnectedInfo({
        usernameUsed: res.usernameUsed,
        currentFolder: res.currentFolder,
        items: res.items,
        checkedAt: res.checkedAt,
      });
      if (res.config) setSharefileConfig(res.config);
      if (savePrefs) {
        await onRefreshAll();
      }
      onNotify(
        `Connected to pgmbilling.sharefileftp.com (Port 990) as ${res.usernameUsed} · Folder ${res.currentFolder}.`,
        'success'
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'ShareFile FTP connection failed.', 'error');
    } finally {
      setSfTesting(false);
    }
  };

  const handleSaveShareFilePreferences = async () => {
    setSfSavingPrefs(true);
    try {
      await apiJson('/api/settings', {
        method: 'PUT',
        body: JSON.stringify({
          sharefileUsername: sfUsername.trim() || 'u56f28bf6f',
          sharefileFolder: sfFolder.trim() || '/',
        }),
      });
      const updatedCfg = await apiJson<ShareFileStatusResponse>('/api/sharefile/status');
      setSharefileConfig(updatedCfg);
      await onRefreshAll();
      onNotify('Saved ShareFile FTP username and target folder to SQLite.', 'success');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to save ShareFile settings.', 'error');
    } finally {
      setSfSavingPrefs(false);
    }
  };

  const handleVerifySecrets = async () => {
    setVerifyingSecrets(true);
    try {
      const result = await apiJson<{
        checkedAt: string;
        appUrlConfigured: boolean;
        checks: SecretCheckResult[];
      }>('/api/diagnostics/verify-secrets', { method: 'POST' });
      setSecretVerification(result);
      const passedCount = result.checks.filter((c) => c.status === 'pass').length;
      const failedCount = result.checks.filter((c) => c.status === 'fail').length;
      onNotify(
        failedCount > 0
          ? `Secrets verification finished: ${passedCount}/${result.checks.length} passed, ${failedCount} failed.`
          : `Secrets verification complete: ${passedCount}/${result.checks.length} verified live.`,
        failedCount > 0 ? 'error' : 'success'
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to verify server secrets.', 'error');
    } finally {
      setVerifyingSecrets(false);
    }
  };

  const handleUploadSingleClaimShareFile = async (claim: Claim) => {
    setSfUploadingClaimId(claim.id);
    try {
      const res = await apiJson<{
        claim: Claim;
        upload: { remotePath: string; bytesUploaded: number };
      }>(`/api/sharefile/claims/${claim.id}/upload`, {
        method: 'POST',
        body: JSON.stringify({
          username: sfUsername,
          password: sfSessionPassword.trim() || undefined,
          folder: sfFolder,
        }),
      });
      await onRefreshAll();
      onNotify(
        `Uploaded ${claim.claimNumber} (${Math.round(res.upload.bytesUploaded / 1024)} KB) to ShareFile ${res.upload.remotePath}.`,
        'success'
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to upload claim to ShareFile.', 'error');
    } finally {
      setSfUploadingClaimId(null);
    }
  };

  const handleUploadAllCompletedShareFile = async () => {
    setSfBatchUploading(true);
    try {
      const res = await apiJson<{
        uploadedCount: number;
        failedCount: number;
        message?: string;
        results: Array<{ claimNumber: string; ok: boolean; error?: string }>;
      }>('/api/sharefile/claims/upload-completed', {
        method: 'POST',
        body: JSON.stringify({
          username: sfUsername,
          password: sfSessionPassword.trim() || undefined,
          folder: sfFolder,
        }),
      });
      await onRefreshAll();
      if (res.uploadedCount === 0 && res.failedCount === 0) {
        onNotify(res.message || 'All completed claims are already uploaded to ShareFile.', 'success');
      } else if (res.failedCount === 0) {
        onNotify(
          `Uploaded ${res.uploadedCount} completed claim PDF(s) to ShareFile (${sfFolder || '/'}).`,
          'success'
        );
      } else {
        const firstErr = res.results.find((r) => !r.ok)?.error || '';
        onNotify(
          `Uploaded ${res.uploadedCount}, failed ${res.failedCount}.${firstErr ? ` ${firstErr}` : ''}`,
          'error'
        );
      }
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Batch ShareFile upload failed.', 'error');
    } finally {
      setSfBatchUploading(false);
    }
  };

  const handleConnectGoogleVoiceViaGoogle = async () => {
    setGvLinkingGoogle(true);
    try {
      const linked = await linkGoogleAccountForVoice();
      await apiJson<GoogleVoiceAccount>('/api/google-voice/accounts', {
        method: 'POST',
        body: JSON.stringify({
          accountEmail: linked.email,
          accountLabel: gvConnectLabel.trim() || linked.displayName || linked.email,
          phoneNumber: gvConnectPhone.trim(),
          googleUid: linked.googleUid,
          verifiedViaGoogle: true,
          setDefault: googleVoiceAccounts.length === 0,
        }),
      });
      await onRefreshAll();
      onNotify(`Connected Google Voice account ${linked.email}.`, 'success');
    } catch (err: any) {
      const message =
        err?.code === 'auth/popup-closed-by-user'
          ? 'Google account selection window was closed before completing.'
          : err?.message || 'Could not connect Google Voice account.';
      onNotify(message, 'error');
    } finally {
      setGvLinkingGoogle(false);
    }
  };

  const handleAddManualGoogleVoice = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!gvManualEmail.trim()) {
      onNotify('Enter the Google account email associated with Google Voice.', 'error');
      return;
    }
    setGvSavingManual(true);
    try {
      const created = await apiJson<GoogleVoiceAccount>('/api/google-voice/accounts', {
        method: 'POST',
        body: JSON.stringify({
          accountEmail: gvManualEmail.trim(),
          accountLabel: gvManualLabel.trim() || gvManualEmail.trim(),
          phoneNumber: gvManualPhone.trim(),
          verifiedViaGoogle: false,
          setDefault: gvManualDefault || googleVoiceAccounts.length === 0,
        }),
      });
      setGvManualEmail('');
      setGvManualPhone('');
      setGvManualDefault(false);
      await onRefreshAll();
      onNotify(`Linked Google Voice account ${created.accountEmail}.`, 'success');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to link Google Voice account.', 'error');
    } finally {
      setGvSavingManual(false);
    }
  };

  const handleSetDefaultVoiceAccount = async (id: number) => {
    setGvBusyId(id);
    try {
      await apiJson(`/api/google-voice/accounts/${id}/default`, { method: 'PATCH' });
      await onRefreshAll();
      onNotify('Updated default Google Voice account.', 'success');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to update default account.', 'error');
    } finally {
      setGvBusyId(null);
    }
  };

  const handleDeleteVoiceAccount = async (acc: GoogleVoiceAccount) => {
    setGvBusyId(acc.id);
    try {
      await apiJson(`/api/google-voice/accounts/${acc.id}`, { method: 'DELETE' });
      await onRefreshAll();
      onNotify(`Disconnected Google Voice account ${acc.accountEmail}.`, 'success');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to disconnect account.', 'error');
    } finally {
      setGvBusyId(null);
    }
  };

  const handleCheckPortal = async () => {
    setCheckingPortal(true);
    try {
      const res = await apiJson<typeof portalCheck>('/api/portal/check-connection', {
        method: 'POST',
      });
      setPortalCheck(res);
      onNotify(
        res?.reachable
          ? 'portal.skytherapist.io responded and is reachable.'
          : 'Could not reach portal.skytherapist.io directly from server.',
        res?.reachable ? 'success' : 'error'
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Portal check failed.', 'error');
    } finally {
      setCheckingPortal(false);
    }
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingSettings(true);
    try {
      await apiJson('/api/settings', {
        method: 'PUT',
        body: JSON.stringify(form),
      });
      await onRefreshAll();
      onNotify('Practice profile and rate settings saved to SQLite.', 'success');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to save settings.', 'error');
    } finally {
      setSavingSettings(false);
    }
  };

  const handleExportSqliteBackup = async () => {
    try {
      await apiDownloadFile(
        '/api/database/export',
        `skybill-sqlite-backup-${new Date().toISOString().slice(0, 10)}.json`
      );
      onNotify('Exported complete SQLite database backup (JSON).', 'success');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Backup export failed.', 'error');
    }
  };

  const filteredRates = rates.filter((r) => {
    const q = rateSearch.trim().toLowerCase();
    if (!q) return true;
    return r.cptCode.toLowerCase().includes(q) || r.description.toLowerCase().includes(q);
  });

  const medMgmtRates = filteredRates.filter((r) => r.category === 'med_mgmt');
  const therapyRates = filteredRates.filter((r) => r.category === 'therapy');

  const completedClaims = claims.filter(
    (c) => c.status === 'ready' || c.status === 'submitted' || c.status === 'paid'
  );
  const pendingShareFileClaims = completedClaims.filter(
    (c) => c.sharefileUploadStatus !== 'uploaded'
  );

  const parentFolder =
    sfFolder && sfFolder !== '/'
      ? sfFolder.split('/').slice(0, -1).join('/') || '/'
      : null;

  return (
    <div className="space-y-6">
      {/* Segmented Sub-navigation */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-lg font-bold text-slate-900">
            Rates, ShareFile FTP, Portal & Google Voice
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Sept 2026 TRICARE rates, ShareFile Implicit FTPS (Port 990) claim uploads, portal sync, and connected Google Voice accounts.
          </p>
        </div>

        <div className="inline-flex flex-wrap items-center gap-1 p-1 bg-slate-200/70 rounded-md self-start lg:self-auto">
          {(
            [
              ['rates', 'Sept 2026 Rates'],
              ['sharefile', 'ShareFile FTP'],
              ['portal', 'SkyTherapist Portal'],
              ['voice', `Google Voice (${googleVoiceAccounts.length})`],
              ['settings', 'Practice & Backup'],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setSubTab(key)}
              className={`px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap ${
                subTab === key
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {/* TAB 1: September 2026 TRICARE Rate Sheet */}
      {subTab === 'rates' && (
        <div className="space-y-6">
          <div className="bg-white border border-slate-200 rounded-lg p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <h2 className="font-display text-base font-semibold text-slate-900">
                TRICARE Therapy Flat Rate — $65.00 / hour
              </h2>
              <p className="text-xs text-slate-600 mt-0.5">
                45-minute clinical session with 15 minutes allocated to complete documentation · Effective September 2026.
              </p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() =>
                  onPreviewPdf({
                    title: 'September 2026 TRICARE Rate Sheet',
                    subtitle: 'SkyTherapist Med Management (60% CMS) & Therapy ($65/hr)',
                    url: '/assets/aistudio/TRICARE_RATE_SHEET_e4a473de.pdf',
                    filename: 'TRICARE_RATE_SHEET_e4a473de.pdf',
                  })
                }
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded hover:bg-slate-50 whitespace-nowrap"
              >
                <FileText className="w-3.5 h-3.5 text-[#0369A1]" />
                View Original Rate Sheet PDF
              </button>
              <a
                href="https://www.cms.gov/medicare/physician-fee-schedule/search"
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-[#0369A1] bg-white border border-slate-300 rounded hover:bg-slate-50 whitespace-nowrap"
              >
                CMS Fee Lookup
                <ExternalLink className="w-3 h-3" />
              </a>
            </div>
          </div>

          <section className="bg-white border border-slate-200 rounded-lg overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h3 className="font-display text-sm font-semibold text-slate-900">
                  TRICARE Med Management Rate Sheet — National Average (60% Provider Payout)
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Provider receives 60% of the listed CMS Non-Facility Service Fee.
                </p>
              </div>
              <input
                type="text"
                value={rateSearch}
                onChange={(e) => setRateSearch(e.target.value)}
                placeholder="Filter CPT code or service..."
                className="px-3 py-1.5 text-xs border border-slate-300 rounded w-60"
              />
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-slate-500">
                    <th className="py-2.5 px-6">HCPCS / CPT</th>
                    <th className="py-2.5 px-4">Service Description</th>
                    <th className="py-2.5 px-4 text-right">CMS Non-Facility Fee</th>
                    <th className="py-2.5 px-4 text-right">Payout %</th>
                    <th className="py-2.5 px-6 text-right">Provider Payout</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {medMgmtRates.map((r) => (
                    <tr key={r.cptCode} className="hover:bg-slate-50/70">
                      <td className="py-2.5 px-6 font-mono font-semibold text-slate-900">
                        {r.cptCode}
                      </td>
                      <td className="py-2.5 px-4 text-slate-700">{r.description}</td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-800">
                        ${r.cmsNonFacilityFee.toFixed(2)}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-500">
                        {r.payoutPercent.toFixed(0)}%
                      </td>
                      <td className="py-2.5 px-6 text-right font-mono font-semibold tabular-nums text-emerald-700">
                        ${r.providerPayout.toFixed(2)}
                      </td>
                    </tr>
                  ))}
                  {therapyRates.map((r) => (
                    <tr key={r.cptCode} className="bg-sky-50/30 hover:bg-sky-50/60">
                      <td className="py-2.5 px-6 font-mono font-semibold text-[#0369A1]">
                        {r.cptCode}
                      </td>
                      <td className="py-2.5 px-4 text-slate-700">{r.description}</td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-800">
                        ${r.cmsNonFacilityFee.toFixed(2)}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-500">
                        Flat
                      </td>
                      <td className="py-2.5 px-6 text-right font-mono font-semibold tabular-nums text-emerald-700">
                        ${r.providerPayout.toFixed(2)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      )}

      {/* TAB 2: ShareFile Implicit FTPS (Port 990) Upload for Completed Claims */}
      {subTab === 'sharefile' && (
        <div className="space-y-6">
          <section className="bg-white border border-slate-200 rounded-lg p-6 space-y-5">
            <div className="flex flex-col md:flex-row md:items-start justify-between gap-4">
              <div>
                <h2 className="font-display text-base font-semibold text-slate-900 flex items-center gap-2">
                  <CloudUpload className="w-4 h-4 text-[#0369A1]" />
                  ShareFile Implicit FTPS Upload (Port 990)
                </h2>
                <p className="text-xs text-slate-600 mt-1">
                  Uploads flattened, print-ready Tricare West Claim Superbill PDFs directly over Implicit SSL/TLS (Port 990) to{' '}
                  <span className="font-mono font-medium text-slate-800">
                    {sharefileConfig?.host || 'pgmbilling.sharefileftp.com'}
                  </span>
                  .
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  disabled={sfSavingPrefs}
                  onClick={() => void handleSaveShareFilePreferences()}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded hover:bg-slate-50 whitespace-nowrap"
                >
                  <Save className="w-3.5 h-3.5" />
                  {sfSavingPrefs ? 'Saving...' : 'Save Folder & User'}
                </button>
                <button
                  type="button"
                  disabled={sfTesting}
                  onClick={() => void handleTestShareFile(sfFolder, true)}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-[#0369A1] rounded hover:bg-[#075985] disabled:opacity-60 whitespace-nowrap"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${sfTesting ? 'animate-spin' : ''}`} />
                  {sfTesting ? 'Connecting...' : 'Test Connection & Browse Folders'}
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4 pt-4 border-t border-slate-200 text-xs">
              <div>
                <label className="block font-medium text-slate-700 mb-1">FTP Server</label>
                <input
                  readOnly
                  value={sharefileConfig?.host || 'pgmbilling.sharefileftp.com'}
                  className="w-full px-3 py-2 font-mono bg-slate-50 text-slate-700 border border-slate-200 rounded"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Security / Port</label>
                <input
                  readOnly
                  value={sharefileConfig?.security || 'Implicit SSL/TLS (Port 990)'}
                  className="w-full px-3 py-2 font-mono bg-slate-50 text-slate-700 border border-slate-200 rounded"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">ShareFile FTP Username</label>
                <select
                  value={sfUsername}
                  onChange={(e) => setSfUsername(e.target.value)}
                  className="w-full px-3 py-2 font-mono bg-white border border-slate-300 rounded focus:outline-none focus:border-[#0369A1]"
                >
                  <option value={sharefileConfig?.alternateUsername || 'u56f28bf6f'}>
                    {sharefileConfig?.alternateUsername || 'u56f28bf6f'} (Short Alternate)
                  </option>
                  <option
                    value={
                      sharefileConfig?.primaryUsername ||
                      'pgmbilling/psychologistdr.jasonsmith@outlook.com'
                    }
                  >
                    {sharefileConfig?.primaryUsername ||
                      'pgmbilling/psychologistdr.jasonsmith@outlook.com'}
                  </option>
                </select>
                <p className="text-[11px] text-slate-500 mt-1">
                  Auto-falls back to the alternate username if ShareFile rejects the first format.
                </p>
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Target ShareFile Folder</label>
                <input
                  value={sfFolder}
                  onChange={(e) => setSfFolder(e.target.value)}
                  placeholder="/Completed Claims"
                  className="w-full px-3 py-2 font-mono bg-white border border-slate-300 rounded focus:outline-none focus:border-[#0369A1]"
                />
                <p className="text-[11px] text-slate-500 mt-1">
                  Use <span className="font-mono">/</span> for root or click a folder below after connecting.
                </p>
              </div>
            </div>

            {/* Secrets & Optional Session Password Strip */}
            <div className="p-4 bg-slate-50 border border-slate-200 rounded-md flex flex-col lg:flex-row lg:items-center justify-between gap-4 text-xs">
              <div className="space-y-1">
                <div className="flex items-center gap-1.5 font-semibold text-slate-800">
                  <Shield className="w-3.5 h-3.5 text-[#0369A1]" />
                  ShareFile Password Storage:{' '}
                  <span
                    className={
                      sharefileConfig?.passwordConfiguredInSecrets
                        ? 'text-emerald-700'
                        : 'text-amber-700'
                    }
                  >
                    {sharefileConfig?.passwordConfiguredInSecrets
                      ? 'Configured in Settings > Secrets (SHAREFILE_FTP_PASSWORD)'
                      : 'Not set in Settings > Secrets yet'}
                  </span>
                </div>
                <p className="text-slate-600 leading-relaxed">
                  For persistent one-click uploads, save <span className="font-mono font-medium">SHAREFILE_FTP_PASSWORD</span> in AI Studio{' '}
                  <strong>Settings &gt; Secrets</strong>. Or enter your ShareFile FTP password below for this browser session only (never saved to SQLite or source code).
                </p>
              </div>

              {!sharefileConfig?.passwordConfiguredInSecrets && (
                <div className="flex items-center gap-2 shrink-0">
                  <input
                    type="password"
                    autoComplete="off"
                    value={sfSessionPassword}
                    onChange={(e) => setSfSessionPassword(e.target.value)}
                    placeholder="Session FTP Password"
                    className="w-56 px-3 py-2 text-xs bg-white border border-slate-300 rounded focus:outline-none focus:border-[#0369A1]"
                  />
                  {sfSessionPassword && (
                    <button
                      type="button"
                      onClick={() => setSfSessionPassword('')}
                      className="px-2.5 py-2 text-xs text-slate-600 bg-white border border-slate-300 rounded hover:bg-slate-100"
                    >
                      Clear
                    </button>
                  )}
                </div>
              )}
            </div>

            {/* Interactive ShareFile Remote Directory Browser */}
            {sfConnectedInfo && (
              <div className="border border-slate-200 rounded-md overflow-hidden">
                <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="flex items-center gap-2">
                    <FolderOpen className="w-4 h-4 text-[#0369A1]" />
                    <span className="font-semibold text-slate-900">
                      ShareFile Folder: <span className="font-mono">{sfConnectedInfo.currentFolder}</span>
                    </span>
                    <span className="text-slate-500">
                      · Signed in as <span className="font-mono">{sfConnectedInfo.usernameUsed}</span>
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    {parentFolder && (
                      <button
                        type="button"
                        disabled={sfTesting}
                        onClick={() => void handleTestShareFile(parentFolder, false)}
                        className="px-2.5 py-1 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded hover:bg-slate-100"
                      >
                        Up to {parentFolder}
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={sfSavingPrefs}
                      onClick={() => void handleSaveShareFilePreferences()}
                      className="px-2.5 py-1 text-xs font-medium text-[#0369A1] bg-white border border-[#0369A1]/40 rounded hover:bg-sky-50"
                    >
                      Use This Folder for Uploads
                    </button>
                  </div>
                </div>
                <div className="divide-y divide-slate-200 max-h-60 overflow-y-auto text-xs">
                  {sfConnectedInfo.items.length === 0 ? (
                    <div className="p-4 text-slate-500 text-center">
                      This ShareFile folder is currently empty.
                    </div>
                  ) : (
                    sfConnectedInfo.items.map((item) => (
                      <div
                        key={item.path}
                        className="px-4 py-2 flex items-center justify-between gap-3 hover:bg-slate-50"
                      >
                        {item.isDirectory ? (
                          <button
                            type="button"
                            onClick={() => void handleTestShareFile(item.path, false)}
                            className="inline-flex items-center gap-2 font-medium text-[#0369A1] hover:underline"
                          >
                            <Folder className="w-3.5 h-3.5" />
                            <span>{item.name}</span>
                          </button>
                        ) : (
                          <div className="inline-flex items-center gap-2 text-slate-700">
                            <FileText className="w-3.5 h-3.5 text-slate-400" />
                            <span className="font-mono">{item.name}</span>
                          </div>
                        )}
                        <div className="font-mono text-slate-500 tabular-nums">
                          {item.isDirectory ? 'Folder' : `${Math.max(1, Math.round(item.size / 1024))} KB`}
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </div>
            )}
          </section>

          {/* Completed Claims ShareFile Upload Queue */}
          <section className="bg-white border border-slate-200 rounded-lg overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h3 className="font-display text-sm font-semibold text-slate-900">
                  Completed Claims ShareFile Upload Queue ({completedClaims.length} Completed · {pendingShareFileClaims.length} Pending Upload)
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Upload individual completed claims or batch-upload all pending ready/submitted Superbill PDFs to{' '}
                  <span className="font-mono">{sfFolder || '/'}</span>.
                </p>
              </div>
              <button
                type="button"
                disabled={sfBatchUploading || pendingShareFileClaims.length === 0}
                onClick={() => void handleUploadAllCompletedShareFile()}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-[#0369A1] rounded hover:bg-[#075985] disabled:opacity-50 whitespace-nowrap shrink-0"
              >
                <CloudUpload className="w-3.5 h-3.5" />
                {sfBatchUploading
                  ? 'Uploading Completed Claims...'
                  : `Upload All Pending (${pendingShareFileClaims.length})`}
              </button>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-slate-500">
                    <th className="py-2.5 px-6">Claim #</th>
                    <th className="py-2.5 px-4">Patient</th>
                    <th className="py-2.5 px-4">Claim Status</th>
                    <th className="py-2.5 px-4 text-right">Billed / Payout</th>
                    <th className="py-2.5 px-4">ShareFile FTP Status</th>
                    <th className="py-2.5 px-6 text-right">Upload</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {completedClaims.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="py-8 px-6 text-center text-slate-500">
                        No completed claims (Ready, Submitted, or Paid) found yet. Complete a claim in Superbill Builder first.
                      </td>
                    </tr>
                  ) : (
                    completedClaims.map((c) => (
                      <tr key={c.id} className="hover:bg-slate-50/70">
                        <td className="py-2.5 px-6 font-mono font-semibold text-slate-900">
                          {c.claimNumber}
                        </td>
                        <td className="py-2.5 px-4 text-slate-800">{c.patientName}</td>
                        <td className="py-2.5 px-4 capitalize text-slate-700">{c.status}</td>
                        <td className="py-2.5 px-4 text-right font-mono tabular-nums">
                          ${c.totalBilled.toFixed(2)} /{' '}
                          <span className="text-emerald-700">${c.estimatedPayout.toFixed(2)}</span>
                        </td>
                        <td className="py-2.5 px-4">
                          {c.sharefileUploadStatus === 'uploaded' ? (
                            <div>
                              <span className="text-emerald-700 font-medium">Uploaded</span>
                              {c.sharefileRemotePath && (
                                <span className="font-mono text-slate-500 ml-1.5">
                                  {c.sharefileRemotePath}
                                </span>
                              )}
                            </div>
                          ) : c.sharefileUploadStatus === 'failed' ? (
                            <span className="text-red-700 font-medium">Failed (Retry)</span>
                          ) : (
                            <span className="text-slate-500">Not Uploaded</span>
                          )}
                        </td>
                        <td className="py-2.5 px-6 text-right">
                          <button
                            type="button"
                            disabled={sfUploadingClaimId === c.id || sfBatchUploading}
                            onClick={() => void handleUploadSingleClaimShareFile(c)}
                            className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-[#0369A1] bg-white border border-slate-300 rounded hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap"
                          >
                            <CloudUpload className="w-3.5 h-3.5" />
                            {sfUploadingClaimId === c.id
                              ? 'Uploading...'
                              : c.sharefileUploadStatus === 'uploaded'
                                ? 'Re-Upload PDF'
                                : 'Upload PDF'}
                          </button>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      )}

      {/* TAB 3: SkyTherapist Portal Sync */}
      {subTab === 'portal' && (
        <div className="space-y-6">
          <section className="bg-white border border-slate-200 rounded-lg p-6 space-y-5">
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
              <div>
                <h2 className="font-display text-base font-semibold text-slate-900 flex items-center gap-2">
                  <Globe className="w-4 h-4 text-[#0369A1]" />
                  SkyTherapist Portal Workflow (portal.skytherapist.io)
                </h2>
                <p className="text-xs text-slate-600 mt-1">
                  Verify portal reachability, prepare claim packets, and track submission confirmations. Passwords are never hardcoded or stored in SkyBill.
                </p>
              </div>
              <div className="flex items-center gap-2.5 shrink-0">
                <button
                  type="button"
                  disabled={checkingPortal}
                  onClick={() => void handleCheckPortal()}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded hover:bg-slate-50 whitespace-nowrap"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${checkingPortal ? 'animate-spin' : ''}`} />
                  Check Portal Status
                </button>
                <a
                  href="https://portal.skytherapist.io"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-[#0369A1] rounded hover:bg-[#075985] whitespace-nowrap"
                >
                  Launch portal.skytherapist.io
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-4 border-t border-slate-200">
              <div className="p-4 border border-slate-200 rounded bg-slate-50/70 space-y-2.5">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-800">
                  <Shield className="w-3.5 h-3.5 text-[#0369A1]" />
                  Zero-Hardcoded-Password Security
                </div>
                <p className="text-xs text-slate-600 leading-relaxed">
                  Your portal login username is kept ready to copy below; always enter your password directly inside <span className="font-mono">portal.skytherapist.io</span> (or store optional server automation secrets in AI Studio <strong>Settings &gt; Secrets</strong> as <span className="font-mono">SKYTHERAPIST_PORTAL_USERNAME</span> and <span className="font-mono">SKYTHERAPIST_PORTAL_PASSWORD</span>).
                </p>
                <div className="flex items-center gap-2 pt-1">
                  <input
                    value={runtimePortalUser}
                    onChange={(e) => setRuntimePortalUser(e.target.value)}
                    className="flex-1 px-2.5 py-1.5 text-xs font-mono bg-white border border-slate-300 rounded"
                  />
                  <button
                    type="button"
                    onClick={async () => {
                      await navigator.clipboard.writeText(runtimePortalUser);
                      setCopiedUser(true);
                      setTimeout(() => setCopiedUser(false), 2000);
                    }}
                    className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded hover:bg-slate-50"
                  >
                    {copiedUser ? <Check className="w-3 h-3 text-emerald-700" /> : <Copy className="w-3 h-3" />}
                    {copiedUser ? 'Copied' : 'Copy Email'}
                  </button>
                </div>
              </div>

              <div className="p-4 border border-slate-200 rounded bg-slate-50/70 space-y-2 text-xs">
                <div className="font-semibold text-slate-800">Portal Connection Check</div>
                {portalCheck ? (
                  <div className="space-y-1 text-slate-600">
                    <div>
                      Reachability:{' '}
                      <span className={portalCheck.reachable ? 'text-emerald-700 font-medium' : 'text-amber-700 font-medium'}>
                        {portalCheck.reachable
                          ? `Reachable (HTTP ${portalCheck.statusCode})`
                          : portalCheck.error || 'Unreachable'}
                      </span>
                    </div>
                    <div>
                      Secrets configured:{' '}
                      <span className="font-medium text-slate-800">
                        {portalCheck.credentialsConfiguredInSecrets ? 'Yes (Server Secrets)' : 'Manual Browser Sign-In'}
                      </span>
                    </div>
                    <div className="font-mono text-slate-500">
                      Checked: {new Date(portalCheck.checkedAt).toLocaleTimeString()}
                    </div>
                  </div>
                ) : (
                  <p className="text-slate-600">
                    Click "Check Portal Status" to verify connectivity to https://portal.skytherapist.io.
                  </p>
                )}
              </div>
            </div>
          </section>

          <section className="bg-white border border-slate-200 rounded-lg overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200">
              <h3 className="font-display text-sm font-semibold text-slate-900">
                Portal Claim Submission Ledger ({claims.length})
              </h3>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-slate-500">
                    <th className="py-2.5 px-6">Claim #</th>
                    <th className="py-2.5 px-4">Patient</th>
                    <th className="py-2.5 px-4">Auth #</th>
                    <th className="py-2.5 px-4 text-right">Billed / Payout</th>
                    <th className="py-2.5 px-4">Portal Status</th>
                    <th className="py-2.5 px-6">Portal Ref</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {claims.map((c) => (
                    <tr key={c.id}>
                      <td className="py-2.5 px-6 font-mono font-medium text-slate-900">{c.claimNumber}</td>
                      <td className="py-2.5 px-4 text-slate-800">{c.patientName}</td>
                      <td className="py-2.5 px-4 font-mono text-slate-600">{c.authNumber || '—'}</td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums">
                        ${c.totalBilled.toFixed(2)} / <span className="text-emerald-700">${c.estimatedPayout.toFixed(2)}</span>
                      </td>
                      <td className="py-2.5 px-4 capitalize text-slate-700">
                        {c.portalSyncStatus.replace('_', ' ')}
                      </td>
                      <td className="py-2.5 px-6 font-mono text-slate-600">
                        {c.portalClaimRef || '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      )}

      {/* TAB 4: Connected Google Voice Accounts & Call/SMS History */}
      {subTab === 'voice' && (
        <div className="space-y-6">
          {/* Connected Google Voice Accounts Manager */}
          <section className="bg-white border border-slate-200 rounded-lg overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200 flex flex-col md:flex-row md:items-center justify-between gap-3">
              <div>
                <h2 className="font-display text-base font-semibold text-slate-900 flex items-center gap-2">
                  <Link2 className="w-4 h-4 text-[#0369A1]" />
                  Connected Google Voice Accounts ({googleVoiceAccounts.length})
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Connect one or more Google Voice accounts to your signed-in SkyBill account
                  {userEmail ? ` (${userEmail})` : ''} without signing out of your active session. Calls and SMS reminders open directly in your chosen Google Voice account.
                </p>
              </div>
              <a
                href={
                  googleVoiceAccounts.find((a) => a.isDefault)?.accountEmail
                    ? `https://voice.google.com/u/0/messages?authuser=${encodeURIComponent(
                        googleVoiceAccounts.find((a) => a.isDefault)!.accountEmail
                      )}`
                    : 'https://voice.google.com/u/0/messages'
                }
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded hover:bg-slate-50 whitespace-nowrap shrink-0"
              >
                Open Default Google Voice
                <ExternalLink className="w-3.5 h-3.5" />
              </a>
            </div>

            <div className="p-6 space-y-5">
              {/* Primary Verify & Connect via Google Account Popup */}
              <div className="p-4 bg-slate-50 border border-slate-200 rounded-md space-y-3">
                <div className="text-xs font-semibold text-slate-900">
                  Connect via Google Account Verification (Recommended)
                </div>
                <p className="text-xs text-slate-600">
                  Choose which Google account holds your Google Voice number. Your primary SkyBill sign-in (Google or Microsoft) remains untouched.
                </p>
                <div className="grid grid-cols-1 md:grid-cols-3 gap-3 items-end text-xs">
                  <div>
                    <label className="block font-medium text-slate-700 mb-1">Line Label</label>
                    <input
                      value={gvConnectLabel}
                      onChange={(e) => setGvConnectLabel(e.target.value)}
                      placeholder="e.g. Clinic Main Line"
                      className="w-full px-3 py-2 bg-white border border-slate-300 rounded focus:outline-none focus:border-[#0369A1]"
                    />
                  </div>
                  <div>
                    <label className="block font-medium text-slate-700 mb-1">
                      Google Voice Phone Number
                    </label>
                    <input
                      value={gvConnectPhone}
                      onChange={(e) => setGvConnectPhone(e.target.value)}
                      placeholder="463-666-0887"
                      className="w-full px-3 py-2 font-mono bg-white border border-slate-300 rounded focus:outline-none focus:border-[#0369A1]"
                    />
                  </div>
                  <div>
                    <button
                      type="button"
                      disabled={gvLinkingGoogle}
                      onClick={() => void handleConnectGoogleVoiceViaGoogle()}
                      className="w-full inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-medium text-white bg-[#0369A1] rounded hover:bg-[#075985] disabled:opacity-60 whitespace-nowrap"
                    >
                      <PhoneCall className="w-3.5 h-3.5" />
                      {gvLinkingGoogle ? 'Connecting Google Account...' : 'Connect Google Account for Voice'}
                    </button>
                  </div>
                </div>
              </div>

              {/* Connected Accounts List */}
              <div className="space-y-2">
                <div className="text-xs font-semibold text-slate-800">
                  Linked Google Voice Lines
                </div>
                {googleVoiceAccounts.length === 0 ? (
                  <div className="p-5 border border-dashed border-slate-300 rounded-md text-center text-xs text-slate-500">
                    No Google Voice accounts connected yet. Click &ldquo;Connect Google Account for Voice&rdquo; above or link one by email below.
                  </div>
                ) : (
                  <div className="divide-y divide-slate-200 border border-slate-200 rounded-md overflow-hidden">
                    {googleVoiceAccounts.map((acc) => (
                      <div
                        key={acc.id}
                        className="px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs bg-white"
                      >
                        <div className="space-y-0.5 min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-semibold text-slate-900">{acc.accountLabel}</span>
                            {acc.isDefault && (
                              <span className="text-[11px] font-semibold text-[#0369A1]">
                                · Default Line
                              </span>
                            )}
                            {acc.verifiedViaGoogle && (
                              <span className="inline-flex items-center gap-1 text-[11px] text-emerald-700 font-medium">
                                <CheckCircle2 className="w-3 h-3" />
                                Verified Google Account
                              </span>
                            )}
                          </div>
                          <div className="text-slate-600 font-mono truncate">
                            {acc.accountEmail}
                            {acc.phoneNumber ? ` · ${acc.phoneNumber}` : ''}
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-2 shrink-0">
                          <a
                            href={`https://voice.google.com/u/0/messages?authuser=${encodeURIComponent(acc.accountEmail)}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded hover:bg-slate-50 whitespace-nowrap"
                          >
                            Open Voice
                            <ExternalLink className="w-3 h-3" />
                          </a>
                          {!acc.isDefault && (
                            <button
                              type="button"
                              disabled={gvBusyId === acc.id}
                              onClick={() => void handleSetDefaultVoiceAccount(acc.id)}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-[#0369A1] bg-white border border-slate-300 rounded hover:bg-slate-50 whitespace-nowrap"
                            >
                              <Star className="w-3 h-3" />
                              Set Default
                            </button>
                          )}
                          <button
                            type="button"
                            disabled={gvBusyId === acc.id}
                            onClick={() => void handleDeleteVoiceAccount(acc)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-red-700 bg-white border border-slate-300 rounded hover:bg-red-50 whitespace-nowrap"
                          >
                            <Trash2 className="w-3 h-3" />
                            Disconnect
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Manual Add Form */}
              <form
                onSubmit={handleAddManualGoogleVoice}
                className="pt-4 border-t border-slate-200 space-y-3 text-xs"
              >
                <div className="font-semibold text-slate-800">
                  Link Another Google Voice Account by Email
                </div>
                <div className="grid grid-cols-1 md:grid-cols-4 gap-3 items-end">
                  <div>
                    <label className="block font-medium text-slate-700 mb-1">Google Account Email</label>
                    <input
                      type="email"
                      required
                      value={gvManualEmail}
                      onChange={(e) => setGvManualEmail(e.target.value)}
                      placeholder="clinic.voice@gmail.com"
                      className="w-full px-3 py-2 border border-slate-300 rounded focus:outline-none focus:border-[#0369A1]"
                    />
                  </div>
                  <div>
                    <label className="block font-medium text-slate-700 mb-1">Line Label</label>
                    <input
                      value={gvManualLabel}
                      onChange={(e) => setGvManualLabel(e.target.value)}
                      placeholder="Scheduling Desk"
                      className="w-full px-3 py-2 border border-slate-300 rounded focus:outline-none focus:border-[#0369A1]"
                    />
                  </div>
                  <div>
                    <label className="block font-medium text-slate-700 mb-1">Google Voice Number</label>
                    <input
                      value={gvManualPhone}
                      onChange={(e) => setGvManualPhone(e.target.value)}
                      placeholder="463-666-0887"
                      className="w-full px-3 py-2 font-mono border border-slate-300 rounded focus:outline-none focus:border-[#0369A1]"
                    />
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <label className="inline-flex items-center gap-1.5 text-slate-700 cursor-pointer whitespace-nowrap">
                      <input
                        type="checkbox"
                        checked={gvManualDefault}
                        onChange={(e) => setGvManualDefault(e.target.checked)}
                      />
                      Default
                    </label>
                    <button
                      type="submit"
                      disabled={gvSavingManual}
                      className="inline-flex items-center gap-1 px-3.5 py-2 text-xs font-medium text-slate-800 bg-white border border-slate-300 rounded hover:bg-slate-50 whitespace-nowrap"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      {gvSavingManual ? 'Linking...' : 'Link Account'}
                    </button>
                  </div>
                </div>
              </form>
            </div>
          </section>

          {/* Google Voice Call & SMS Outreach Log */}
          <section className="bg-white border border-slate-200 rounded-lg overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200">
              <h3 className="font-display text-sm font-semibold text-slate-900">
                Google Voice Call & SMS Reminder History ({communications.length})
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Every patient call and SMS reminder launched from SkyBill is recorded in SQLite along with the Google Voice account used.
              </p>
            </div>
            <div className="divide-y divide-slate-200 text-xs">
              {communications.length === 0 ? (
                <div className="p-8 text-center text-slate-500">
                  No Google Voice calls or SMS reminders logged yet. Use the &ldquo;Voice / SMS&rdquo; button on any appointment or patient record to place calls or send appointment reminders.
                </div>
              ) : (
                communications.map((c) => (
                  <div key={c.id} className="px-6 py-3.5 flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        {c.channel === 'voice_call' ? (
                          <PhoneCall className="w-3.5 h-3.5 text-[#0369A1]" />
                        ) : (
                          <MessageSquare className="w-3.5 h-3.5 text-[#0369A1]" />
                        )}
                        <span className="font-medium text-slate-900">{c.patientName}</span>
                        <span className="text-slate-400">·</span>
                        <span className="font-mono text-slate-600">{c.phoneNumber}</span>
                        <span className="text-slate-400">·</span>
                        <span className="text-slate-500">
                          {c.channel === 'voice_call' ? 'Google Voice Call' : 'SMS Reminder'}
                        </span>
                        {c.voiceAccountEmail && (
                          <>
                            <span className="text-slate-400">·</span>
                            <span className="font-mono text-[#0369A1]">
                              via {c.voiceAccountEmail}
                            </span>
                          </>
                        )}
                      </div>
                      <p className="text-slate-600 leading-relaxed">{c.messageBody}</p>
                    </div>
                    <div className="font-mono text-slate-500 tabular-nums shrink-0">
                      {c.createdAt}
                    </div>
                  </div>
                ))
              )}
            </div>
          </section>
        </div>
      )}

      {/* TAB 5: Practice Settings & SQLite Export */}
      {subTab === 'settings' && (
        <div className="space-y-6">
          <form
            onSubmit={handleSaveSettings}
            className="bg-white border border-slate-200 rounded-lg overflow-hidden"
          >
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
              <div>
                <h2 className="font-display text-base font-semibold text-slate-900">
                  Provider & Practice Billing Profile
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Pre-fills every Tricare West Claim Superbill and Google Voice reminder template.
                </p>
              </div>
              <button
                type="submit"
                disabled={savingSettings}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-[#0369A1] rounded hover:bg-[#075985]"
              >
                <Save className="w-3.5 h-3.5" />
                {savingSettings ? 'Saving...' : 'Save Settings'}
              </button>
            </div>

            <div className="p-6 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 text-xs">
              <div>
                <label className="block font-medium text-slate-700 mb-1">Rendering Provider Name</label>
                <input
                  value={form.renderingProviderName || ''}
                  onChange={(e) => setForm({ ...form, renderingProviderName: e.target.value })}
                  className="w-full px-3 py-2 border border-slate-300 rounded"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Practice Name</label>
                <input
                  value={form.practiceName || ''}
                  onChange={(e) => setForm({ ...form, practiceName: e.target.value })}
                  className="w-full px-3 py-2 border border-slate-300 rounded"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">NPI</label>
                <input
                  value={form.npi || ''}
                  onChange={(e) => setForm({ ...form, npi: e.target.value })}
                  className="w-full px-3 py-2 font-mono border border-slate-300 rounded"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Tax ID (TIN/EIN)</label>
                <input
                  value={form.tin || ''}
                  onChange={(e) => setForm({ ...form, tin: e.target.value })}
                  className="w-full px-3 py-2 font-mono border border-slate-300 rounded"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Phone / Google Voice #</label>
                <input
                  value={form.phone || ''}
                  onChange={(e) => setForm({ ...form, phone: e.target.value })}
                  className="w-full px-3 py-2 font-mono border border-slate-300 rounded"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Practice Address</label>
                <input
                  value={form.address || ''}
                  onChange={(e) => setForm({ ...form, address: e.target.value })}
                  className="w-full px-3 py-2 border border-slate-300 rounded"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Therapy Hourly Rate ($)</label>
                <input
                  type="number"
                  step="0.01"
                  value={form.therapyHourlyRate ?? 65}
                  onChange={(e) => setForm({ ...form, therapyHourlyRate: Number(e.target.value) })}
                  className="w-full px-3 py-2 font-mono border border-slate-300 rounded"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Med Mgmt CMS Payout (%)</label>
                <input
                  type="number"
                  step="1"
                  value={form.medMgmtPayoutPercent ?? 60}
                  onChange={(e) => setForm({ ...form, medMgmtPayoutPercent: Number(e.target.value) })}
                  className="w-full px-3 py-2 font-mono border border-slate-300 rounded"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Default Billing Track</label>
                <select
                  value={form.defaultRateTrack || 'therapy_65'}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      defaultRateTrack: e.target.value as 'therapy_65' | 'med_mgmt_60',
                    })
                  }
                  className="w-full px-3 py-2 bg-white border border-slate-300 rounded"
                >
                  <option value="therapy_65">Therapy ($65/hr)</option>
                  <option value="med_mgmt_60">Med Management (60% CMS)</option>
                </select>
              </div>
            </div>
          </form>

          <section className="bg-white border border-slate-200 rounded-lg overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-start gap-3">
                <Shield className="w-5 h-5 text-[#0369A1] mt-0.5 shrink-0" />
                <div>
                  <h3 className="font-display text-sm font-semibold text-slate-900">
                    Server Secrets & Live Connection Verification
                  </h3>
                  <p className="text-xs text-slate-600 mt-0.5">
                    Runs live server-side checks against Gemini AI, Microsoft OAuth, ShareFile Implicit FTPS (Port 990), and SkyTherapist Portal using your AI Studio Secrets without ever displaying secret values.
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={verifyingSecrets}
                onClick={() => void handleVerifySecrets()}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-[#0369A1] rounded hover:bg-[#075985] disabled:opacity-50 whitespace-nowrap shrink-0"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${verifyingSecrets ? 'animate-spin' : ''}`} />
                {verifyingSecrets ? 'Verifying Secrets...' : 'Verify All Secrets'}
              </button>
            </div>

            <div className="divide-y divide-slate-200 text-xs">
              {!secretVerification ? (
                <div className="px-6 py-5 text-slate-600">
                  Click <strong>Verify All Secrets</strong> to confirm every configured secret in AI Studio <strong>Settings &gt; Secrets</strong> is loaded and passes a live service test.
                </div>
              ) : (
                <>
                  {secretVerification.checks.map((check) => (
                    <div key={check.id} className="px-6 py-3.5 flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          {check.status === 'pass' ? (
                            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                          ) : check.status === 'fail' ? (
                            <XCircle className="w-4 h-4 text-red-600 shrink-0" />
                          ) : (
                            <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
                          )}
                          <span className="font-semibold text-slate-900">{check.name}</span>
                          <span className="font-mono text-[11px] text-slate-500">
                            ({check.envVars.join(', ')})
                          </span>
                        </div>
                        <p className="text-slate-600 leading-relaxed pl-6">{check.detail}</p>
                      </div>
                      <span
                        className={`font-mono text-[11px] font-semibold uppercase tracking-wide shrink-0 ${
                          check.status === 'pass'
                            ? 'text-emerald-700'
                            : check.status === 'fail'
                              ? 'text-red-700'
                              : 'text-amber-700'
                        }`}
                      >
                        {check.status === 'pass'
                          ? 'Verified'
                          : check.status === 'fail'
                            ? 'Failed'
                            : check.status === 'missing'
                              ? 'Not Set'
                              : 'Needs Attention'}
                      </span>
                    </div>
                  ))}
                  <div className="px-6 py-2.5 bg-slate-50 text-[11px] text-slate-500 font-mono flex flex-wrap items-center justify-between gap-2">
                    <span>APP_URL configured: {secretVerification.appUrlConfigured ? 'Yes' : 'No (localhost fallback)'}</span>
                    <span>Last verified: {new Date(secretVerification.checkedAt).toLocaleTimeString()}</span>
                  </div>
                </>
              )}
            </div>
          </section>

          <section className="bg-white border border-slate-200 rounded-lg p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-start gap-3">
              <Database className="w-5 h-5 text-[#0369A1] mt-0.5 shrink-0" />
              <div>
                <h3 className="font-display text-sm font-semibold text-slate-900">
                  SQLite Relational Database Backup
                </h3>
                <p className="text-xs text-slate-600 mt-0.5">
                  Download a complete JSON snapshot of patients, authorizations, appointments, claims, rate sheet, and outreach logs stored in SkyBill SQLite.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => void handleExportSqliteBackup()}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-slate-800 bg-white border border-slate-300 rounded hover:bg-slate-50 whitespace-nowrap shrink-0"
            >
              Export SQLite Snapshot (JSON)
            </button>
          </section>
        </div>
      )}
    </div>
  );
}
