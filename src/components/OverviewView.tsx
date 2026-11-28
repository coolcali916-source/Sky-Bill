import React from 'react';
import {
  ArrowRight,
  FileText,
  Mail,
  PhoneCall,
  Printer,
  Upload,
} from 'lucide-react';
import type {
  Appointment,
  Claim,
  DashboardSummary,
  Patient,
  ProviderSettings,
} from '../types/skybill.ts';

interface OverviewViewProps {
  summary: DashboardSummary | null;
  settings: ProviderSettings | null;
  appointments: Appointment[];
  claims: Claim[];
  patients: Patient[];
  onNavigate: (tab: 'overview' | 'inbox' | 'patients' | 'superbills' | 'portal') => void;
  onStartSuperbillFromAppointment: (appt: Appointment) => void;
  onOpenClaim: (claimId: number) => void;
  onPreviewPdf: (opts: { title: string; subtitle?: string; url: string; requiresAuth?: boolean; filename?: string }) => void;
  onOpenVoiceSms: (opts: {
    patientId: number;
    patientName: string;
    phoneNumber: string;
    appointmentId?: number | null;
    appointmentDate?: string;
    appointmentTime?: string;
  }) => void;
}

const CLAIM_STATUS_LABEL: Record<Claim['status'], { label: string; cls: string }> = {
  draft: { label: 'Draft', cls: 'text-slate-600' },
  ready: { label: 'Ready to Submit', cls: 'text-[#0369A1] font-medium' },
  submitted: { label: 'Submitted', cls: 'text-emerald-700 font-medium' },
  paid: { label: 'Paid', cls: 'text-emerald-800 font-semibold' },
  denied: { label: 'Denied', cls: 'text-red-700 font-medium' },
};

const PORTAL_SYNC_LABEL: Record<Claim['portalSyncStatus'], { label: string; cls: string }> = {
  not_synced: { label: 'Not Synced', cls: 'text-slate-500' },
  queued: { label: 'Queued', cls: 'text-amber-700' },
  synced: { label: 'Synced to Portal', cls: 'text-emerald-700 font-medium' },
  needs_review: { label: 'Needs Review', cls: 'text-red-700' },
};

