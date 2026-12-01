import React, { useMemo, useState } from 'react';
import {
  ArrowRight,
  Check,
  CloudUpload,
  FileText,
  Mail,
  Pencil,
  PhoneCall,
  Plus,
  Printer,
  Search,
  Send,
  Upload,
  X,
} from 'lucide-react';
import { apiJson } from '../lib/api.ts';
import type {
  Appointment,
  Authorization,
  Claim,
  DashboardSummary,
  Dsm5CodeEntry,
  Patient,
  ProviderSettings,
  RateSheetEntry,
} from '../types/skybill.ts';
import { Dsm5CodeSelector } from './Dsm5CodeSelector.tsx';

interface OverviewViewProps {
  summary: DashboardSummary | null;
  settings: ProviderSettings | null;
  appointments: Appointment[];
  claims: Claim[];
  patients: Patient[];
  authorizations: Authorization[];
  rates: RateSheetEntry[];
  dsm5Codes: Dsm5CodeEntry[];
  onNavigate: (tab: 'overview' | 'inbox' | 'patients' | 'superbills' | 'dsm5' | 'portal' | 'chat') => void;
  onStartSuperbillFromAppointment: (appt: Appointment) => void;
  onStartSuperbillForPatient: (patient: Patient, auth?: Authorization) => void;
  onOpenClaim: (claimId: number) => void;
  onPreviewPdf: (opts: {
    title: string;
    subtitle?: string;
    url: string;
    requiresAuth?: boolean;
    filename?: string;
  }) => void;
  onOpenVoiceSms: (opts: {
    patientId: number;
    patientName: string;
    phoneNumber: string;
    appointmentId?: number | null;
    appointmentDate?: string;
    appointmentTime?: string;
  }) => void;
  onOpenShareFileSettings?: () => void;
  onRefreshAll: () => Promise<void>;
  onNotify: (message: string, tone?: 'success' | 'error') => void;
}

type ScopeFilter = 'all' | 'claims' | 'appointments' | 'patients';
type SubmitMode = 'claim' | 'appointment' | 'patient';

type EditTarget =
  | { kind: 'claim'; record: Claim }
  | { kind: 'appointment'; record: Appointment }
  | { kind: 'patient'; record: Patient };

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

function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

function isoToUsDate(iso: string): string {
  const m = iso.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return iso;
  return `${m[2]}/${m[3]}/${m[1]}`;
}

