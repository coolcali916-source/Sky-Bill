import React, { useEffect, useMemo, useState } from 'react';
import {
  Check,
  ClipboardList,
  CloudUpload,
  Copy,
  Download,
  ExternalLink,
  Plus,
  Printer,
  RefreshCw,
  Save,
  Trash2,
} from 'lucide-react';
import { apiDownloadFile, apiJson } from '../lib/api.ts';
import {
  DEFAULT_DSM5_CATALOG,
  formatTreatmentPlansForSuperbill,
  generateBasicTreatmentPlan,
  normalizeDsm5Code,
} from '../shared/dsm5Catalog.ts';
import type {
  Appointment,
  Authorization,
  Claim,
  ClaimLineItem,
  ClaimTreatmentPlan,
  Dsm5CodeEntry,
  Patient,
  ProviderSettings,
  RateSheetEntry,
} from '../types/skybill.ts';
import { Dsm5CodeSelector } from './Dsm5CodeSelector.tsx';

interface SuperbillBuilderViewProps {
  claims: Claim[];
  patients: Patient[];
  authorizations: Authorization[];
  rates: RateSheetEntry[];
  dsm5Codes: Dsm5CodeEntry[];
  settings: ProviderSettings | null;
  initialClaimId: number | null;
  draftSeed: { patientId: number; appointment?: Appointment; authorization?: Authorization } | null;
  onClearDraftSeed: () => void;
  onRefreshAll: () => Promise<void>;
  onPreviewPdf: (opts: { title: string; subtitle?: string; url: string; requiresAuth?: boolean; filename?: string }) => void;
  onOpenShareFileSettings?: () => void;
  onNotify: (msg: string, tone?: 'success' | 'error') => void;
}

function formatUsDate(isoDate?: string): string {
  if (!isoDate) {
    const d = new Date();
    return `${String(d.getMonth() + 1).padStart(2, '0')}/${String(d.getDate()).padStart(2, '0')}/${d.getFullYear()}`;
  }
  if (/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) {
    const [y, m, d] = isoDate.split('-');
    return `${m}/${d}/${y}`;
  }
  return isoDate;
}

function computeLinePricing(
  cptCode: string,
  track: 'therapy_65' | 'med_mgmt_60',
  rateMap: Map<string, RateSheetEntry>,
  therapyHourlyRate: number,
  medMgmtPercent: number
) {
  const entry = rateMap.get(cptCode);
  if (track === 'therapy_65') {
    const charge = cptCode === '90785' ? 15.0 : therapyHourlyRate;
    return {
      cmsRate: entry?.cmsNonFacilityFee ?? charge,
      chargeAmount: charge,
      payoutAmount: charge,
      description: entry?.description || `Therapy Session (${cptCode}) — $${therapyHourlyRate}/hr`,
    };
  }
  const cmsFee = entry?.cmsNonFacilityFee ?? 97.96;
  const payout = Math.round(cmsFee * (medMgmtPercent / 100) * 100) / 100;
  return {
    cmsRate: cmsFee,
    chargeAmount: cmsFee,
    payoutAmount: payout,
    description: entry?.description || `TRICARE Med Management (${cptCode})`,
  };
}

function syncPlansForCodes(
  slots: Array<{ slot: 'A' | 'B' | 'C' | 'D'; code: string }>,
  authorizedAppointments: number,
  existingPlans: ClaimTreatmentPlan[],
  catalog: Dsm5CodeEntry[],
  rescaleExisting = false
): ClaimTreatmentPlan[] {
  const visits = Math.max(1, Math.min(120, Math.round(authorizedAppointments || 12)));
  return slots
    .map(({ slot, code }) => ({ slot, code: normalizeDsm5Code(code) }))
    .filter((s) => Boolean(s.code))
    .map(({ slot, code }) => {
      const prev = existingPlans.find(
        (p) => p.slot === slot && normalizeDsm5Code(p.dsm5Code) === code
      );
      if (prev && !rescaleExisting && prev.authorizedAppointments === visits) {
        return prev;
      }
      const fresh = generateBasicTreatmentPlan({
        slot,
        code,
        authorizedAppointments: visits,
        catalog,
      });
      if (prev && rescaleExisting) {
        return {
          ...fresh,
          primaryGoal: prev.primaryGoal || fresh.primaryGoal,
          dischargeCriteria: prev.dischargeCriteria || fresh.dischargeCriteria,
        };
      }
      return fresh;
    });
}