export function OverviewView({
  summary,
  settings,
  appointments,
  claims,
  patients,
  onNavigate,
  onStartSuperbillFromAppointment,
  onOpenClaim,
  onPreviewPdf,
  onOpenVoiceSms,
}: OverviewViewProps) {
  const patientMap = new Map(patients.map((p) => [p.id, p]));

  return (
    <div className="space-y-6">
      {/* Provider Identity Strip */}
      <div className="bg-white border border-slate-200 rounded-lg px-6 py-4 flex flex-col md:flex-row md:items-center md:justify-between gap-4">
        <div>
          <h1 className="font-display text-xl font-bold text-slate-900 tracking-tight">
            {settings?.renderingProviderName || 'Dr. Jason Smith, PsyD'} — {settings?.practiceName || 'Sky Therapist MSO LLC'}
          </h1>
          <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-600 font-mono tabular-nums">
            <span>NPI {settings?.npi || '1689363368'}</span>
            <span aria-hidden="true" className="text-slate-300">·</span>
            <span>TIN {settings?.tin || '923614318'}</span>
            <span aria-hidden="true" className="text-slate-300">·</span>
            <span className="font-sans">{settings?.address || '5960 South Land Park Drive, Sacramento, CA 95822'}</span>
            <span aria-hidden="true" className="text-slate-300">·</span>
            <span>{settings?.phone || '463-666-0887'}</span>
          </div>
        </div>
        <div className="flex items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={() => onNavigate('patients')}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded hover:bg-slate-50 transition-colors whitespace-nowrap"
          >
            <Upload className="w-3.5 h-3.5" />
            Import Referral PDF
          </button>
          <button
            type="button"
            onClick={() => onNavigate('inbox')}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-[#0369A1] rounded hover:bg-[#075985] transition-colors whitespace-nowrap"
          >
            <Mail className="w-3.5 h-3.5" />
            Sync ScheduleVet Inbox
          </button>
        </div>
      </div>

      {/* 4-Column KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-lg p-5">
          <p className="text-xs font-medium text-slate-500">Active TriWest Authorizations</p>
          <p className="mt-2 font-mono text-2xl font-semibold text-slate-900 tabular-nums">
            {summary?.activeAuthorizations ?? 0}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            Across {summary?.totalPatients ?? 0} patients in SQLite
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-5">
          <p className="text-xs font-medium text-slate-500">Scheduled & Completed Visits</p>
          <p className="mt-2 font-mono text-2xl font-semibold text-slate-900 tabular-nums">
            {summary?.upcomingAppointments ?? 0}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            {summary?.remindersSentCount ?? 0} Google Voice reminders logged
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-5">
          <p className="text-xs font-medium text-slate-500">Superbills Ready / Draft</p>
          <p className="mt-2 font-mono text-2xl font-semibold text-[#0369A1] tabular-nums">
            {summary?.readyClaimsCount ?? 0}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            {summary?.submittedClaimsCount ?? 0} submitted or paid
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-5">
          <p className="text-xs font-medium text-slate-500">Estimated Provider Payout</p>
          <p className="mt-2 font-mono text-2xl font-semibold text-emerald-700 tabular-nums">
            ${(summary?.estimatedPayoutAmount ?? 0).toFixed(2)}
          </p>
          <p className="mt-1 text-xs text-slate-500 font-mono tabular-nums">
            Total Billed ${(summary?.totalBilledAmount ?? 0).toFixed(2)}
          </p>
        </div>
      </div>

      {/* Upcoming & Recent Appointments Table */}
      <section className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-4">
          <div>
            <h2 className="font-display text-base font-semibold text-slate-900">
              ScheduleVet & Clinical Appointments
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Open patient referral PDFs, send Google Voice reminders, or generate pre-filled Tricare West Superbills.
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('inbox')}
            className="inline-flex items-center gap-1 text-xs font-medium text-[#0369A1] hover:underline whitespace-nowrap shrink-0"
          >
            Open Inbox
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-medium text-slate-500">
                <th className="py-2.5 px-6">Date</th>
                <th className="py-2.5 px-4">Patient</th>
                <th className="py-2.5 px-4">Auth / CPT</th>
                <th className="py-2.5 px-4">Referral Form</th>
                <th className="py-2.5 px-4">Status</th>
                <th className="py-2.5 px-6 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 text-sm">
              {appointments.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-10 px-6 text-center text-slate-500 text-sm">
                    No appointments recorded yet. Sync ScheduleVet emails or add a visit manually.
                  </td>
                </tr>
              ) : (
                appointments.slice(0, 8).map((appt) => {
                  const p = patientMap.get(appt.patientId);
                  const pdfUrl = appt.attachmentUrl || p?.referralPdfUrl || '';
                  return (
                    <tr key={appt.id} className="hover:bg-slate-50/80 transition-colors">
                      <td className="py-3 px-6 font-mono text-xs text-slate-800 tabular-nums whitespace-nowrap">
                        {appt.appointmentDate} · {appt.appointmentTime}
                      </td>
                      <td className="py-3 px-4">
                        <div className="font-medium text-slate-900">{appt.patientName}</div>
                        <div className="text-xs text-slate-500 font-mono tabular-nums">
                          {appt.patientPhone || 'No phone on file'}
                          {appt.patientPrimaryIcd10 ? ` · DX ${appt.patientPrimaryIcd10}` : ''}
                        </div>
                      </td>
                      <td className="py-3 px-4 font-mono text-xs text-slate-700 tabular-nums whitespace-nowrap">
                        {appt.authNumber ? `Auth ${appt.authNumber}` : 'Pending Referral'} · CPT {appt.cptCode}
                      </td>
                      <td className="py-3 px-4 text-xs">
                        {pdfUrl ? (
                          <button
                            type="button"
                            onClick={() =>
                              onPreviewPdf({
                                title: `${appt.patientName} — Patient Referral Form`,
                                subtitle: appt.attachmentFilename || p?.referralFilename,
                                url: pdfUrl,
                                requiresAuth: pdfUrl.startsWith('/api/'),
                                filename: appt.attachmentFilename || 'referral.pdf',
                              })
                            }
                            className="inline-flex items-center gap-1 text-[#0369A1] hover:underline font-medium"
                          >
                            <FileText className="w-3.5 h-3.5" />
                            {appt.attachmentFilename || 'Open Referral PDF'}
                          </button>
                        ) : (
                          <span className="text-slate-500">
                            {appt.attachmentFilename || 'Upload referral PDF'}
                          </span>
                        )}
                      </td>
                      <td className="py-3 px-4 text-xs whitespace-nowrap">
                        <span
                          className={
                            appt.status === 'billed'
                              ? 'text-emerald-700 font-medium'
                              : appt.status === 'completed'
                              ? 'text-[#0369A1] font-medium'
                              : appt.status === 'cancelled'
                              ? 'text-red-700'
                              : 'text-slate-700'
                          }
                        >
                          {appt.status.charAt(0).toUpperCase() + appt.status.slice(1)}
                        </span>
                        {appt.reminderSentAt && (
                          <span className="text-slate-400"> · Reminded</span>
                        )}
                      </td>
                      <td className="py-3 px-6 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() =>
                              onOpenVoiceSms({
                                patientId: appt.patientId,
                                patientName: appt.patientName || 'Patient',
                                phoneNumber: appt.patientPhone || '',
                                appointmentId: appt.id,
                                appointmentDate: appt.appointmentDate,
                                appointmentTime: appt.appointmentTime,
                              })
                            }
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded hover:bg-slate-50"
                          >
                            <PhoneCall className="w-3 h-3" />
                            Voice / SMS
                          </button>
                          <button
                            type="button"
                            onClick={() => onStartSuperbillFromAppointment(appt)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-white bg-[#0369A1] rounded hover:bg-[#075985]"
                          >
                            Bill Visit
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* Recent Superbills & Portal Sync Ledger */}
      <section className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-4">
          <div>
            <h2 className="font-display text-base font-semibold text-slate-900">
              Tricare West Superbill Claims & Portal Sync
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Print-ready Tricare West Claim Superbills linked with portal.skytherapist.io.
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('superbills')}
            className="inline-flex items-center gap-1 text-xs font-medium text-[#0369A1] hover:underline whitespace-nowrap shrink-0"
          >
            Open Superbill Builder
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-medium text-slate-500">
                <th className="py-2.5 px-6">Claim #</th>
                <th className="py-2.5 px-4">Patient & Auth</th>
                <th className="py-2.5 px-4">Rate Track</th>
                <th className="py-2.5 px-4 text-right">Billed</th>
                <th className="py-2.5 px-4 text-right">Est. Payout</th>
                <th className="py-2.5 px-4">Claim / Portal State</th>
                <th className="py-2.5 px-6 text-right">PDF & Edit</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 text-sm">
              {claims.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-10 px-6 text-center text-slate-500">
                    No Superbill claims created yet.
                  </td>
                </tr>
              ) : (
                claims.slice(0, 6).map((claim) => {
                  const st = CLAIM_STATUS_LABEL[claim.status];
                  const ps = PORTAL_SYNC_LABEL[claim.portalSyncStatus];
                  return (
                    <tr key={claim.id} className="hover:bg-slate-50/80 transition-colors">
                      <td className="py-3 px-6 font-mono text-xs font-medium text-slate-900 tabular-nums whitespace-nowrap">
                        {claim.claimNumber}
                      </td>
                      <td className="py-3 px-4">
                        <div className="font-medium text-slate-900">{claim.patientName}</div>
                        <div className="text-xs text-slate-500 font-mono tabular-nums">
                          Auth {claim.authNumber || '—'} · DX {claim.primaryIcd10 || '—'} · {claim.lineItems.length} line(s)
                        </div>
                      </td>
                      <td className="py-3 px-4 text-xs text-slate-700 whitespace-nowrap">
                        {claim.rateTrack === 'med_mgmt_60' ? 'Med Mgmt (60% CMS)' : 'Therapy ($65/hr)'}
                      </td>
                      <td className="py-3 px-4 text-right font-mono text-xs text-slate-900 tabular-nums whitespace-nowrap">
                        ${claim.totalBilled.toFixed(2)}
                      </td>
                      <td className="py-3 px-4 text-right font-mono text-xs font-medium text-emerald-700 tabular-nums whitespace-nowrap">
                        ${claim.estimatedPayout.toFixed(2)}
                      </td>
                      <td className="py-3 px-4 text-xs whitespace-nowrap">
                        <span className={st.cls}>{st.label}</span>
                        <span className="text-slate-300 mx-1.5">·</span>
                        <span className={ps.cls}>{ps.label}</span>
                      </td>
                      <td className="py-3 px-6 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() =>
                              onPreviewPdf({
                                title: `${claim.claimNumber} — Tricare West Claim Superbill`,
                                subtitle: `${claim.patientName} · Auth ${claim.authNumber}`,
                                url: `/api/claims/${claim.id}/pdf`,
                                requiresAuth: true,
                                filename: `${claim.claimNumber}-${(claim.patientName || 'Superbill').replace(/\s+/g, '_')}.pdf`,
                              })
                            }
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded hover:bg-slate-50"
                          >
                            <Printer className="w-3 h-3" />
                            Superbill PDF
                          </button>
                          <button
                            type="button"
                            onClick={() => onOpenClaim(claim.id)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-[#0369A1] bg-white border border-slate-300 rounded hover:bg-slate-50"
                          >
                            Edit
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
