import React, { useEffect, useState } from 'react';
import {
  Check,
  Copy,
  Database,
  ExternalLink,
  FileText,
  Globe,
  MessageSquare,
  PhoneCall,
  RefreshCw,
  Save,
  Shield,
} from 'lucide-react';
import { apiDownloadFile, apiJson } from '../lib/api.ts';
import type {
  Claim,
  CommunicationLog,
  ProviderSettings,
  RateSheetEntry,
} from '../types/skybill.ts';

interface RatesPortalSettingsViewProps {
  rates: RateSheetEntry[];
  claims: Claim[];
  communications: CommunicationLog[];
  settings: ProviderSettings | null;
  onRefreshAll: () => Promise<void>;
  onPreviewPdf: (opts: { title: string; subtitle?: string; url: string; requiresAuth?: boolean; filename?: string }) => void;
  onNotify: (msg: string, tone?: 'success' | 'error') => void;
}

export function RatesPortalSettingsView({
  rates,
  claims,
  communications,
  settings,
  onRefreshAll,
  onPreviewPdf,
  onNotify,
}: RatesPortalSettingsViewProps) {
  const [subTab, setSubTab] = useState<'rates' | 'portal' | 'voice' | 'settings'>('rates');
  const [rateSearch, setRateSearch] = useState('');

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

  useEffect(() => {
    if (settings) {
      setForm(settings);
      if (settings.email) setRuntimePortalUser(settings.email);
    }
  }, [settings]);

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

  return (
    <div className="space-y-6">
      {/* Segmented Sub-navigation */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-lg font-bold text-slate-900">
            Rate Sheet, Portal Sync & Practice Operations
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">
            September 2026 TRICARE rates, portal.skytherapist.io workflow, Google Voice logs, and SQLite settings.
          </p>
        </div>

        <div className="inline-flex items-center gap-1 p-1 bg-slate-200/70 rounded-md self-start sm:self-auto">
          {(
            [
              ['rates', 'Sept 2026 Rates'],
              ['portal', 'SkyTherapist Portal'],
              ['voice', 'Google Voice Log'],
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

      {/* TAB 2: SkyTherapist Portal Sync */}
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

      {/* TAB 3: Google Voice Call & SMS Outreach Log */}
      {subTab === 'voice' && (
        <section className="bg-white border border-slate-200 rounded-lg overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-4">
            <div>
              <h2 className="font-display text-base font-semibold text-slate-900">
                Google Voice Call & SMS Reminder History
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Every patient call and SMS reminder launched from SkyBill is recorded in SQLite.
              </p>
            </div>
            <a
              href="https://voice.google.com/u/0/messages"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-[#0369A1] rounded hover:bg-[#075985] whitespace-nowrap"
            >
              Open Google Voice
              <ExternalLink className="w-3.5 h-3.5" />
            </a>
          </div>
          <div className="divide-y divide-slate-200 text-xs">
            {communications.length === 0 ? (
              <div className="p-8 text-center text-slate-500">
                No Google Voice calls or SMS reminders logged yet. Use the "Voice / SMS" button on any appointment or patient record to place calls or send appointment reminders.
              </div>
            ) : (
              communications.map((c) => (
                <div key={c.id} className="px-6 py-3.5 flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2">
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
      )}

      {/* TAB 4: Practice Settings & SQLite Export */}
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