export function SuperbillBuilderView({
  claims,
  patients,
  authorizations,
  rates,
  dsm5Codes,
  settings,
  initialClaimId,
  draftSeed,
  onClearDraftSeed,
  onRefreshAll,
  onPreviewPdf,
  onOpenShareFileSettings,
  onNotify,
}: SuperbillBuilderViewProps) {
  const catalog = dsm5Codes.length > 0 ? dsm5Codes : DEFAULT_DSM5_CATALOG;
  const rateMap = useMemo(() => new Map(rates.map((r) => [r.cptCode, r])), [rates]);
  const therapyRate = settings?.therapyHourlyRate ?? 65;
  const medMgmtPct = settings?.medMgmtPayoutPercent ?? 60;

  const [selectedId, setSelectedId] = useState<number | 'new'>(
    initialClaimId ?? claims[0]?.id ?? 'new'
  );
  const [saving, setSaving] = useState(false);
  const [syncingPortal, setSyncingPortal] = useState(false);
  const [uploadingShareFile, setUploadingShareFile] = useState(false);
  const [sharefilePasswordConfigured, setSharefilePasswordConfigured] = useState<boolean | null>(null);
  const [showSharefilePwdPrompt, setShowSharefilePwdPrompt] = useState(false);
  const [sessionSharefilePwd, setSessionSharefilePwd] = useState('');
  const [copiedPacket, setCopiedPacket] = useState(false);

  // Editable form state
  const [patientId, setPatientId] = useState<number>(patients[0]?.id || 0);
  const [authorizationId, setAuthorizationId] = useState<number | null>(null);
  const [authorizedAppointments, setAuthorizedAppointments] = useState<number>(12);
  const [rateTrack, setRateTrack] = useState<'therapy_65' | 'med_mgmt_60'>('therapy_65');
  const [groupNumber, setGroupNumber] = useState('');
  const [authNumber, setAuthNumber] = useState('');
  const [primaryIcd10, setPrimaryIcd10] = useState('');
  const [secondaryIcd10, setSecondaryIcd10] = useState('');
  const [additionalIcd101, setAdditionalIcd101] = useState('');
  const [additionalIcd102, setAdditionalIcd102] = useState('');
  const [treatmentPlans, setTreatmentPlans] = useState<ClaimTreatmentPlan[]>([]);
  const [treatmentProgress, setTreatmentProgress] = useState('');
  const [providerSignature, setProviderSignature] = useState(
    settings?.renderingProviderName || 'Dr. Jason Smith, PsyD'
  );
  const [certificationDate, setCertificationDate] = useState(formatUsDate());
  const [notes, setNotes] = useState('');
  const [status, setStatus] = useState<Claim['status']>('ready');
  const [portalClaimRef, setPortalClaimRef] = useState('');
  const [portalSyncStatus, setPortalSyncStatus] = useState<Claim['portalSyncStatus']>('not_synced');
  const [sharefileUploadStatus, setSharefileUploadStatus] = useState<
    'not_uploaded' | 'uploaded' | 'failed'
  >('not_uploaded');
  const [sharefileRemotePath, setSharefileRemotePath] = useState('');
  const [sharefileUploadedAt, setSharefileUploadedAt] = useState<string | null>(null);
  const [lineItems, setLineItems] = useState<ClaimLineItem[]>([]);

  useEffect(() => {
    let active = true;
    apiJson<{ passwordConfiguredInSecrets: boolean }>('/api/sharefile/status')
      .then((res) => {
        if (active) setSharefilePasswordConfigured(Boolean(res.passwordConfiguredInSecrets));
      })
      .catch(() => {
        // non-blocking
      });
    return () => {
      active = false;
    };
  }, []);

  const resolvePatientAuthVisits = (pid: number, authId?: number | null): number => {
    const auth =
      (authId ? authorizations.find((a) => a.id === authId) : undefined) ||
      authorizations.find((a) => a.patientId === pid);
    return Math.max(1, Number(auth?.visitsAuthorized || 12));
  };

  const loadExistingClaim = (claim: Claim) => {
    const visits =
      claim.authorizedAppointments && claim.authorizedAppointments > 0
        ? claim.authorizedAppointments
        : resolvePatientAuthVisits(claim.patientId, claim.authorizationId);
    const slots: Array<{ slot: 'A' | 'B' | 'C' | 'D'; code: string }> = [
      { slot: 'A', code: claim.primaryIcd10 },
      { slot: 'B', code: claim.secondaryIcd10 },
      { slot: 'C', code: claim.additionalIcd101 },
      { slot: 'D', code: claim.additionalIcd102 },
    ];
    const resolvedPlans = syncPlansForCodes(
      slots,
      visits,
      claim.treatmentPlans || [],
      catalog,
      false
    );

    setSelectedId(claim.id);
    setPatientId(claim.patientId);
    setAuthorizationId(claim.authorizationId);
    setAuthorizedAppointments(visits);
    setRateTrack(claim.rateTrack);
    setGroupNumber(claim.groupNumber);
    setAuthNumber(claim.authNumber);
    setPrimaryIcd10(claim.primaryIcd10);
    setSecondaryIcd10(claim.secondaryIcd10);
    setAdditionalIcd101(claim.additionalIcd101);
    setAdditionalIcd102(claim.additionalIcd102);
    setTreatmentPlans(resolvedPlans);
    setTreatmentProgress(claim.treatmentProgress);
    setProviderSignature(claim.providerSignature || settings?.renderingProviderName || 'Dr. Jason Smith, PsyD');
    setCertificationDate(claim.certificationDate || formatUsDate());
    setNotes(claim.notes);
    setStatus(claim.status);
    setPortalClaimRef(claim.portalClaimRef);
    setPortalSyncStatus(claim.portalSyncStatus);
    setSharefileUploadStatus(claim.sharefileUploadStatus || 'not_uploaded');
    setSharefileRemotePath(claim.sharefileRemotePath || '');
    setSharefileUploadedAt(claim.sharefileUploadedAt || null);
    setLineItems(claim.lineItems.length > 0 ? claim.lineItems : []);
  };

  const initNewClaim = (pid: number, appt?: Appointment, auth?: Authorization) => {
    const p = patients.find((x) => x.id === pid) || patients[0];
    const resolvedAuth = auth || authorizations.find((a) => a.patientId === p?.id) || null;
    const visits = Math.max(1, Number(resolvedAuth?.visitsAuthorized || 12));
    const track = settings?.defaultRateTrack || 'therapy_65';
    const cpt = appt?.cptCode || '90834';
    const pricing = computeLinePricing(cpt, track, rateMap, therapyRate, medMgmtPct);
    const pCode = p?.primaryIcd10 || '';
    const sCode = p?.secondaryIcd10 || '';
    const initialPlans = syncPlansForCodes(
      [
        { slot: 'A', code: pCode },
        { slot: 'B', code: sCode },
      ],
      visits,
      [],
      catalog
    );

    setSelectedId('new');
    setPatientId(p?.id || 0);
    setAuthorizationId(resolvedAuth?.id ?? null);
    setAuthorizedAppointments(visits);
    setRateTrack(track);
    setGroupNumber(p?.groupNumber || (resolvedAuth?.dmisCode ? `DMIS ${resolvedAuth.dmisCode}` : ''));
    setAuthNumber(resolvedAuth?.triwestRefNumber || '');
    setPrimaryIcd10(pCode);
    setSecondaryIcd10(sCode);
    setAdditionalIcd101('');
    setAdditionalIcd102('');
    setTreatmentPlans(initialPlans);
    setTreatmentProgress(
      initialPlans.length > 0
        ? formatTreatmentPlansForSuperbill(initialPlans, cpt)
        : `Completed telehealth behavioral health session (${cpt}). Reviewed clinical symptoms, coping progress, and updated treatment plan goals under TriWest authorization.`
    );
    setProviderSignature(settings?.renderingProviderName || 'Dr. Jason Smith, PsyD');
    setCertificationDate(formatUsDate(appt?.appointmentDate));
    setNotes(resolvedAuth?.utn ? `UTN: ${resolvedAuth.utn}` : '');
    setStatus('ready');
    setPortalClaimRef('');
    setPortalSyncStatus('not_synced');
    setSharefileUploadStatus('not_uploaded');
    setSharefileRemotePath('');
    setSharefileUploadedAt(null);
    setLineItems([
      {
        appointmentId: appt?.id ?? null,
        serviceDate: formatUsDate(appt?.appointmentDate),
        cptCode: cpt,
        modifier: appt?.telehealth === false ? '' : '95',
        dxPointer: 'A',
        cmsRate: pricing.cmsRate,
        chargeAmount: pricing.chargeAmount,
        payoutAmount: pricing.payoutAmount,
        telehealth: appt?.telehealth !== false,
        units: 1,
        description: pricing.description,
      },
    ]);
  };

  useEffect(() => {
    if (draftSeed) {
      initNewClaim(draftSeed.patientId, draftSeed.appointment, draftSeed.authorization);
      onClearDraftSeed();
      return;
    }
    if (initialClaimId) {
      const found = claims.find((c) => c.id === initialClaimId);
      if (found) loadExistingClaim(found);
    } else if (selectedId !== 'new') {
      const found = claims.find((c) => c.id === selectedId);
      if (found) loadExistingClaim(found);
      else if (claims[0]) loadExistingClaim(claims[0]);
      else if (patients[0]) initNewClaim(patients[0].id);
    }
  }, [initialClaimId, draftSeed]);

  const handleDsm5SlotChange = (slot: 'A' | 'B' | 'C' | 'D', nextCode: string) => {
    const nextA = slot === 'A' ? nextCode : primaryIcd10;
    const nextB = slot === 'B' ? nextCode : secondaryIcd10;
    const nextC = slot === 'C' ? nextCode : additionalIcd101;
    const nextD = slot === 'D' ? nextCode : additionalIcd102;
    if (slot === 'A') setPrimaryIcd10(nextCode);
    if (slot === 'B') setSecondaryIcd10(nextCode);
    if (slot === 'C') setAdditionalIcd101(nextCode);
    if (slot === 'D') setAdditionalIcd102(nextCode);

    setTreatmentPlans((prev) =>
      syncPlansForCodes(
        [
          { slot: 'A', code: nextA },
          { slot: 'B', code: nextB },
          { slot: 'C', code: nextC },
          { slot: 'D', code: nextD },
        ],
        authorizedAppointments,
        prev,
        catalog,
        false
      )
    );
  };

  const handleAuthorizedVisitsChange = (nextVisitsRaw: number) => {
    const nextVisits = Math.max(1, Math.min(120, Math.round(nextVisitsRaw || 1)));
    setAuthorizedAppointments(nextVisits);
    setTreatmentPlans((prev) =>
      syncPlansForCodes(
        [
          { slot: 'A', code: primaryIcd10 },
          { slot: 'B', code: secondaryIcd10 },
          { slot: 'C', code: additionalIcd101 },
          { slot: 'D', code: additionalIcd102 },
        ],
        nextVisits,
        prev,
        catalog,
        true
      )
    );
  };

  const handleUpdateTreatmentPlan = (
    slot: 'A' | 'B' | 'C' | 'D',
    patch: Partial<ClaimTreatmentPlan>
  ) => {
    setTreatmentPlans((prev) =>
      prev.map((p) => (p.slot === slot ? { ...p, ...patch } : p))
    );
  };

  const handleUpdatePhase = (
    slot: 'A' | 'B' | 'C' | 'D',
    phaseIdx: number,
    patch: { sessionRange?: string; phaseTitle?: string; focus?: string }
  ) => {
    setTreatmentPlans((prev) =>
      prev.map((p) => {
        if (p.slot !== slot) return p;
        return {
          ...p,
          sessionPhases: p.sessionPhases.map((ph, idx) =>
            idx === phaseIdx ? { ...ph, ...patch } : ph
          ),
        };
      })
    );
  };

  const handleResetPlanSlot = (slot: 'A' | 'B' | 'C' | 'D', code: string) => {
    const regenerated = generateBasicTreatmentPlan({
      slot,
      code,
      authorizedAppointments,
      catalog,
    });
    setTreatmentPlans((prev) => prev.map((p) => (p.slot === slot ? regenerated : p)));
    onNotify(`Regenerated ${code} treatment plan for ${authorizedAppointments} authorized visits.`, 'success');
  };

  const handleApplyPlansToSuperbillProgress = () => {
    const primaryCpt = lineItems[0]?.cptCode || '90834';
    const summary = formatTreatmentPlansForSuperbill(treatmentPlans, primaryCpt);
    setTreatmentProgress(summary);
    onNotify('Applied DSM-5 treatment plan summary into Superbill Treatment Progress field.', 'success');
  };

  const handlePatientSelect = (nextPid: number) => {
    setPatientId(nextPid);
    const p = patients.find((x) => x.id === nextPid);
    const a = authorizations.find((x) => x.patientId === nextPid);
    const visits = Math.max(1, Number(a?.visitsAuthorized || 12));
    setAuthorizedAppointments(visits);
    const pCode = p?.primaryIcd10 || '';
    const sCode = p?.secondaryIcd10 || '';
    if (p) {
      setGroupNumber(p.groupNumber || (a?.dmisCode ? `DMIS ${a.dmisCode}` : ''));
      setPrimaryIcd10(pCode);
      setSecondaryIcd10(sCode);
      setAdditionalIcd101('');
      setAdditionalIcd102('');
    }
    if (a) {
      setAuthorizationId(a.id);
      setAuthNumber(a.triwestRefNumber || '');
      if (a.utn) setNotes(`UTN: ${a.utn}`);
    } else {
      setAuthorizationId(null);
      setAuthNumber('');
    }
    setTreatmentPlans(
      syncPlansForCodes(
        [
          { slot: 'A', code: pCode },
          { slot: 'B', code: sCode },
        ],
        visits,
        [],
        catalog
      )
    );
  };

  const handleRateTrackSwitch = (nextTrack: 'therapy_65' | 'med_mgmt_60') => {
    setRateTrack(nextTrack);
    setLineItems((prev) =>
      prev.map((li) => {
        const pricing = computeLinePricing(li.cptCode, nextTrack, rateMap, therapyRate, medMgmtPct);
        return {
          ...li,
          cmsRate: pricing.cmsRate,
          chargeAmount: pricing.chargeAmount,
          payoutAmount: pricing.payoutAmount,
          description: pricing.description,
        };
      })
    );
  };

  const updateLineItem = (idx: number, patch: Partial<ClaimLineItem>) => {
    setLineItems((prev) =>
      prev.map((li, i) => {
        if (i !== idx) return li;
        const next = { ...li, ...patch };
        if (patch.cptCode && patch.cptCode !== li.cptCode) {
          const pricing = computeLinePricing(patch.cptCode, rateTrack, rateMap, therapyRate, medMgmtPct);
          next.cmsRate = pricing.cmsRate;
          next.chargeAmount = pricing.chargeAmount;
          next.payoutAmount = pricing.payoutAmount;
          next.description = pricing.description;
        }
        return next;
      })
    );
  };

  const addLineItem = () => {
    if (lineItems.length >= 8) {
      onNotify('The official Tricare West Claim Superbill supports up to 8 procedure rows.', 'error');
      return;
    }
    const defaultCpt = rateTrack === 'med_mgmt_60' ? '99214' : '90834';
    const pricing = computeLinePricing(defaultCpt, rateTrack, rateMap, therapyRate, medMgmtPct);
    setLineItems((prev) => [
      ...prev,
      {
        serviceDate: formatUsDate(),
        cptCode: defaultCpt,
        modifier: '95',
        dxPointer: 'A',
        cmsRate: pricing.cmsRate,
        chargeAmount: pricing.chargeAmount,
        payoutAmount: pricing.payoutAmount,
        telehealth: true,
        units: 1,
        description: pricing.description,
      },
    ]);
  };

  const removeLineItem = (idx: number) => {
    setLineItems((prev) => prev.filter((_, i) => i !== idx));
  };

  const totalBilled = useMemo(
    () => lineItems.reduce((s, li) => s + Number(li.chargeAmount || 0) * Number(li.units || 1), 0),
    [lineItems]
  );
  const estimatedPayout = useMemo(
    () => lineItems.reduce((s, li) => s + Number(li.payoutAmount || 0) * Number(li.units || 1), 0),
    [lineItems]
  );

  const activePatient = patients.find((p) => p.id === patientId);
  const activeClaimRecord = typeof selectedId === 'number' ? claims.find((c) => c.id === selectedId) : null;

  const handleSaveClaim = async (): Promise<Claim | null> => {
    if (!patientId) {
      onNotify('Select a patient before saving the Superbill.', 'error');
      return null;
    }
    setSaving(true);
    try {
      const payload = {
        patientId,
        authorizationId,
        authorizedAppointments,
        rateTrack,
        renderingProvider: settings?.renderingProviderName || 'Dr. Jason Smith, PsyD',
        practiceName: settings?.practiceName || 'Sky Therapist MSO LLC',
        npi: settings?.npi || '1689363368',
        tin: settings?.tin || '923614318',
        providerAddress: settings?.address || '5960 South Land Park Drive, Sacramento, CA 95822',
        providerPhone: settings?.phone || '463-666-0887',
        groupNumber,
        authNumber,
        primaryIcd10,
        secondaryIcd10,
        additionalIcd101,
        additionalIcd102,
        treatmentPlans,
        treatmentProgress,
        providerSignature,
        certificationDate,
        notes,
        status,
        portalSyncStatus,
        portalClaimRef,
        lineItems,
      };

      const saved =
        typeof selectedId === 'number'
          ? await apiJson<Claim>(`/api/claims/${selectedId}`, {
              method: 'PUT',
              body: JSON.stringify(payload),
            })
          : await apiJson<Claim>('/api/claims', {
              method: 'POST',
              body: JSON.stringify(payload),
            });

      setSelectedId(saved.id);
      await onRefreshAll();
      onNotify(`Saved Superbill ${saved.claimNumber} to SQLite.`, 'success');
      return saved;
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to save Superbill.', 'error');
      return null;
    } finally {
      setSaving(false);
    }
  };

  const handlePreviewSuperbillPdf = async () => {
    const saved = await handleSaveClaim();
    if (!saved) return;
    onPreviewPdf({
      title: `${saved.claimNumber} — Tricare West CLAIM SUPERBILL`,
      subtitle: `${saved.patientName} · Auth ${saved.authNumber || '—'} · Print-Ready Official AcroForm`,
      url: `/api/claims/${saved.id}/pdf`,
      requiresAuth: true,
      filename: `${saved.claimNumber}-${(saved.patientName || 'Superbill').replace(/\s+/g, '_')}.pdf`,
    });
  };

  const handleDownloadSuperbillPdf = async () => {
    const saved = await handleSaveClaim();
    if (!saved) return;
    try {
      await apiDownloadFile(
        `/api/claims/${saved.id}/pdf?download=1`,
        `${saved.claimNumber}-${(saved.patientName || 'Superbill').replace(/\s+/g, '_')}.pdf`
      );
      onNotify(`Exported print-ready Superbill PDF (${saved.claimNumber}).`, 'success');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'PDF download failed.', 'error');
    }
  };

  const handleMarkPortalSynced = async () => {
    const saved = await handleSaveClaim();
    if (!saved) return;
    setSyncingPortal(true);
    try {
      const updated = await apiJson<Claim>(`/api/portal/claims/${saved.id}/sync`, {
        method: 'POST',
        body: JSON.stringify({
          portalSyncStatus: 'synced',
          portalClaimRef: portalClaimRef || `SKY-${saved.claimNumber}`,
          claimStatus: 'submitted',
        }),
      });
      loadExistingClaim(updated);
      await onRefreshAll();
      onNotify(`Marked ${updated.claimNumber} synced with portal.skytherapist.io.`, 'success');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to update portal sync.', 'error');
    } finally {
      setSyncingPortal(false);
    }
  };

  const handleUploadToShareFile = async () => {
    if (sharefilePasswordConfigured === false && !sessionSharefilePwd.trim()) {
      setShowSharefilePwdPrompt(true);
      onNotify(
        'Enter your ShareFile FTP password for this session below (or add SHAREFILE_FTP_PASSWORD in Settings > Secrets).',
        'error'
      );
      return;
    }
    const saved = await handleSaveClaim();
    if (!saved) return;
    setUploadingShareFile(true);
    try {
      const res = await apiJson<{
        claim: Claim;
        upload: { remotePath: string; host: string; port: number };
      }>(`/api/sharefile/claims/${saved.id}/upload`, {
        method: 'POST',
        body: JSON.stringify({
          password: sessionSharefilePwd.trim() || undefined,
        }),
      });
      if (res.claim) {
        loadExistingClaim(res.claim);
      }
      setShowSharefilePwdPrompt(false);
      await onRefreshAll();
      onNotify(
        `Uploaded ${saved.claimNumber} PDF to ShareFile FTPS (${res.upload.remotePath}).`,
        'success'
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'ShareFile FTP upload failed.';
      if (/password/i.test(msg)) {
        setShowSharefilePwdPrompt(true);
      }
      onNotify(msg, 'error');
    } finally {
      setUploadingShareFile(false);
    }
  };

  const handleCopyPortalPacket = async () => {
    const packet = [
      `SkyTherapist Portal Claim Packet (${activeClaimRecord?.claimNumber || 'Draft'})`,
      `Provider: ${settings?.renderingProviderName} | Practice: ${settings?.practiceName}`,
      `NPI: ${settings?.npi} | TIN: ${settings?.tin} | Phone: ${settings?.phone}`,
      `Patient: ${activePatient?.fullName || ''} | DOB: ${activePatient?.dob || ''} | DBN: ${activePatient?.dbnId || ''}`,
      `Insurance: ${activePatient?.insurancePlan || 'TRICARE West'} | Group: ${groupNumber} | Auth #: ${authNumber} (${authorizedAppointments} authorized visits)`,
      `DSM-5 / ICD-10: ${[primaryIcd10, secondaryIcd10, additionalIcd101, additionalIcd102].filter(Boolean).join(', ')}`,
      ...(treatmentPlans.length > 0
        ? [
            `DSM-5 Basic Treatment Plans (${authorizedAppointments} Authorized Visits):`,
            ...treatmentPlans.map(
              (tp) =>
                `  - [Dx ${tp.slot}] ${tp.dsm5Code} (${tp.dsm5Label}): ${tp.modality} | ${tp.frequency} | Measure: ${tp.measurementTool} | Goal: ${tp.primaryGoal}`
            ),
          ]
        : []),
      `Procedures:`,
      ...lineItems.map(
        (li) =>
          `  - ${li.serviceDate} | CPT ${li.cptCode} | Mod ${li.modifier || '-'} | Dx ${li.dxPointer} | Charge $${li.chargeAmount.toFixed(2)} | Telehealth: ${li.telehealth ? 'Yes' : 'No'}`
      ),
      `Total Billed: $${totalBilled.toFixed(2)} | Est. Payout (${rateTrack === 'med_mgmt_60' ? '60% CMS' : '$65/hr Therapy'}): $${estimatedPayout.toFixed(2)}`,
      `Progress Notes: ${treatmentProgress}`,
    ].join('\n');
    try {
      await navigator.clipboard.writeText(packet);
      setCopiedPacket(true);
      setTimeout(() => setCopiedPacket(false), 2000);
      onNotify('Copied portal claim packet to clipboard for portal.skytherapist.io.', 'success');
    } catch {
      onNotify('Clipboard copy blocked.', 'error');
    }
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
      {/* Left Saved Claims Rail */}
      <aside className="lg:col-span-3 bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="px-4 py-3.5 border-b border-slate-200 flex items-center justify-between">
          <span className="font-display text-sm font-semibold text-slate-900">
            Superbills ({claims.length})
          </span>
          <button
            type="button"
            onClick={() => patients[0] && initNewClaim(patients[0].id)}
            className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-white bg-[#0369A1] rounded hover:bg-[#075985]"
          >
            <Plus className="w-3 h-3" />
            New
          </button>
        </div>

        <div className="divide-y divide-slate-200 max-h-[680px] overflow-y-auto">
          {claims.map((c) => {
            const active = selectedId === c.id;
            return (
              <button
                key={c.id}
                type="button"
                onClick={() => loadExistingClaim(c)}
                className={`w-full text-left px-4 py-3 transition-colors block ${
                  active ? 'bg-sky-50/70' : 'hover:bg-slate-50'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className={`font-mono text-xs font-semibold ${active ? 'text-[#0369A1]' : 'text-slate-900'}`}>
                    {c.claimNumber}
                  </span>
                  <span className="font-mono text-xs font-medium text-emerald-700 tabular-nums">
                    ${c.estimatedPayout.toFixed(2)}
                  </span>
                </div>
                <div className="text-xs font-medium text-slate-800 truncate mt-0.5">
                  {c.patientName}
                </div>
                <div className="text-xs text-slate-500 mt-0.5 flex items-center gap-1.5">
                  <span className="capitalize">{c.status}</span>
                  <span>·</span>
                  <span>{c.rateTrack === 'med_mgmt_60' ? '60% CMS' : '$65/hr'}</span>
                </div>
              </button>
            );
          })}
        </div>
      </aside>

      {/* Main Official Tricare West Claim Superbill Editor */}
      <section className="lg:col-span-9 bg-white border border-slate-200 rounded-lg overflow-hidden">
        {/* Top Action Bar */}
        <div className="px-6 py-4 border-b border-slate-200 flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div>
            <h1 className="font-display text-lg font-bold text-slate-900">
              Tricare West CLAIM SUPERBILL {activeClaimRecord ? `— ${activeClaimRecord.claimNumber}` : '— New Draft'}
            </h1>
            <p className="text-xs text-slate-500 mt-0.5">
              Auto-fills every AcroForm field on the official Sky Therapist MSO LLC Superbill PDF.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              disabled={saving}
              onClick={() => void handleSaveClaim()}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded hover:bg-slate-50 whitespace-nowrap"
            >
              <Save className="w-3.5 h-3.5" />
              {saving ? 'Saving...' : 'Save Claim'}
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={() => void handlePreviewSuperbillPdf()}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded hover:bg-slate-50 whitespace-nowrap"
            >
              <Printer className="w-3.5 h-3.5" />
              Preview & Print PDF
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={() => void handleDownloadSuperbillPdf()}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-[#0369A1] rounded hover:bg-[#075985] whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" />
              Export Superbill PDF
            </button>
          </div>
        </div>

        <div className="p-6 space-y-6">
          {/* Practice Header Readout */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 p-4 bg-slate-50 border border-slate-200 rounded-md text-xs">
            <div>
              <span className="text-slate-500 block">Rendering Provider</span>
              <span className="font-medium text-slate-900">{settings?.renderingProviderName}</span>
            </div>
            <div>
              <span className="text-slate-500 block">Practice / TIN</span>
              <span className="font-medium text-slate-900">
                {settings?.practiceName} · <span className="font-mono">{settings?.tin}</span>
              </span>
            </div>
            <div>
              <span className="text-slate-500 block">NPI / Phone</span>
              <span className="font-mono text-slate-900 tabular-nums">
                {settings?.npi} · {settings?.phone}
              </span>
            </div>
            <div>
              <span className="text-slate-500 block">Billing Track (Sept 2026 Sheet)</span>
              <div className="mt-1 inline-flex items-center gap-1 p-0.5 bg-white border border-slate-300 rounded">
                <button
                  type="button"
                  onClick={() => handleRateTrackSwitch('therapy_65')}
                  className={`px-2 py-0.5 text-[11px] font-medium rounded ${
                    rateTrack === 'therapy_65' ? 'bg-[#0369A1] text-white' : 'text-slate-600'
                  }`}
                >
                  Therapy $65/hr
                </button>
                <button
                  type="button"
                  onClick={() => handleRateTrackSwitch('med_mgmt_60')}
                  className={`px-2 py-0.5 text-[11px] font-medium rounded ${
                    rateTrack === 'med_mgmt_60' ? 'bg-[#0369A1] text-white' : 'text-slate-600'
                  }`}
                >
                  Med Mgmt 60% CMS
                </button>
              </div>
            </div>
          </div>

          {/* Patient & Authorization Fields */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Patient Name
              </label>
              <select
                value={patientId}
                onChange={(e) => handlePatientSelect(Number(e.target.value))}
                className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded focus:outline-none focus:border-[#0369A1]"
              >
                {patients.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.fullName} {p.dbnId ? `(DBN ${p.dbnId})` : ''}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Group #
              </label>
              <input
                value={groupNumber}
                onChange={(e) => setGroupNumber(e.target.value)}
                className="w-full px-3 py-2 text-xs font-mono border border-slate-300 rounded focus:outline-none focus:border-[#0369A1]"
                placeholder="DMIS 0014"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Authorization #
              </label>
              <input
                value={authNumber}
                onChange={(e) => setAuthNumber(e.target.value)}
                className="w-full px-3 py-2 text-xs font-mono border border-slate-300 rounded focus:outline-none focus:border-[#0369A1]"
                placeholder="0012930121"
              />
            </div>
          </div>

          {activePatient && (
            <div className="text-xs text-slate-600 font-mono tabular-nums flex flex-wrap gap-x-4 gap-y-1">
              <span>DOB: {activePatient.dob || '—'}</span>
              <span>·</span>
              <span className="font-sans">Insurance: {activePatient.insurancePlan || 'TRICARE West'}</span>
              <span>·</span>
              <span>DBN: {activePatient.dbnId || '—'}</span>
              {activePatient.sponsorSsnLast4 && (
                <>
                  <span>·</span>
                  <span>Sponsor SSN: {activePatient.sponsorSsnLast4}</span>
                </>
              )}
            </div>
          )}

          {/* DSM-5 / ICD-10-CM Diagnosis Codes */}
          <div className="pt-4 border-t border-slate-200 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <h2 className="font-display text-sm font-semibold text-slate-900">
                  DSM-5 / ICD-10-CM Diagnosis Codes
                </h2>
                <p className="text-xs text-slate-500">
                  Adding any DSM-5 code below automatically builds a phased basic treatment plan scaled to this claim&apos;s authorized appointments.
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <label className="text-xs font-medium text-slate-700 whitespace-nowrap">
                  Authorized Visits:
                </label>
                <input
                  type="number"
                  min={1}
                  max={120}
                  value={authorizedAppointments}
                  onChange={(e) => handleAuthorizedVisitsChange(Number(e.target.value))}
                  className="w-16 px-2 py-1 text-xs font-mono text-center border border-slate-300 rounded focus:outline-none focus:border-[#0369A1]"
                />
                {(() => {
                  const linkedAuth =
                    (authorizationId
                      ? authorizations.find((a) => a.id === authorizationId)
                      : undefined) || authorizations.find((a) => a.patientId === patientId);
                  if (!linkedAuth || !linkedAuth.visitsAuthorized) return null;
                  if (linkedAuth.visitsAuthorized === authorizedAppointments) {
                    return (
                      <span className="text-[11px] font-mono text-emerald-700">
                        Matches Auth ({linkedAuth.visitsAuthorized})
                      </span>
                    );
                  }
                  return (
                    <button
                      type="button"
                      onClick={() => handleAuthorizedVisitsChange(linkedAuth.visitsAuthorized)}
                      className="text-[11px] font-medium text-[#0369A1] hover:underline whitespace-nowrap"
                    >
                      Use Auth ({linkedAuth.visitsAuthorized})
                    </button>
                  );
                })()}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <Dsm5CodeSelector
                label="Primary DSM-5 / ICD-10 (A)"
                value={primaryIcd10}
                onChange={(code) => handleDsm5SlotChange('A', code)}
                dsm5Codes={catalog}
                placeholder="F43.12, R45.82..."
              />
              <Dsm5CodeSelector
                label="Secondary DSM-5 / ICD-10 (B)"
                value={secondaryIcd10}
                onChange={(code) => handleDsm5SlotChange('B', code)}
                dsm5Codes={catalog}
                placeholder="F41.1, F32.1..."
              />
              <Dsm5CodeSelector
                label="Additional DSM-5 / ICD-10 (C)"
                value={additionalIcd101}
                onChange={(code) => handleDsm5SlotChange('C', code)}
                dsm5Codes={catalog}
                placeholder="G47.00, F43.23..."
              />
              <Dsm5CodeSelector
                label="Additional DSM-5 / ICD-10 (D)"
                value={additionalIcd102}
                onChange={(code) => handleDsm5SlotChange('D', code)}
                dsm5Codes={catalog}
                placeholder="Optional 4th code"
              />
            </div>

            {/* Per-DSM-5 Basic Treatment Plans (Auto-scaled to Authorized Appointments) */}
            <div className="bg-slate-50/80 border border-slate-200 rounded-md p-4 space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <ClipboardList className="w-4 h-4 text-[#0369A1] shrink-0" />
                  <div>
                    <h3 className="font-display text-xs font-semibold text-slate-900">
                      Basic Treatment Plans by DSM-5 Code ({treatmentPlans.length}{' '}
                      {treatmentPlans.length === 1 ? 'Code' : 'Codes'} · {authorizedAppointments}{' '}
                      Authorized {authorizedAppointments === 1 ? 'Appointment' : 'Appointments'})
                    </h3>
                    <p className="text-[11px] text-slate-500">
                      Each DSM-5 diagnosis added to this claim receives an editable session-phased treatment plan saved with the claim.
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                  {[6, 12, 16, 24, 30].map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => handleAuthorizedVisitsChange(preset)}
                      className={`px-2 py-0.5 text-[11px] font-mono rounded border transition-colors ${
                        authorizedAppointments === preset
                          ? 'bg-[#0369A1] text-white border-[#0369A1]'
                          : 'bg-white text-slate-600 border-slate-300 hover:bg-slate-100'
                      }`}
                    >
                      {preset}v
                    </button>
                  ))}
                  {treatmentPlans.length > 0 && (
                    <button
                      type="button"
                      onClick={handleApplyPlansToSuperbillProgress}
                      className="ml-1 px-2.5 py-1 text-[11px] font-medium text-white bg-[#0369A1] rounded hover:bg-[#075985] whitespace-nowrap"
                    >
                      Insert into Superbill Progress
                    </button>
                  )}
                </div>
              </div>

              {treatmentPlans.length === 0 ? (
                <div className="p-4 bg-white border border-dashed border-slate-300 rounded text-xs text-slate-500 text-center">
                  Select a DSM-5 code above (Slots A–D) to automatically generate a basic treatment plan scaled to {authorizedAppointments} authorized appointments.
                </div>
              ) : (
                <div className="space-y-3">
                  {treatmentPlans.map((plan) => (
                    <div
                      key={`${plan.slot}-${plan.dsm5Code}`}
                      className="bg-white border border-slate-200 rounded-md p-4 space-y-3"
                    >
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-2.5 border-b border-slate-100">
                        <div>
                          <div className="flex flex-wrap items-center gap-2 text-xs">
                            <span className="font-mono font-semibold text-slate-500">
                              Dx {plan.slot}
                            </span>
                            <span className="font-mono font-bold text-[#0369A1]">
                              {plan.dsm5Code}
                            </span>
                            <span className="font-semibold text-slate-900">{plan.dsm5Label}</span>
                          </div>
                          <div className="text-[11px] text-slate-500 mt-0.5">
                            {plan.category} · Outcome Tool: <span className="font-mono text-slate-700">{plan.measurementTool}</span> · Scaled to{' '}
                            <span className="font-mono font-medium text-slate-800">
                              {plan.authorizedAppointments} authorized visits
                            </span>
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleResetPlanSlot(plan.slot, plan.dsm5Code)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium text-slate-600 bg-slate-50 border border-slate-200 rounded hover:bg-slate-100 shrink-0"
                        >
                          <RefreshCw className="w-3 h-3" />
                          Reset Template
                        </button>
                      </div>

                      <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
                        <div>
                          <label className="block text-[11px] font-medium text-slate-600 mb-1">
                            Clinical Modality
                          </label>
                          <input
                            value={plan.modality}
                            onChange={(e) =>
                              handleUpdateTreatmentPlan(plan.slot, { modality: e.target.value })
                            }
                            className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded focus:outline-none focus:border-[#0369A1]"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] font-medium text-slate-600 mb-1">
                            Session Cadence / Frequency
                          </label>
                          <input
                            value={plan.frequency}
                            onChange={(e) =>
                              handleUpdateTreatmentPlan(plan.slot, { frequency: e.target.value })
                            }
                            className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded focus:outline-none focus:border-[#0369A1]"
                          />
                        </div>
                        <div className="md:col-span-2">
                          <label className="block text-[11px] font-medium text-slate-600 mb-1">
                            Primary Measurable Treatment Goal
                          </label>
                          <input
                            value={plan.primaryGoal}
                            onChange={(e) =>
                              handleUpdateTreatmentPlan(plan.slot, { primaryGoal: e.target.value })
                            }
                            className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded focus:outline-none focus:border-[#0369A1]"
                          />
                        </div>
                      </div>

                      <div className="space-y-2">
                        <div className="text-[11px] font-semibold text-slate-700">
                          Session Roadmap ({plan.authorizedAppointments} Authorized Appointments)
                        </div>
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                          {plan.sessionPhases.map((phase, pIdx) => (
                            <div
                              key={pIdx}
                              className="p-2.5 bg-slate-50/70 border border-slate-200 rounded space-y-1.5"
                            >
                              <div className="flex items-center justify-between gap-2">
                                <input
                                  value={phase.phaseTitle}
                                  onChange={(e) =>
                                    handleUpdatePhase(plan.slot, pIdx, {
                                      phaseTitle: e.target.value,
                                    })
                                  }
                                  className="flex-1 text-xs font-semibold text-slate-900 bg-transparent border-b border-transparent focus:border-[#0369A1] focus:outline-none"
                                />
                                <span className="font-mono text-[11px] font-semibold text-[#0369A1] shrink-0">
                                  {phase.sessionRange}
                                </span>
                              </div>
                              <textarea
                                rows={2}
                                value={phase.focus}
                                onChange={(e) =>
                                  handleUpdatePhase(plan.slot, pIdx, { focus: e.target.value })
                                }
                                className="w-full text-[11px] text-slate-600 bg-white px-2 py-1 border border-slate-200 rounded focus:outline-none focus:border-[#0369A1] leading-relaxed"
                              />
                            </div>
                          ))}
                        </div>
                      </div>

                      <div>
                        <label className="block text-[11px] font-medium text-slate-600 mb-1">
                          Discharge / Re-Authorization Criteria
                        </label>
                        <input
                          value={plan.dischargeCriteria}
                          onChange={(e) =>
                            handleUpdateTreatmentPlan(plan.slot, {
                              dischargeCriteria: e.target.value,
                            })
                          }
                          className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded focus:outline-none focus:border-[#0369A1]"
                        />
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Procedure Details Table */}
          <div className="pt-4 border-t border-slate-200 space-y-3">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="font-display text-sm font-semibold text-slate-900">
                  Procedure Details ({lineItems.length} / 8 rows)
                </h2>
                <p className="text-xs text-slate-500">
                  Selecting a CPT code auto-fills September 2026 TRICARE charges & provider payout.
                </p>
              </div>
              <button
                type="button"
                onClick={addLineItem}
                className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-[#0369A1] bg-white border border-slate-300 rounded hover:bg-slate-50"
              >
                <Plus className="w-3.5 h-3.5" />
                Add Procedure Line
              </button>
            </div>

            <div className="overflow-x-auto border border-slate-200 rounded-md">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-slate-500">
                    <th className="py-2 px-3">Date</th>
                    <th className="py-2 px-3">CPT / HCPCS</th>
                    <th className="py-2 px-3">Mod</th>
                    <th className="py-2 px-3">Dx Ptr</th>
                    <th className="py-2 px-3 text-right">Billed ($)</th>
                    <th className="py-2 px-3 text-right">Est. Payout ($)</th>
                    <th className="py-2 px-3">Telehealth</th>
                    <th className="py-2 px-2"></th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {lineItems.map((li, idx) => (
                    <tr key={idx}>
                      <td className="py-2 px-2">
                        <input
                          value={li.serviceDate}
                          onChange={(e) => updateLineItem(idx, { serviceDate: e.target.value })}
                          className="w-24 px-2 py-1 font-mono border border-slate-300 rounded"
                          placeholder="10/21/2026"
                        />
                      </td>
                      <td className="py-2 px-2">
                        <select
                          value={li.cptCode}
                          onChange={(e) => updateLineItem(idx, { cptCode: e.target.value })}
                          className="w-56 px-2 py-1 font-mono border border-slate-300 rounded bg-white"
                        >
                          {rates.map((r) => (
                            <option key={r.cptCode} value={r.cptCode}>
                              {r.cptCode} — {r.description.slice(0, 34)} (${r.cmsNonFacilityFee.toFixed(2)})
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="py-2 px-2">
                        <input
                          value={li.modifier}
                          onChange={(e) => updateLineItem(idx, { modifier: e.target.value })}
                          className="w-14 px-2 py-1 font-mono border border-slate-300 rounded"
                          placeholder="95"
                        />
                      </td>
                      <td className="py-2 px-2">
                        <input
                          value={li.dxPointer}
                          onChange={(e) => updateLineItem(idx, { dxPointer: e.target.value })}
                          className="w-12 px-2 py-1 font-mono border border-slate-300 rounded"
                          placeholder="A"
                        />
                      </td>
                      <td className="py-2 px-2 text-right">
                        <input
                          type="number"
                          step="0.01"
                          value={li.chargeAmount}
                          onChange={(e) => {
                            const val = Number(e.target.value);
                            const nextPayout =
                              rateTrack === 'med_mgmt_60'
                                ? Math.round(val * (medMgmtPct / 100) * 100) / 100
                                : val;
                            updateLineItem(idx, { chargeAmount: val, payoutAmount: nextPayout });
                          }}
                          className="w-24 px-2 py-1 text-right font-mono tabular-nums border border-slate-300 rounded"
                        />
                      </td>
                      <td className="py-2 px-3 text-right font-mono font-medium text-emerald-700 tabular-nums">
                        ${Number(li.payoutAmount || 0).toFixed(2)}
                      </td>
                      <td className="py-2 px-3">
                        <label className="inline-flex items-center gap-1.5 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={li.telehealth}
                            onChange={(e) =>
                              updateLineItem(idx, {
                                telehealth: e.target.checked,
                                modifier: e.target.checked ? li.modifier || '95' : '',
                              })
                            }
                          />
                          <span>{li.telehealth ? 'Yes' : 'No'}</span>
                        </label>
                      </td>
                      <td className="py-2 px-2 text-right">
                        <button
                          type="button"
                          onClick={() => removeLineItem(idx)}
                          aria-label="Remove line"
                          className="p-1 text-slate-400 hover:text-red-600"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr className="bg-slate-50 border-t border-slate-200 font-mono text-xs">
                    <td colSpan={4} className="py-2.5 px-3 font-sans font-medium text-slate-700">
                      Superbill Totals ({rateTrack === 'med_mgmt_60' ? 'Med Management 60% of CMS' : 'Therapy Flat $65/hr'})
                    </td>
                    <td className="py-2.5 px-3 text-right font-semibold text-slate-900 tabular-nums">
                      ${totalBilled.toFixed(2)}
                    </td>
                    <td className="py-2.5 px-3 text-right font-semibold text-emerald-700 tabular-nums">
                      ${estimatedPayout.toFixed(2)}
                    </td>
                    <td colSpan={2} />
                  </tr>
                </tfoot>
              </table>
            </div>
          </div>

          {/* Treatment Progress & Certification */}
          <div className="space-y-4 pt-4 border-t border-slate-200">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Treatment Progress and Treatment Plan Changes (Auto-wraps cleanly across all 6 Superbill PDF lines)
              </label>
              <textarea
                rows={4}
                value={treatmentProgress}
                onChange={(e) => setTreatmentProgress(e.target.value)}
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded focus:outline-none focus:border-[#0369A1] leading-relaxed"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Provider Signature
                </label>
                <input
                  value={providerSignature}
                  onChange={(e) => setProviderSignature(e.target.value)}
                  className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Certification Date
                </label>
                <input
                  value={certificationDate}
                  onChange={(e) => setCertificationDate(e.target.value)}
                  className="w-full px-3 py-1.5 text-xs font-mono border border-slate-300 rounded"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Claim Status
                </label>
                <select
                  value={status}
                  onChange={(e) => setStatus(e.target.value as Claim['status'])}
                  className="w-full px-3 py-1.5 text-xs bg-white border border-slate-300 rounded"
                >
                  <option value="draft">Draft</option>
                  <option value="ready">Ready to Submit</option>
                  <option value="submitted">Submitted</option>
                  <option value="paid">Paid</option>
                  <option value="denied">Denied</option>
                </select>
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Superbill Footer Notes (UTN / MTF info)
              </label>
              <input
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded"
              />
            </div>
          </div>

          {/* ShareFile FTPS & SkyTherapist Portal Sync Footer */}
          <div className="pt-4 border-t border-slate-200 space-y-4 bg-slate-50 -mx-6 -mb-6 px-6 py-4">
            {/* ShareFile Implicit FTPS (Port 990) Row */}
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 pb-4 border-b border-slate-200">
              <div className="text-xs">
                <div className="font-medium text-slate-900 flex items-center gap-1.5">
                  <CloudUpload className="w-3.5 h-3.5 text-[#0369A1]" />
                  ShareFile FTPS Upload (pgmbilling.sharefileftp.com · Implicit SSL/TLS Port 990)
                </div>
                <div className="text-slate-600 mt-0.5">
                  FTP Status:{' '}
                  <span
                    className={`font-medium ${
                      sharefileUploadStatus === 'uploaded'
                        ? 'text-emerald-700'
                        : sharefileUploadStatus === 'failed'
                          ? 'text-red-700'
                          : 'text-slate-700'
                    }`}
                  >
                    {sharefileUploadStatus === 'uploaded'
                      ? 'Uploaded'
                      : sharefileUploadStatus === 'failed'
                        ? 'Upload Failed'
                        : 'Not Uploaded'}
                  </span>
                  {sharefileRemotePath ? (
                    <span className="font-mono text-slate-600"> · {sharefileRemotePath}</span>
                  ) : (
                    <span className="font-mono text-slate-500">
                      {' '}
                      · Folder {settings?.sharefileFolder || '/'}
                    </span>
                  )}
                  {sharefileUploadedAt ? ` · ${sharefileUploadedAt}` : ''}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                {showSharefilePwdPrompt && (
                  <input
                    type="password"
                    autoComplete="off"
                    value={sessionSharefilePwd}
                    onChange={(e) => setSessionSharefilePwd(e.target.value)}
                    placeholder="Session ShareFile FTP Password"
                    className="px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded w-52 focus:outline-none focus:border-[#0369A1]"
                  />
                )}
                {onOpenShareFileSettings && (
                  <button
                    type="button"
                    onClick={onOpenShareFileSettings}
                    className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded hover:bg-slate-50 whitespace-nowrap"
                  >
                    FTP Settings
                  </button>
                )}
                <button
                  type="button"
                  disabled={uploadingShareFile || saving}
                  onClick={() => void handleUploadToShareFile()}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium text-white bg-[#0369A1] rounded hover:bg-[#075985] disabled:opacity-60 whitespace-nowrap"
                >
                  <CloudUpload className="w-3.5 h-3.5" />
                  {uploadingShareFile ? 'Uploading PDF...' : 'Upload to ShareFile FTP'}
                </button>
              </div>
            </div>

            {/* SkyTherapist Portal Row */}
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
              <div className="text-xs">
                <div className="font-medium text-slate-900">
                  SkyTherapist Portal Claim Sync (portal.skytherapist.io)
                </div>
                <div className="text-slate-600 mt-0.5">
                  Sync Status: <span className="font-medium capitalize">{portalSyncStatus.replace('_', ' ')}</span>
                  {portalClaimRef ? ` · Portal Ref ${portalClaimRef}` : ''}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <input
                  value={portalClaimRef}
                  onChange={(e) => setPortalClaimRef(e.target.value)}
                  placeholder="Portal Confirmation #"
                  className="px-2.5 py-1.5 text-xs font-mono bg-white border border-slate-300 rounded w-40"
                />
                <button
                  type="button"
                  onClick={() => void handleCopyPortalPacket()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded hover:bg-slate-50 whitespace-nowrap"
                >
                  {copiedPacket ? <Check className="w-3.5 h-3.5 text-emerald-700" /> : <Copy className="w-3.5 h-3.5" />}
                  {copiedPacket ? 'Copied Packet' : 'Copy Packet'}
                </button>
                <a
                  href={settings?.portalUrl || 'https://portal.skytherapist.io'}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded hover:bg-slate-50 whitespace-nowrap"
                >
                  Open Portal
                  <ExternalLink className="w-3 h-3" />
                </a>
                <button
                  type="button"
                  disabled={syncingPortal}
                  onClick={() => void handleMarkPortalSynced()}
                  className="px-3.5 py-1.5 text-xs font-medium text-white bg-slate-900 rounded hover:bg-slate-800 disabled:opacity-60 whitespace-nowrap"
                >
                  {syncingPortal ? 'Syncing...' : 'Mark Synced'}
                </button>
              </div>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