export function OverviewView({
  summary,
  settings,
  appointments,
  claims,
  patients,
  authorizations,
  rates,
  dsm5Codes,
  onNavigate,
  onStartSuperbillFromAppointment,
  onStartSuperbillForPatient,
  onOpenClaim,
  onPreviewPdf,
  onOpenVoiceSms,
  onOpenShareFileSettings,
  onRefreshAll,
  onNotify,
}: OverviewViewProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [scopeFilter, setScopeFilter] = useState<ScopeFilter>('all');
  const [statusFilter, setStatusFilter] = useState<string>('all');

  // Quick Submit Drawer state
  const [submitOpen, setSubmitOpen] = useState(false);
  const [submitMode, setSubmitMode] = useState<SubmitMode>('claim');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submittingClaimId, setSubmittingClaimId] = useState<number | null>(null);
  const [uploadingSharefileClaimId, setUploadingSharefileClaimId] = useState<number | null>(null);

  // Quick Submit: Claim form
  const defaultPatient = patients[0];
  const [claimPatientId, setClaimPatientId] = useState<number>(defaultPatient?.id || 0);
  const [claimRateTrack, setClaimRateTrack] = useState<'therapy_65' | 'med_mgmt_60'>(
    settings?.defaultRateTrack || 'therapy_65'
  );
  const [claimCpt, setClaimCpt] = useState('90834');
  const [claimServiceDate, setClaimServiceDate] = useState(todayIso());
  const [claimUnits, setClaimUnits] = useState(1);
  const [claimTelehealth, setClaimTelehealth] = useState(true);
  const [claimAuthOverride, setClaimAuthOverride] = useState('');
  const [claimIcdOverride, setClaimIcdOverride] = useState('');
  const [claimNotes, setClaimNotes] = useState('');

  // Quick Submit: Appointment form
  const [apptPatientId, setApptPatientId] = useState<number>(defaultPatient?.id || 0);
  const [apptDate, setApptDate] = useState(todayIso());
  const [apptTime, setApptTime] = useState('10:00');
  const [apptCpt, setApptCpt] = useState('90834');
  const [apptServiceType, setApptServiceType] = useState('Psychotherapy (45 min)');
  const [apptTelehealth, setApptTelehealth] = useState(true);
  const [apptStatus, setApptStatus] = useState<Appointment['status']>('scheduled');
  const [apptNotes, setApptNotes] = useState('');

  // Quick Submit: Patient form
  const [ptFullName, setPtFullName] = useState('');
  const [ptDob, setPtDob] = useState('');
  const [ptPhone, setPtPhone] = useState('');
  const [ptEmail, setPtEmail] = useState('');
  const [ptDbnId, setPtDbnId] = useState('');
  const [ptDodId, setPtDodId] = useState('');
  const [ptInsurancePlan, setPtInsurancePlan] = useState('TRICARE West');
  const [ptPrimaryIcd10, setPtPrimaryIcd10] = useState('');
  const [ptPrimaryDxDesc, setPtPrimaryDxDesc] = useState('');
  const [ptClinicalNotes, setPtClinicalNotes] = useState('');

  // Inline Edit Modal state
  const [editTarget, setEditTarget] = useState<EditTarget | null>(null);
  const [isSavingEdit, setIsSavingEdit] = useState(false);

  // Edit Claim fields
  const [editClaimStatus, setEditClaimStatus] = useState<Claim['status']>('ready');
  const [editClaimPortalStatus, setEditClaimPortalStatus] =
    useState<Claim['portalSyncStatus']>('not_synced');
  const [editClaimPortalRef, setEditClaimPortalRef] = useState('');
  const [editClaimAuth, setEditClaimAuth] = useState('');
  const [editClaimIcd1, setEditClaimIcd1] = useState('');
  const [editClaimIcd2, setEditClaimIcd2] = useState('');
  const [editClaimProgress, setEditClaimProgress] = useState('');
  const [editClaimNotes, setEditClaimNotes] = useState('');

  // Edit Appointment fields
  const [editApptDate, setEditApptDate] = useState('');
  const [editApptTime, setEditApptTime] = useState('');
  const [editApptCpt, setEditApptCpt] = useState('');
  const [editApptService, setEditApptService] = useState('');
  const [editApptTelehealth, setEditApptTelehealth] = useState(true);
  const [editApptStatus, setEditApptStatus] = useState<Appointment['status']>('scheduled');
  const [editApptNotes, setEditApptNotes] = useState('');

  // Edit Patient fields
  const [editPtName, setEditPtName] = useState('');
  const [editPtDob, setEditPtDob] = useState('');
  const [editPtPhone, setEditPtPhone] = useState('');
  const [editPtEmail, setEditPtEmail] = useState('');
  const [editPtDbn, setEditPtDbn] = useState('');
  const [editPtDod, setEditPtDod] = useState('');
  const [editPtInsurance, setEditPtInsurance] = useState('');
  const [editPtGroup, setEditPtGroup] = useState('');
  const [editPtIcd, setEditPtIcd] = useState('');
  const [editPtDxDesc, setEditPtDxDesc] = useState('');
  const [editPtNotes, setEditPtNotes] = useState('');

  const patientMap = useMemo(() => new Map(patients.map((p) => [p.id, p])), [patients]);
  const authByPatient = useMemo(() => {
    const map = new Map<number, Authorization>();
    for (const auth of authorizations) {
      if (!map.has(auth.patientId)) {
        map.set(auth.patientId, auth);
      }
    }
    return map;
  }, [authorizations]);

  const activeRateOptions = useMemo(() => {
    const targetCategory = claimRateTrack === 'med_mgmt_60' ? 'med_mgmt' : 'therapy';
    return rates.filter((r) => r.category === targetCategory);
  }, [rates, claimRateTrack]);

  const selectedRateEntry = useMemo(() => {
    return (
      activeRateOptions.find((r) => r.cptCode === claimCpt) ||
      activeRateOptions[0] ||
      rates[0]
    );
  }, [activeRateOptions, claimCpt, rates]);

  // Unified live search + status filtering across Claims, Appointments, and Patients
  const normalizedQuery = searchQuery.trim().toLowerCase();

  const filteredClaims = useMemo(() => {
    return claims.filter((c) => {
      if (statusFilter !== 'all') {
        if (statusFilter === 'pending_claims' && c.status !== 'draft' && c.status !== 'ready') {
          return false;
        }
        if (statusFilter === 'submitted_claims' && c.status !== 'submitted' && c.status !== 'paid') {
          return false;
        }
        if (
          ['scheduled', 'completed', 'billed', 'cancelled'].includes(statusFilter)
        ) {
          return false;
        }
      }
      if (!normalizedQuery) return true;
      const haystack = [
        c.claimNumber,
        c.patientName,
        c.authNumber,
        c.primaryIcd10,
        c.secondaryIcd10,
        c.status,
        c.portalSyncStatus,
        c.portalClaimRef,
        c.notes,
        ...c.lineItems.map((li) => `${li.cptCode} ${li.serviceDate} ${li.description}`),
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      return haystack.includes(normalizedQuery);
    });
  }, [claims, normalizedQuery, statusFilter]);

  const filteredAppointments = useMemo(() => {
    return appointments.filter((a) => {
      if (statusFilter !== 'all') {
        if (['pending_claims', 'submitted_claims'].includes(statusFilter)) {
          return false;
        }
        if (a.status !== statusFilter) return false;
      }
      if (!normalizedQuery) return true;
      const haystack = [
        a.patientName,
        a.patientPhone,
        a.patientPrimaryIcd10,
        a.appointmentDate,
        a.appointmentTime,
        a.cptCode,
        a.authNumber,
        a.serviceType,
        a.status,
        a.attachmentFilename,
        a.notes,
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      return haystack.includes(normalizedQuery);
    });
  }, [appointments, normalizedQuery, statusFilter]);

  const filteredPatients = useMemo(() => {
    return patients.filter((p) => {
      if (statusFilter !== 'all' && scopeFilter !== 'patients') {
        // When a specific claim/appointment status filter is active in "all" view, keep patients visible only if searching
        if (!normalizedQuery) return false;
      }
      if (!normalizedQuery) return true;
      const auth = authByPatient.get(p.id);
      const haystack = [
        p.fullName,
        p.dob,
        p.phone,
        p.email,
        p.dbnId,
        p.dodId,
        p.insurancePlan,
        p.groupNumber,
        p.primaryIcd10,
        p.primaryDxDesc,
        p.clinicalNotes,
        auth?.triwestRefNumber,
        auth?.utn,
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      return haystack.includes(normalizedQuery);
    });
  }, [patients, authByPatient, normalizedQuery, statusFilter, scopeFilter]);

  const totalMatches =
    filteredClaims.length + filteredAppointments.length + filteredPatients.length;

  const openQuickSubmit = (mode: SubmitMode) => {
    const firstPatientId = patients[0]?.id || 0;
    if (mode === 'claim') {
      const pid = claimPatientId || firstPatientId;
      setClaimPatientId(pid);
      const p = patientMap.get(pid);
      const a = authByPatient.get(pid);
      setClaimAuthOverride(a?.triwestRefNumber || '');
      setClaimIcdOverride(p?.primaryIcd10 || '');
    } else if (mode === 'appointment') {
      setApptPatientId(apptPatientId || firstPatientId);
    }
    setSubmitMode(mode);
    setSubmitOpen(true);
  };

  const handleSelectClaimPatient = (pid: number) => {
    setClaimPatientId(pid);
    const p = patientMap.get(pid);
    const a = authByPatient.get(pid);
    setClaimAuthOverride(a?.triwestRefNumber || '');
    setClaimIcdOverride(p?.primaryIcd10 || '');
  };

  const handleSelectClaimTrack = (track: 'therapy_65' | 'med_mgmt_60') => {
    setClaimRateTrack(track);
    const targetCategory = track === 'med_mgmt_60' ? 'med_mgmt' : 'therapy';
    const matching = rates.filter((r) => r.category === targetCategory);
    if (matching.length > 0) {
      setClaimCpt(matching[0].cptCode);
    }
  };

  const handleQuickSubmitClaim = async (submitImmediately: boolean) => {
    const pid = claimPatientId || patients[0]?.id;
    if (!pid) {
      onNotify('Add a patient first before submitting a claim.', 'error');
      return;
    }
    const patient = patientMap.get(pid);
    const auth = authByPatient.get(pid);
    const rate = selectedRateEntry;
    const cmsRate = rate ? rate.cmsNonFacilityFee : 65;
    const payout = rate ? rate.providerPayout : 65;
    const charge = claimRateTrack === 'med_mgmt_60' ? cmsRate : payout;

    setIsSubmitting(true);
    try {
      const saved = await apiJson<Claim>('/api/claims', {
        method: 'POST',
        body: JSON.stringify({
          patientId: pid,
          authorizationId: auth?.id ?? null,
          authorizedAppointments: auth?.visitsAuthorized || 12,
          rateTrack: claimRateTrack,
          authNumber: claimAuthOverride.trim() || auth?.triwestRefNumber || '',
          groupNumber: patient?.groupNumber || '',
          primaryIcd10: claimIcdOverride.trim() || patient?.primaryIcd10 || '',
          secondaryIcd10: patient?.secondaryIcd10 || '',
          notes: claimNotes.trim(),
          certificationDate: isoToUsDate(todayIso()),
          status: submitImmediately ? 'submitted' : 'ready',
          portalSyncStatus: submitImmediately ? 'synced' : 'not_synced',
          portalClaimRef: submitImmediately ? `SKY-${Date.now().toString().slice(-6)}` : '',
          lineItems: [
            {
              serviceDate: isoToUsDate(claimServiceDate),
              cptCode: rate?.cptCode || claimCpt,
              modifier: claimTelehealth ? '95' : '',
              dxPointer: 'A',
              cmsRate,
              chargeAmount: charge,
              payoutAmount: payout,
              telehealth: claimTelehealth,
              units: Math.max(1, Number(claimUnits) || 1),
              description: rate?.description || 'Clinical Service',
            },
          ],
        }),
      });
      await onRefreshAll();
      setClaimNotes('');
      setSubmitOpen(false);
      onNotify(
        submitImmediately
          ? `Submitted claim ${saved.claimNumber} (${saved.portalClaimRef}).`
          : `Saved superbill ${saved.claimNumber} as Ready to Submit.`,
        'success'
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to save claim.', 'error');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleQuickSubmitAppointment = async (e: React.FormEvent) => {
    e.preventDefault();
    const pid = apptPatientId || patients[0]?.id;
    if (!pid || !apptDate) {
      onNotify('Select a patient and appointment date.', 'error');
      return;
    }
    setIsSubmitting(true);
    try {
      await apiJson<Appointment>('/api/appointments', {
        method: 'POST',
        body: JSON.stringify({
          patientId: pid,
          appointmentDate: apptDate,
          appointmentTime: apptTime || '10:00',
          cptCode: apptCpt.trim() || '90834',
          serviceType: apptServiceType.trim() || 'Psychotherapy (45 min)',
          telehealth: apptTelehealth,
          status: apptStatus,
          source: 'manual',
          notes: apptNotes.trim(),
        }),
      });
      await onRefreshAll();
      setApptNotes('');
      setSubmitOpen(false);
      onNotify('Appointment recorded in SkyBill.', 'success');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to record appointment.', 'error');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleQuickSubmitPatient = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!ptFullName.trim()) {
      onNotify('Patient full name is required.', 'error');
      return;
    }
    setIsSubmitting(true);
    try {
      const created = await apiJson<Patient>('/api/patients', {
        method: 'POST',
        body: JSON.stringify({
          fullName: ptFullName.trim(),
          dob: ptDob.trim(),
          phone: ptPhone.trim(),
          email: ptEmail.trim(),
          dbnId: ptDbnId.trim(),
          dodId: ptDodId.trim(),
          insurancePlan: ptInsurancePlan.trim() || 'TRICARE West',
          primaryIcd10: ptPrimaryIcd10.trim(),
          primaryDxDesc: ptPrimaryDxDesc.trim(),
          clinicalNotes: ptClinicalNotes.trim(),
        }),
      });
      await onRefreshAll();
      setPtFullName('');
      setPtDob('');
      setPtPhone('');
      setPtEmail('');
      setPtDbnId('');
      setPtDodId('');
      setPtPrimaryIcd10('');
      setPtPrimaryDxDesc('');
      setPtClinicalNotes('');
      setSubmitOpen(false);
      onNotify(`Added patient ${created.fullName}.`, 'success');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to add patient.', 'error');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleQuickSubmitExistingClaim = async (claim: Claim) => {
    setSubmittingClaimId(claim.id);
    try {
      const updated = await apiJson<Claim>(`/api/portal/claims/${claim.id}/sync`, {
        method: 'POST',
        body: JSON.stringify({
          portalSyncStatus: 'synced',
          claimStatus: 'submitted',
        }),
      });
      await onRefreshAll();
      onNotify(
        `Submitted ${updated.claimNumber} to portal.skytherapist.io (Ref ${updated.portalClaimRef}).`,
        'success'
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to submit claim.', 'error');
    } finally {
      setSubmittingClaimId(null);
    }
  };

  const handleQuickShareFileUpload = async (claim: Claim) => {
    setUploadingSharefileClaimId(claim.id);
    try {
      const res = await apiJson<{ upload: { remotePath: string } }>(
        `/api/sharefile/claims/${claim.id}/upload`,
        { method: 'POST', body: JSON.stringify({}) }
      );
      await onRefreshAll();
      onNotify(
        `Uploaded ${claim.claimNumber} to ShareFile FTPS (${res.upload.remotePath}).`,
        'success'
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'ShareFile FTP upload failed.';
      onNotify(msg, 'error');
      if (/password/i.test(msg) && onOpenShareFileSettings) {
        onOpenShareFileSettings();
      }
    } finally {
      setUploadingSharefileClaimId(null);
    }
  };

  // Open Inline Edit Modal handlers
  const openEditClaim = (claim: Claim) => {
    setEditClaimStatus(claim.status);
    setEditClaimPortalStatus(claim.portalSyncStatus);
    setEditClaimPortalRef(claim.portalClaimRef || '');
    setEditClaimAuth(claim.authNumber || '');
    setEditClaimIcd1(claim.primaryIcd10 || '');
    setEditClaimIcd2(claim.secondaryIcd10 || '');
    setEditClaimProgress(claim.treatmentProgress || '');
    setEditClaimNotes(claim.notes || '');
    setEditTarget({ kind: 'claim', record: claim });
  };

  const openEditAppointment = (appt: Appointment) => {
    setEditApptDate(appt.appointmentDate || '');
    setEditApptTime(appt.appointmentTime || '10:00');
    setEditApptCpt(appt.cptCode || '90834');
    setEditApptService(appt.serviceType || 'Psychotherapy (45 min)');
    setEditApptTelehealth(appt.telehealth);
    setEditApptStatus(appt.status);
    setEditApptNotes(appt.notes || '');
    setEditTarget({ kind: 'appointment', record: appt });
  };

  const openEditPatient = (patient: Patient) => {
    setEditPtName(patient.fullName || '');
    setEditPtDob(patient.dob || '');
    setEditPtPhone(patient.phone || '');
    setEditPtEmail(patient.email || '');
    setEditPtDbn(patient.dbnId || '');
    setEditPtDod(patient.dodId || '');
    setEditPtInsurance(patient.insurancePlan || 'TRICARE West');
    setEditPtGroup(patient.groupNumber || '');
    setEditPtIcd(patient.primaryIcd10 || '');
    setEditPtDxDesc(patient.primaryDxDesc || '');
    setEditPtNotes(patient.clinicalNotes || '');
    setEditTarget({ kind: 'patient', record: patient });
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editTarget) return;
    setIsSavingEdit(true);
    try {
      if (editTarget.kind === 'claim') {
        const c = editTarget.record;
        await apiJson<Claim>(`/api/claims/${c.id}`, {
          method: 'PUT',
          body: JSON.stringify({
            patientId: c.patientId,
            authorizationId: c.authorizationId,
            authorizedAppointments: c.authorizedAppointments || authByPatient.get(c.patientId)?.visitsAuthorized || 12,
            rateTrack: c.rateTrack,
            renderingProvider: c.renderingProvider,
            practiceName: c.practiceName,
            npi: c.npi,
            tin: c.tin,
            providerAddress: c.providerAddress,
            providerPhone: c.providerPhone,
            groupNumber: c.groupNumber,
            authNumber: editClaimAuth.trim(),
            primaryIcd10: editClaimIcd1.trim(),
            secondaryIcd10: editClaimIcd2.trim(),
            additionalIcd101: c.additionalIcd101,
            additionalIcd102: c.additionalIcd102,
            treatmentPlans: c.treatmentPlans,
            treatmentProgress: editClaimProgress.trim(),
            providerSignature: c.providerSignature,
            certificationDate: c.certificationDate,
            notes: editClaimNotes.trim(),
            status: editClaimStatus,
            portalSyncStatus: editClaimPortalStatus,
            portalClaimRef: editClaimPortalRef.trim(),
            lineItems: c.lineItems,
          }),
        });
        onNotify(`Updated claim ${c.claimNumber}.`, 'success');
      } else if (editTarget.kind === 'appointment') {
        const a = editTarget.record;
        await apiJson<Appointment>(`/api/appointments/${a.id}`, {
          method: 'PATCH',
          body: JSON.stringify({
            appointmentDate: editApptDate.trim(),
            appointmentTime: editApptTime.trim(),
            cptCode: editApptCpt.trim(),
            serviceType: editApptService.trim(),
            telehealth: editApptTelehealth,
            status: editApptStatus,
            notes: editApptNotes.trim(),
          }),
        });
        onNotify(`Updated appointment for ${a.patientName}.`, 'success');
      } else {
        const p = editTarget.record;
        if (!editPtName.trim()) {
          onNotify('Patient full name is required.', 'error');
          setIsSavingEdit(false);
          return;
        }
        await apiJson<Patient>(`/api/patients/${p.id}`, {
          method: 'PUT',
          body: JSON.stringify({
            fullName: editPtName.trim(),
            dob: editPtDob.trim(),
            phone: editPtPhone.trim(),
            email: editPtEmail.trim(),
            dbnId: editPtDbn.trim(),
            dodId: editPtDod.trim(),
            insurancePlan: editPtInsurance.trim(),
            groupNumber: editPtGroup.trim(),
            primaryIcd10: editPtIcd.trim(),
            primaryDxDesc: editPtDxDesc.trim(),
            clinicalNotes: editPtNotes.trim(),
          }),
        });
        onNotify(`Updated patient record for ${editPtName.trim()}.`, 'success');
      }
      await onRefreshAll();
      setEditTarget(null);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to save changes.', 'error');
    } finally {
      setIsSavingEdit(false);
    }
  };

  const showClaims = scopeFilter === 'all' || scopeFilter === 'claims';
  const showAppointments = scopeFilter === 'all' || scopeFilter === 'appointments';
  const showPatients = scopeFilter === 'all' || scopeFilter === 'patients';

  return (
    <div className="space-y-6">
      {/* Provider Identity Strip */}
      <div className="bg-white border border-slate-200 rounded-lg px-6 py-4 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div>
          <h1 className="font-display text-xl font-bold text-slate-900 tracking-tight">
            {settings?.renderingProviderName || 'Dr. Jason Smith, PsyD'} —{' '}
            {settings?.practiceName || 'Sky Therapist MSO LLC'}
          </h1>
          <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-600 font-mono tabular-nums">
            <span>NPI {settings?.npi || '1689363368'}</span>
            <span aria-hidden="true" className="text-slate-300">
              ·
            </span>
            <span>TIN {settings?.tin || '923614318'}</span>
            <span aria-hidden="true" className="text-slate-300">
              ·
            </span>
            <span className="font-sans">
              {settings?.address || '5960 South Land Park Drive, Sacramento, CA 95822'}
            </span>
            <span aria-hidden="true" className="text-slate-300">
              ·
            </span>
            <span>{settings?.phone || '463-666-0887'}</span>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={() => onNavigate('patients')}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
          >
            <Upload className="w-3.5 h-3.5" />
            Import Referral PDF
          </button>
          <button
            type="button"
            onClick={() => onNavigate('inbox')}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
          >
            <Mail className="w-3.5 h-3.5" />
            ScheduleVet Inbox
          </button>
          <button
            type="button"
            onClick={() => {
              if (submitOpen) {
                setSubmitOpen(false);
              } else {
                openQuickSubmit('claim');
              }
            }}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-[#0369A1] rounded hover:bg-[#075985] transition-colors whitespace-nowrap shrink-0"
          >
            <Plus className="w-3.5 h-3.5" />
            {submitOpen ? 'Close Submit Form' : 'Submit Record'}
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
          <p className="mt-1 text-xs text-slate-500 font-mono tabular-nums">
            Across {summary?.totalPatients ?? 0} patients on file
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-5">
          <p className="text-xs font-medium text-slate-500">Scheduled & Completed Visits</p>
          <p className="mt-2 font-mono text-2xl font-semibold text-slate-900 tabular-nums">
            {summary?.upcomingAppointments ?? 0}
          </p>
          <p className="mt-1 text-xs text-slate-500 font-mono tabular-nums">
            {summary?.remindersSentCount ?? 0} Google Voice reminders logged
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-5">
          <p className="text-xs font-medium text-slate-500">Superbills Ready / Draft</p>
          <p className="mt-2 font-mono text-2xl font-semibold text-[#0369A1] tabular-nums">
            {summary?.readyClaimsCount ?? 0}
          </p>
          <p className="mt-1 text-xs text-slate-500 font-mono tabular-nums">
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

      {/* Unified Search, Filter & Submit Command Bar */}
      <section className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center gap-3">
          <div className="relative flex-1 min-w-0">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search patients, claim #, TriWest auth #, CPT code, ICD-10, phone, or date..."
              aria-label="Search dashboard records"
              className="w-full pl-10 pr-9 py-2.5 text-sm text-slate-900 bg-slate-50 border border-slate-300 rounded-md focus:outline-none focus:bg-white focus:border-[#0369A1] transition-colors"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                aria-label="Clear search"
                className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <div className="inline-flex items-center p-1 bg-slate-100 rounded-md">
              {(
                [
                  { id: 'all', label: `All (${totalMatches})` },
                  { id: 'claims', label: `Claims (${filteredClaims.length})` },
                  { id: 'appointments', label: `Visits (${filteredAppointments.length})` },
                  { id: 'patients', label: `Patients (${filteredPatients.length})` },
                ] as Array<{ id: ScopeFilter; label: string }>
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setScopeFilter(tab.id)}
                  className={`px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 tabular-nums ${
                    scopeFilter === tab.id
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              aria-label="Filter by status"
              className="px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md focus:outline-none focus:border-[#0369A1]"
            >
              <option value="all">All Statuses</option>
              <option value="pending_claims">Claims: Draft / Ready</option>
              <option value="submitted_claims">Claims: Submitted / Paid</option>
              <option value="scheduled">Visits: Scheduled</option>
              <option value="completed">Visits: Completed</option>
              <option value="billed">Visits: Billed</option>
              <option value="cancelled">Visits: Cancelled</option>
            </select>
          </div>
        </div>

        {(normalizedQuery || statusFilter !== 'all') && (
          <div className="flex items-center justify-between text-xs text-slate-500 pt-1 border-t border-slate-100">
            <span className="tabular-nums">
              Showing {filteredClaims.length} claim(s) · {filteredAppointments.length} visit(s) ·{' '}
              {filteredPatients.length} patient(s)
              {normalizedQuery ? ` for "${searchQuery.trim()}"` : ''}
            </span>
            <button
              type="button"
              onClick={() => {
                setSearchQuery('');
                setStatusFilter('all');
                setScopeFilter('all');
              }}
              className="text-[#0369A1] font-medium hover:underline whitespace-nowrap"
            >
              Reset filters
            </button>
          </div>
        )}

        {/* Quick Submit Inline Workspace */}
        {submitOpen && (
          <div className="pt-4 border-t border-slate-200 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h2 className="font-display text-sm font-semibold text-slate-900">
                  Quick Submit to SkyBill
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Create and submit a claim superbill, log an appointment, or add a patient directly from the dashboard.
                </p>
              </div>
              <div className="inline-flex items-center p-1 bg-slate-100 rounded-md self-start">
                {(
                  [
                    { id: 'claim', label: 'Submit Claim' },
                    { id: 'appointment', label: 'Log Visit' },
                    { id: 'patient', label: 'Add Patient' },
                  ] as Array<{ id: SubmitMode; label: string }>
                ).map((mode) => (
                  <button
                    key={mode.id}
                    type="button"
                    onClick={() => openQuickSubmit(mode.id)}
                    className={`px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
                      submitMode === mode.id
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {mode.label}
                  </button>
                ))}
              </div>
            </div>

            {submitMode === 'claim' && (
              <div className="space-y-4">
                <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Patient
                    </label>
                    <select
                      value={claimPatientId || patients[0]?.id || 0}
                      onChange={(e) => handleSelectClaimPatient(Number(e.target.value))}
                      className="w-full px-3 py-2 text-xs text-slate-900 bg-white border border-slate-300 rounded-md focus:outline-none focus:border-[#0369A1]"
                    >
                      {patients.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.fullName} {p.primaryIcd10 ? `(${p.primaryIcd10})` : ''}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Rate Track
                    </label>
                    <select
                      value={claimRateTrack}
                      onChange={(e) =>
                        handleSelectClaimTrack(e.target.value as 'therapy_65' | 'med_mgmt_60')
                      }
                      className="w-full px-3 py-2 text-xs text-slate-900 bg-white border border-slate-300 rounded-md focus:outline-none focus:border-[#0369A1]"
                    >
                      <option value="therapy_65">Therapy ($65/hr)</option>
                      <option value="med_mgmt_60">Med Management (60% CMS)</option>
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      CPT Code & Payout
                    </label>
                    <select
                      value={selectedRateEntry?.cptCode || claimCpt}
                      onChange={(e) => setClaimCpt(e.target.value)}
                      className="w-full px-3 py-2 text-xs font-mono text-slate-900 bg-white border border-slate-300 rounded-md focus:outline-none focus:border-[#0369A1]"
                    >
                      {activeRateOptions.map((r) => (
                        <option key={r.id} value={r.cptCode}>
                          {r.cptCode} — ${r.providerPayout.toFixed(2)} ({r.description.slice(0, 38)})
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Service Date
                    </label>
                    <input
                      type="date"
                      value={claimServiceDate}
                      onChange={(e) => setClaimServiceDate(e.target.value)}
                      className="w-full px-3 py-2 text-xs font-mono text-slate-900 bg-white border border-slate-300 rounded-md focus:outline-none focus:border-[#0369A1]"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      TriWest Auth #
                    </label>
                    <input
                      type="text"
                      value={claimAuthOverride}
                      onChange={(e) => setClaimAuthOverride(e.target.value)}
                      placeholder="Auto-filled from referral"
                      className="w-full px-3 py-2 text-xs font-mono text-slate-900 bg-white border border-slate-300 rounded-md focus:outline-none focus:border-[#0369A1]"
                    />
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <Dsm5CodeSelector
                        label="Primary DSM-5 / ICD-10"
                        value={claimIcdOverride}
                        onChange={(code) => setClaimIcdOverride(code)}
                        dsm5Codes={dsm5Codes}
                        placeholder="F43.12, R45.82"
                        compact
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        Units
                      </label>
                      <input
                        type="number"
                        min={1}
                        max={8}
                        value={claimUnits}
                        onChange={(e) => setClaimUnits(Number(e.target.value))}
                        className="w-full px-3 py-2 text-xs font-mono text-slate-900 bg-white border border-slate-300 rounded-md focus:outline-none focus:border-[#0369A1]"
                      />
                    </div>
                  </div>
                </div>

                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-1">
                  <div className="flex flex-wrap items-center gap-4">
                    <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={claimTelehealth}
                        onChange={(e) => setClaimTelehealth(e.target.checked)}
                        className="rounded border-slate-300 text-[#0369A1]"
                      />
                      Telehealth (Modifier 95)
                    </label>
                    <input
                      type="text"
                      value={claimNotes}
                      onChange={(e) => setClaimNotes(e.target.value)}
                      placeholder="Optional billing note..."
                      className="px-3 py-1.5 text-xs text-slate-900 bg-white border border-slate-300 rounded-md focus:outline-none focus:border-[#0369A1] w-56"
                    />
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      disabled={isSubmitting}
                      onClick={() => void handleQuickSubmitClaim(false)}
                      className="px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded hover:bg-slate-50 whitespace-nowrap"
                    >
                      Save Ready Draft
                    </button>
                    <button
                      type="button"
                      disabled={isSubmitting}
                      onClick={() => void handleQuickSubmitClaim(true)}
                      className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-[#0369A1] rounded hover:bg-[#075985] whitespace-nowrap"
                    >
                      <Send className="w-3.5 h-3.5" />
                      {isSubmitting ? 'Submitting...' : 'Submit Claim'}
                    </button>
                  </div>
                </div>
              </div>
            )}

            {submitMode === 'appointment' && (
              <form onSubmit={(e) => void handleQuickSubmitAppointment(e)} className="space-y-4">
                <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Patient
                    </label>
                    <select
                      value={apptPatientId || patients[0]?.id || 0}
                      onChange={(e) => setApptPatientId(Number(e.target.value))}
                      className="w-full px-3 py-2 text-xs text-slate-900 bg-white border border-slate-300 rounded-md focus:outline-none focus:border-[#0369A1]"
                    >
                      {patients.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.fullName}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        Date
                      </label>
                      <input
                        type="date"
                        required
                        value={apptDate}
                        onChange={(e) => setApptDate(e.target.value)}
                        className="w-full px-3 py-2 text-xs font-mono text-slate-900 bg-white border border-slate-300 rounded-md focus:outline-none focus:border-[#0369A1]"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        Time
                      </label>
                      <input
                        type="time"
                        value={apptTime}
                        onChange={(e) => setApptTime(e.target.value)}
                        className="w-full px-3 py-2 text-xs font-mono text-slate-900 bg-white border border-slate-300 rounded-md focus:outline-none focus:border-[#0369A1]"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        CPT Code
                      </label>
                      <input
                        type="text"
                        value={apptCpt}
                        onChange={(e) => setApptCpt(e.target.value)}
                        className="w-full px-3 py-2 text-xs font-mono text-slate-900 bg-white border border-slate-300 rounded-md focus:outline-none focus:border-[#0369A1]"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        Status
                      </label>
                      <select
                        value={apptStatus}
                        onChange={(e) => setApptStatus(e.target.value as Appointment['status'])}
                        className="w-full px-3 py-2 text-xs text-slate-900 bg-white border border-slate-300 rounded-md focus:outline-none focus:border-[#0369A1]"
                      >
                        <option value="scheduled">Scheduled</option>
                        <option value="completed">Completed</option>
                        <option value="billed">Billed</option>
                        <option value="cancelled">Cancelled</option>
                      </select>
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Service Type
                    </label>
                    <input
                      type="text"
                      value={apptServiceType}
                      onChange={(e) => setApptServiceType(e.target.value)}
                      className="w-full px-3 py-2 text-xs text-slate-900 bg-white border border-slate-300 rounded-md focus:outline-none focus:border-[#0369A1]"
                    />
                  </div>

                  <div className="md:col-span-2">
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Visit Notes
                    </label>
                    <input
                      type="text"
                      value={apptNotes}
                      onChange={(e) => setApptNotes(e.target.value)}
                      placeholder="Optional visit notes..."
                      className="w-full px-3 py-2 text-xs text-slate-900 bg-white border border-slate-300 rounded-md focus:outline-none focus:border-[#0369A1]"
                    />
                  </div>
                </div>

                <div className="flex items-center justify-between gap-3">
                  <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={apptTelehealth}
                      onChange={(e) => setApptTelehealth(e.target.checked)}
                      className="rounded border-slate-300 text-[#0369A1]"
                    />
                    Telehealth Visit
                  </label>
                  <button
                    type="submit"
                    disabled={isSubmitting}
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-[#0369A1] rounded hover:bg-[#075985] whitespace-nowrap"
                  >
                    <Check className="w-3.5 h-3.5" />
                    {isSubmitting ? 'Saving...' : 'Save Appointment'}
                  </button>
                </div>
              </form>
            )}

            {submitMode === 'patient' && (
              <form onSubmit={(e) => void handleQuickSubmitPatient(e)} className="space-y-4">
                <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Full Name
                    </label>
                    <input
                      type="text"
                      required
                      value={ptFullName}
                      onChange={(e) => setPtFullName(e.target.value)}
                      placeholder="e.g. JANE DOE"
                      className="w-full px-3 py-2 text-xs text-slate-900 bg-white border border-slate-300 rounded-md focus:outline-none focus:border-[#0369A1]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Date of Birth
                    </label>
                    <input
                      type="text"
                      value={ptDob}
                      onChange={(e) => setPtDob(e.target.value)}
                      placeholder="MM/DD/YYYY"
                      className="w-full px-3 py-2 text-xs font-mono text-slate-900 bg-white border border-slate-300 rounded-md focus:outline-none focus:border-[#0369A1]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Phone Number
                    </label>
                    <input
                      type="text"
                      value={ptPhone}
                      onChange={(e) => setPtPhone(e.target.value)}
                      placeholder="e.g. 916-555-0192"
                      className="w-full px-3 py-2 text-xs font-mono text-slate-900 bg-white border border-slate-300 rounded-md focus:outline-none focus:border-[#0369A1]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      DBN ID / DoD ID
                    </label>
                    <div className="grid grid-cols-2 gap-2">
                      <input
                        type="text"
                        value={ptDbnId}
                        onChange={(e) => setPtDbnId(e.target.value)}
                        placeholder="DBN ID"
                        className="w-full px-3 py-2 text-xs font-mono text-slate-900 bg-white border border-slate-300 rounded-md focus:outline-none focus:border-[#0369A1]"
                      />
                      <input
                        type="text"
                        value={ptDodId}
                        onChange={(e) => setPtDodId(e.target.value)}
                        placeholder="DoD ID"
                        className="w-full px-3 py-2 text-xs font-mono text-slate-900 bg-white border border-slate-300 rounded-md focus:outline-none focus:border-[#0369A1]"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Insurance Plan
                    </label>
                    <input
                      type="text"
                      value={ptInsurancePlan}
                      onChange={(e) => setPtInsurancePlan(e.target.value)}
                      className="w-full px-3 py-2 text-xs text-slate-900 bg-white border border-slate-300 rounded-md focus:outline-none focus:border-[#0369A1]"
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <Dsm5CodeSelector
                        label="Primary DSM-5 / ICD-10"
                        value={ptPrimaryIcd10}
                        onChange={(code, matched) => {
                          setPtPrimaryIcd10(code);
                          if (matched) setPtPrimaryDxDesc(matched.dsm5Label);
                        }}
                        dsm5Codes={dsm5Codes}
                        placeholder="F41.1, F43.12"
                        compact
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        Diagnosis
                      </label>
                      <input
                        type="text"
                        value={ptPrimaryDxDesc}
                        onChange={(e) => setPtPrimaryDxDesc(e.target.value)}
                        placeholder="Description"
                        className="w-full px-3 py-2 text-xs text-slate-900 bg-white border border-slate-300 rounded-md focus:outline-none focus:border-[#0369A1]"
                      />
                    </div>
                  </div>
                </div>

                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="flex flex-1 gap-2">
                    <input
                      type="email"
                      value={ptEmail}
                      onChange={(e) => setPtEmail(e.target.value)}
                      placeholder="Email (optional)"
                      className="px-3 py-2 text-xs text-slate-900 bg-white border border-slate-300 rounded-md focus:outline-none focus:border-[#0369A1] w-52"
                    />
                    <input
                      type="text"
                      value={ptClinicalNotes}
                      onChange={(e) => setPtClinicalNotes(e.target.value)}
                      placeholder="Clinical notes (optional)"
                      className="flex-1 px-3 py-2 text-xs text-slate-900 bg-white border border-slate-300 rounded-md focus:outline-none focus:border-[#0369A1]"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={isSubmitting}
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-[#0369A1] rounded hover:bg-[#075985] whitespace-nowrap shrink-0"
                  >
                    <Check className="w-3.5 h-3.5" />
                    {isSubmitting ? 'Saving...' : 'Save Patient'}
                  </button>
                </div>
              </form>
            )}
          </div>
        )}
      </section>

      {/* Tricare West Claims & Superbills Table */}
      {showClaims && (
        <section className="bg-white border border-slate-200 rounded-lg overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-4">
            <div>
              <h2 className="font-display text-base font-semibold text-slate-900">
                Tricare West Superbill Claims & Portal Sync
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Submit ready claims directly to portal.skytherapist.io, edit claim details inline, or export print-ready Superbill PDFs.
              </p>
            </div>
            <div className="flex items-center gap-3 shrink-0">
              {onOpenShareFileSettings && (
                <button
                  type="button"
                  onClick={onOpenShareFileSettings}
                  className="inline-flex items-center gap-1 text-xs font-medium text-slate-700 hover:text-[#0369A1] whitespace-nowrap shrink-0"
                >
                  <CloudUpload className="w-3.5 h-3.5" />
                  ShareFile FTP Queue
                </button>
              )}
              <button
                type="button"
                onClick={() => onNavigate('superbills')}
                className="inline-flex items-center gap-1 text-xs font-medium text-[#0369A1] hover:underline whitespace-nowrap shrink-0"
              >
                Full Superbill Builder
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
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
                  <th className="py-2.5 px-6 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 text-sm">
                {filteredClaims.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-10 px-6 text-center text-slate-500 text-sm">
                      {normalizedQuery || statusFilter !== 'all'
                        ? 'No claims match your current search or status filter.'
                        : 'No Superbill claims created yet. Use Submit Record above to create your first claim.'}
                    </td>
                  </tr>
                ) : (
                  filteredClaims.map((claim) => {
                    const st = CLAIM_STATUS_LABEL[claim.status];
                    const ps = PORTAL_SYNC_LABEL[claim.portalSyncStatus];
                    const canSubmit = claim.status === 'draft' || claim.status === 'ready';
                    return (
                      <tr key={claim.id} className="hover:bg-slate-50/80 transition-colors">
                        <td className="py-3 px-6 font-mono text-xs font-medium text-slate-900 tabular-nums whitespace-nowrap">
                          <div>{claim.claimNumber}</div>
                          {claim.portalClaimRef && (
                            <div className="text-[11px] text-slate-500">{claim.portalClaimRef}</div>
                          )}
                        </td>
                        <td className="py-3 px-4">
                          <div className="font-medium text-slate-900">{claim.patientName}</div>
                          <div className="text-xs text-slate-500 font-mono tabular-nums">
                            Auth {claim.authNumber || '—'} · DX {claim.primaryIcd10 || '—'} ·{' '}
                            {claim.lineItems.length} line(s)
                          </div>
                        </td>
                        <td className="py-3 px-4 text-xs text-slate-700 whitespace-nowrap">
                          {claim.rateTrack === 'med_mgmt_60'
                            ? 'Med Mgmt (60% CMS)'
                            : 'Therapy ($65/hr)'}
                        </td>
                        <td className="py-3 px-4 text-right font-mono text-xs text-slate-900 tabular-nums whitespace-nowrap">
                          ${claim.totalBilled.toFixed(2)}
                        </td>
                        <td className="py-3 px-4 text-right font-mono text-xs font-medium text-emerald-700 tabular-nums whitespace-nowrap">
                          ${claim.estimatedPayout.toFixed(2)}
                        </td>
                        <td className="py-3 px-4 text-xs whitespace-nowrap">
                          <div>
                            <span className={st.cls}>{st.label}</span>
                            <span className="text-slate-300 mx-1.5">·</span>
                            <span className={ps.cls}>{ps.label}</span>
                          </div>
                          {claim.sharefileUploadStatus === 'uploaded' && (
                            <div
                              title={claim.sharefileRemotePath || 'Uploaded to ShareFile'}
                              className="text-[11px] text-emerald-700 font-mono mt-0.5 truncate max-w-[200px]"
                            >
                              ShareFile: {claim.sharefileRemotePath || 'Uploaded'}
                            </div>
                          )}
                          {claim.sharefileUploadStatus === 'failed' && (
                            <div className="text-[11px] text-red-700 mt-0.5">
                              ShareFile FTP failed
                            </div>
                          )}
                        </td>
                        <td className="py-3 px-6 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1.5">
                            {canSubmit && (
                              <button
                                type="button"
                                disabled={submittingClaimId === claim.id}
                                onClick={() => void handleQuickSubmitExistingClaim(claim)}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-white bg-[#0369A1] rounded hover:bg-[#075985] whitespace-nowrap"
                              >
                                <Send className="w-3 h-3" />
                                {submittingClaimId === claim.id ? 'Submitting...' : 'Submit'}
                              </button>
                            )}
                            <button
                              type="button"
                              disabled={uploadingSharefileClaimId === claim.id}
                              onClick={() => void handleQuickShareFileUpload(claim)}
                              title="Upload Superbill PDF to ShareFile Implicit FTPS (Port 990)"
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-[#0369A1] bg-white border border-slate-300 rounded hover:bg-slate-50 whitespace-nowrap disabled:opacity-60"
                            >
                              <CloudUpload className="w-3 h-3" />
                              {uploadingSharefileClaimId === claim.id
                                ? 'Uploading...'
                                : claim.sharefileUploadStatus === 'uploaded'
                                  ? 'Re-Upload'
                                  : 'ShareFile'}
                            </button>
                            <button
                              type="button"
                              onClick={() => openEditClaim(claim)}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded hover:bg-slate-50 whitespace-nowrap"
                            >
                              <Pencil className="w-3 h-3" />
                              Edit
                            </button>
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
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded hover:bg-slate-50 whitespace-nowrap"
                            >
                              <Printer className="w-3 h-3" />
                              PDF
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
      )}

      {/* ScheduleVet & Clinical Appointments Table */}
      {showAppointments && (
        <section className="bg-white border border-slate-200 rounded-lg overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-4">
            <div>
              <h2 className="font-display text-base font-semibold text-slate-900">
                ScheduleVet & Clinical Appointments
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Edit visit schedules, open referral PDFs, send Google Voice reminders, or bill visits into Superbills.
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
                {filteredAppointments.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-10 px-6 text-center text-slate-500 text-sm">
                      {normalizedQuery || statusFilter !== 'all'
                        ? 'No appointments match your current search or status filter.'
                        : 'No appointments recorded yet. Use Submit Record above or sync ScheduleVet emails.'}
                    </td>
                  </tr>
                ) : (
                  filteredAppointments.map((appt) => {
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
                          {appt.authNumber ? `Auth ${appt.authNumber}` : 'Pending Referral'} · CPT{' '}
                          {appt.cptCode}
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
                              {appt.attachmentFilename || 'No PDF attached'}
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
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => openEditAppointment(appt)}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded hover:bg-slate-50 whitespace-nowrap"
                            >
                              <Pencil className="w-3 h-3" />
                              Edit
                            </button>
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
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded hover:bg-slate-50 whitespace-nowrap"
                            >
                              <PhoneCall className="w-3 h-3" />
                              Voice / SMS
                            </button>
                            <button
                              type="button"
                              onClick={() => onStartSuperbillFromAppointment(appt)}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-white bg-[#0369A1] rounded hover:bg-[#075985] whitespace-nowrap"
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
      )}

      {/* Patients Directory Table */}
      {showPatients && (
        <section className="bg-white border border-slate-200 rounded-lg overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-4">
            <div>
              <h2 className="font-display text-base font-semibold text-slate-900">
                Patients & TriWest Authorizations
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Search patients by name, DBN/DoD ID, diagnosis, or phone—and edit records directly.
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('patients')}
              className="inline-flex items-center gap-1 text-xs font-medium text-[#0369A1] hover:underline whitespace-nowrap shrink-0"
            >
              All Patients & Referrals
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-medium text-slate-500">
                  <th className="py-2.5 px-6">Patient</th>
                  <th className="py-2.5 px-4">DOB / Phone</th>
                  <th className="py-2.5 px-4">Insurance & IDs</th>
                  <th className="py-2.5 px-4">Primary DX / Auth</th>
                  <th className="py-2.5 px-6 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 text-sm">
                {filteredPatients.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-10 px-6 text-center text-slate-500 text-sm">
                      {normalizedQuery
                        ? 'No patients match your current search.'
                        : 'No patients on file yet.'}
                    </td>
                  </tr>
                ) : (
                  filteredPatients.map((patient) => {
                    const auth = authByPatient.get(patient.id);
                    return (
                      <tr key={patient.id} className="hover:bg-slate-50/80 transition-colors">
                        <td className="py-3 px-6">
                          <div className="font-medium text-slate-900">{patient.fullName}</div>
                          {patient.email && (
                            <div className="text-xs text-slate-500">{patient.email}</div>
                          )}
                        </td>
                        <td className="py-3 px-4 font-mono text-xs text-slate-700 tabular-nums whitespace-nowrap">
                          <div>{patient.dob || '—'}</div>
                          <div className="text-slate-500">{patient.phone || 'No phone'}</div>
                        </td>
                        <td className="py-3 px-4 text-xs text-slate-700">
                          <div>{patient.insurancePlan || 'TRICARE West'}</div>
                          <div className="font-mono text-slate-500 tabular-nums">
                            {patient.dbnId ? `DBN ${patient.dbnId}` : 'No DBN'}
                            {patient.groupNumber ? ` · ${patient.groupNumber}` : ''}
                          </div>
                        </td>
                        <td className="py-3 px-4 text-xs text-slate-700">
                          <div className="font-mono tabular-nums">
                            {patient.primaryIcd10 || '—'}
                            {patient.primaryDxDesc ? ` · ${patient.primaryDxDesc}` : ''}
                          </div>
                          <div className="font-mono text-slate-500 tabular-nums">
                            {auth ? `Auth ${auth.triwestRefNumber} (${auth.status})` : 'No active auth'}
                          </div>
                        </td>
                        <td className="py-3 px-6 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => openEditPatient(patient)}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded hover:bg-slate-50 whitespace-nowrap"
                            >
                              <Pencil className="w-3 h-3" />
                              Edit
                            </button>
                            <button
                              type="button"
                              onClick={() => onStartSuperbillForPatient(patient, auth)}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-white bg-[#0369A1] rounded hover:bg-[#075985] whitespace-nowrap"
                            >
                              New Claim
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
      )}

      {/* Inline Edit Modal (Claim / Appointment / Patient) */}
      {editTarget && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="bg-white border border-slate-200 rounded-lg w-full max-w-xl overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-4">
              <div>
                <h2 className="font-display text-base font-semibold text-slate-900">
                  {editTarget.kind === 'claim'
                    ? `Edit Claim ${editTarget.record.claimNumber}`
                    : editTarget.kind === 'appointment'
                    ? `Edit Appointment — ${editTarget.record.patientName}`
                    : `Edit Patient — ${editTarget.record.fullName}`}
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Changes save immediately to SkyBill&apos;s SQLite database.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditTarget(null)}
                aria-label="Close edit modal"
                className="p-1 text-slate-400 hover:text-slate-700 rounded"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={(e) => void handleSaveEdit(e)} className="p-6 space-y-4">
              {editTarget.kind === 'claim' && (
                <>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        Claim Status
                      </label>
                      <select
                        value={editClaimStatus}
                        onChange={(e) => setEditClaimStatus(e.target.value as Claim['status'])}
                        className="w-full px-3 py-2 text-xs text-slate-900 bg-white border border-slate-300 rounded-md focus:outline-none focus:border-[#0369A1]"
                      >
                        <option value="draft">Draft</option>
                        <option value="ready">Ready to Submit</option>
                        <option value="submitted">Submitted</option>
                        <option value="paid">Paid</option>
                        <option value="denied">Denied</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        Portal Sync Status
                      </label>
                      <select
                        value={editClaimPortalStatus}
                        onChange={(e) =>
                          setEditClaimPortalStatus(e.target.value as Claim['portalSyncStatus'])
                        }
                        className="w-full px-3 py-2 text-xs text-slate-900 bg-white border border-slate-300 rounded-md focus:outline-none focus:border-[#0369A1]"
                      >
                        <option value="not_synced">Not Synced</option>
                        <option value="queued">Queued</option>
                        <option value="synced">Synced to Portal</option>
                        <option value="needs_review">Needs Review</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        TriWest Auth #
                      </label>
                      <input
                        type="text"
                        value={editClaimAuth}
                        onChange={(e) => setEditClaimAuth(e.target.value)}
                        className="w-full px-3 py-2 text-xs font-mono text-slate-900 bg-white border border-slate-300 rounded-md focus:outline-none focus:border-[#0369A1]"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        Portal Claim Reference
                      </label>
                      <input
                        type="text"
                        value={editClaimPortalRef}
                        onChange={(e) => setEditClaimPortalRef(e.target.value)}
                        placeholder="e.g. SKY-123456"
                        className="w-full px-3 py-2 text-xs font-mono text-slate-900 bg-white border border-slate-300 rounded-md focus:outline-none focus:border-[#0369A1]"
                      />
                    </div>
                    <div>
                      <Dsm5CodeSelector
                        label="Primary DSM-5 / ICD-10 (A)"
                        value={editClaimIcd1}
                        onChange={(code) => setEditClaimIcd1(code)}
                        dsm5Codes={dsm5Codes}
                        placeholder="F43.12, R45.82"
                        compact
                      />
                    </div>
                    <div>
                      <Dsm5CodeSelector
                        label="Secondary DSM-5 / ICD-10 (B)"
                        value={editClaimIcd2}
                        onChange={(code) => setEditClaimIcd2(code)}
                        dsm5Codes={dsm5Codes}
                        placeholder="F41.1, F32.1"
                        compact
                      />
                    </div>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Treatment Progress Summary
                    </label>
                    <input
                      type="text"
                      value={editClaimProgress}
                      onChange={(e) => setEditClaimProgress(e.target.value)}
                      className="w-full px-3 py-2 text-xs text-slate-900 bg-white border border-slate-300 rounded-md focus:outline-none focus:border-[#0369A1]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Claim Notes
                    </label>
                    <textarea
                      rows={2}
                      value={editClaimNotes}
                      onChange={(e) => setEditClaimNotes(e.target.value)}
                      className="w-full px-3 py-2 text-xs text-slate-900 bg-white border border-slate-300 rounded-md focus:outline-none focus:border-[#0369A1]"
                    />
                  </div>
                  <div className="pt-1 flex items-center justify-between text-xs">
                    <button
                      type="button"
                      onClick={() => {
                        const id = editTarget.record.id;
                        setEditTarget(null);
                        onOpenClaim(id);
                      }}
                      className="text-[#0369A1] font-medium hover:underline"
                    >
                      Edit CPT line items in Superbill Builder
                    </button>
                  </div>
                </>
              )}

              {editTarget.kind === 'appointment' && (
                <>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        Appointment Date
                      </label>
                      <input
                        type="date"
                        required
                        value={editApptDate}
                        onChange={(e) => setEditApptDate(e.target.value)}
                        className="w-full px-3 py-2 text-xs font-mono text-slate-900 bg-white border border-slate-300 rounded-md focus:outline-none focus:border-[#0369A1]"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        Appointment Time
                      </label>
                      <input
                        type="time"
                        value={editApptTime}
                        onChange={(e) => setEditApptTime(e.target.value)}
                        className="w-full px-3 py-2 text-xs font-mono text-slate-900 bg-white border border-slate-300 rounded-md focus:outline-none focus:border-[#0369A1]"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        CPT Code
                      </label>
                      <input
                        type="text"
                        value={editApptCpt}
                        onChange={(e) => setEditApptCpt(e.target.value)}
                        className="w-full px-3 py-2 text-xs font-mono text-slate-900 bg-white border border-slate-300 rounded-md focus:outline-none focus:border-[#0369A1]"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        Status
                      </label>
                      <select
                        value={editApptStatus}
                        onChange={(e) => setEditApptStatus(e.target.value as Appointment['status'])}
                        className="w-full px-3 py-2 text-xs text-slate-900 bg-white border border-slate-300 rounded-md focus:outline-none focus:border-[#0369A1]"
                      >
                        <option value="scheduled">Scheduled</option>
                        <option value="completed">Completed</option>
                        <option value="billed">Billed</option>
                        <option value="cancelled">Cancelled</option>
                      </select>
                    </div>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Service Type
                    </label>
                    <input
                      type="text"
                      value={editApptService}
                      onChange={(e) => setEditApptService(e.target.value)}
                      className="w-full px-3 py-2 text-xs text-slate-900 bg-white border border-slate-300 rounded-md focus:outline-none focus:border-[#0369A1]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Visit Notes
                    </label>
                    <textarea
                      rows={2}
                      value={editApptNotes}
                      onChange={(e) => setEditApptNotes(e.target.value)}
                      className="w-full px-3 py-2 text-xs text-slate-900 bg-white border border-slate-300 rounded-md focus:outline-none focus:border-[#0369A1]"
                    />
                  </div>
                  <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={editApptTelehealth}
                      onChange={(e) => setEditApptTelehealth(e.target.checked)}
                      className="rounded border-slate-300 text-[#0369A1]"
                    />
                    Telehealth Visit
                  </label>
                </>
              )}

              {editTarget.kind === 'patient' && (
                <>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        Full Name
                      </label>
                      <input
                        type="text"
                        required
                        value={editPtName}
                        onChange={(e) => setEditPtName(e.target.value)}
                        className="w-full px-3 py-2 text-xs text-slate-900 bg-white border border-slate-300 rounded-md focus:outline-none focus:border-[#0369A1]"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        Date of Birth
                      </label>
                      <input
                        type="text"
                        value={editPtDob}
                        onChange={(e) => setEditPtDob(e.target.value)}
                        className="w-full px-3 py-2 text-xs font-mono text-slate-900 bg-white border border-slate-300 rounded-md focus:outline-none focus:border-[#0369A1]"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        Phone
                      </label>
                      <input
                        type="text"
                        value={editPtPhone}
                        onChange={(e) => setEditPtPhone(e.target.value)}
                        className="w-full px-3 py-2 text-xs font-mono text-slate-900 bg-white border border-slate-300 rounded-md focus:outline-none focus:border-[#0369A1]"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        Email
                      </label>
                      <input
                        type="email"
                        value={editPtEmail}
                        onChange={(e) => setEditPtEmail(e.target.value)}
                        className="w-full px-3 py-2 text-xs text-slate-900 bg-white border border-slate-300 rounded-md focus:outline-none focus:border-[#0369A1]"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        DBN ID
                      </label>
                      <input
                        type="text"
                        value={editPtDbn}
                        onChange={(e) => setEditPtDbn(e.target.value)}
                        className="w-full px-3 py-2 text-xs font-mono text-slate-900 bg-white border border-slate-300 rounded-md focus:outline-none focus:border-[#0369A1]"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        DoD ID
                      </label>
                      <input
                        type="text"
                        value={editPtDod}
                        onChange={(e) => setEditPtDod(e.target.value)}
                        className="w-full px-3 py-2 text-xs font-mono text-slate-900 bg-white border border-slate-300 rounded-md focus:outline-none focus:border-[#0369A1]"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        Insurance Plan
                      </label>
                      <input
                        type="text"
                        value={editPtInsurance}
                        onChange={(e) => setEditPtInsurance(e.target.value)}
                        className="w-full px-3 py-2 text-xs text-slate-900 bg-white border border-slate-300 rounded-md focus:outline-none focus:border-[#0369A1]"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        Group / DMIS
                      </label>
                      <input
                        type="text"
                        value={editPtGroup}
                        onChange={(e) => setEditPtGroup(e.target.value)}
                        className="w-full px-3 py-2 text-xs font-mono text-slate-900 bg-white border border-slate-300 rounded-md focus:outline-none focus:border-[#0369A1]"
                      />
                    </div>
                    <div>
                      <Dsm5CodeSelector
                        label="Primary DSM-5 / ICD-10"
                        value={editPtIcd}
                        onChange={(code, matched) => {
                          setEditPtIcd(code);
                          if (matched) setEditPtDxDesc(matched.dsm5Label);
                        }}
                        dsm5Codes={dsm5Codes}
                        placeholder="F43.12, F41.1"
                        compact
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        Primary Diagnosis Description
                      </label>
                      <input
                        type="text"
                        value={editPtDxDesc}
                        onChange={(e) => setEditPtDxDesc(e.target.value)}
                        className="w-full px-3 py-2 text-xs text-slate-900 bg-white border border-slate-300 rounded-md focus:outline-none focus:border-[#0369A1]"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Clinical Notes
                    </label>
                    <textarea
                      rows={3}
                      value={editPtNotes}
                      onChange={(e) => setEditPtNotes(e.target.value)}
                      className="w-full px-3 py-2 text-xs text-slate-900 bg-white border border-slate-300 rounded-md focus:outline-none focus:border-[#0369A1]"
                    />
                  </div>
                </>
              )}

              <div className="pt-3 border-t border-slate-200 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setEditTarget(null)}
                  className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSavingEdit}
                  className="px-4 py-2 text-xs font-medium text-white bg-[#0369A1] rounded hover:bg-[#075985]"
                >
                  {isSavingEdit ? 'Saving...' : 'Save Changes'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
