import React, { useState } from 'react';
import {
  FileText,
  PhoneCall,
  Plus,
  Search,
  Sparkles,
  Upload,
} from 'lucide-react';
import { apiJson } from '../lib/api.ts';
import type { Authorization, Patient } from '../types/skybill.ts';

interface PatientsReferralsViewProps {
  patients: Patient[];
  authorizations: Authorization[];
  onRefreshAll: () => Promise<void>;
  onStartSuperbillForPatient: (patient: Patient, auth?: Authorization) => void;
  onPreviewPdf: (opts: { title: string; subtitle?: string; url: string; requiresAuth?: boolean; filename?: string }) => void;
  onOpenVoiceSms: (opts: { patientId: number; patientName: string; phoneNumber: string }) => void;
  onNotify: (msg: string, tone?: 'success' | 'error') => void;
}

export function PatientsReferralsView({
  patients,
  authorizations,
  onRefreshAll,
  onStartSuperbillForPatient,
  onPreviewPdf,
  onOpenVoiceSms,
  onNotify,
}: PatientsReferralsViewProps) {
  const [search, setSearch] = useState('');
  const [selectedPatientId, setSelectedPatientId] = useState<number | null>(
    patients[0]?.id ?? null
  );
  const [uploading, setUploading] = useState(false);
  const [showAddForm, setShowAddForm] = useState(false);
  const [newPatient, setNewPatient] = useState({
    fullName: '',
    dob: '',
    phone: '',
    dbnId: '',
    dodId: '',
    insurancePlan: 'TRICARE Prime-Active Duty Sponsors',
    primaryIcd10: '',
    primaryDxDesc: '',
  });

  const filteredPatients = patients.filter((p) => {
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return (
      p.fullName.toLowerCase().includes(q) ||
      p.dbnId.toLowerCase().includes(q) ||
      p.dodId.toLowerCase().includes(q) ||
      p.primaryIcd10.toLowerCase().includes(q) ||
      (p.activeAuthNumber || '').toLowerCase().includes(q)
    );
  });

  const selectedPatient =
    patients.find((p) => p.id === selectedPatientId) || filteredPatients[0] || null;
  const patientAuths = selectedPatient
    ? authorizations.filter((a) => a.patientId === selectedPatient.id)
    : [];

  const handleReferralUpload = async (file?: File, sampleFile?: string) => {
    setUploading(true);
    try {
      let res: { patient: Patient; authorization: Authorization };
      if (file) {
        const form = new FormData();
        form.append('file', file);
        res = await apiJson('/api/referrals/parse', { method: 'POST', body: form });
      } else {
        res = await apiJson('/api/referrals/parse', {
          method: 'POST',
          body: JSON.stringify({ sampleFile }),
        });
      }
      await onRefreshAll();
      setSelectedPatientId(res.patient.id);
      onNotify(
        `Gemini AI extracted TriWest Referral for ${res.patient.fullName} (Auth #${res.authorization.triwestRefNumber || 'Saved'}).`,
        'success'
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Referral extraction failed.', 'error');
    } finally {
      setUploading(false);
    }
  };

  const handleCreateManualPatient = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newPatient.fullName.trim()) return;
    try {
      const created = await apiJson<Patient>('/api/patients', {
        method: 'POST',
        body: JSON.stringify(newPatient),
      });
      setShowAddForm(false);
      setNewPatient({
        fullName: '',
        dob: '',
        phone: '',
        dbnId: '',
        dodId: '',
        insurancePlan: 'TRICARE Prime-Active Duty Sponsors',
        primaryIcd10: '',
        primaryDxDesc: '',
      });
      await onRefreshAll();
      setSelectedPatientId(created.id);
      onNotify(`Saved patient ${created.fullName} to SQLite.`, 'success');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to save patient.', 'error');
    }
  };

  return (
    <div className="space-y-6">
      {/* Gemini TriWest Referral PDF Ingestion Bar */}
      <section className="bg-white border border-slate-200 rounded-lg p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-lg font-bold text-slate-900">
            TriWest Patient Referrals & Authorizations
          </h1>
          <p className="text-xs text-slate-600 mt-0.5">
            Upload any TriWest UM4000 Referral PDF to extract beneficiary demographics, DBN/DOD ID, UTN, DMIS, ICD-10, and CPT visit limits via Gemini AI directly into SQLite.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <label
            className={`cursor-pointer inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-[#0369A1] rounded hover:bg-[#075985] transition-colors whitespace-nowrap ${
              uploading ? 'opacity-60 pointer-events-none' : ''
            }`}
          >
            <Upload className="w-3.5 h-3.5" />
            {uploading ? 'Extracting with Gemini AI...' : 'Upload TriWest Referral PDF'}
            <input
              type="file"
              accept="application/pdf,.pdf"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) void handleReferralUpload(file);
                e.target.value = '';
              }}
            />
          </label>
          <button
            type="button"
            disabled={uploading}
            onClick={() => void handleReferralUpload(undefined, 'R._ACEBO_Patient_Referral_39e7c284.pdf')}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap"
          >
            <Sparkles className="w-3.5 h-3.5 text-[#0369A1]" />
            Re-run Gemini on R. ACEBO.pdf
          </button>
          <button
            type="button"
            onClick={() => setShowAddForm((v) => !v)}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded hover:bg-slate-50 whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" />
            Add Patient
          </button>
        </div>
      </section>

      {showAddForm && (
        <form
          onSubmit={handleCreateManualPatient}
          className="bg-white border border-slate-200 rounded-lg p-5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3"
        >
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Full Name *</label>
            <input
              required
              value={newPatient.fullName}
              onChange={(e) => setNewPatient({ ...newPatient, fullName: e.target.value })}
              className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded"
              placeholder="LAST, FIRST or FULL NAME"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">DOB (MM/DD/YYYY)</label>
            <input
              value={newPatient.dob}
              onChange={(e) => setNewPatient({ ...newPatient, dob: e.target.value })}
              className="w-full px-3 py-1.5 text-xs font-mono border border-slate-300 rounded"
              placeholder="02/04/1970"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Phone</label>
            <input
              value={newPatient.phone}
              onChange={(e) => setNewPatient({ ...newPatient, phone: e.target.value })}
              className="w-full px-3 py-1.5 text-xs font-mono border border-slate-300 rounded"
              placeholder="925-381-7152"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">DBN ID</label>
            <input
              value={newPatient.dbnId}
              onChange={(e) => setNewPatient({ ...newPatient, dbnId: e.target.value })}
              className="w-full px-3 py-1.5 text-xs font-mono border border-slate-300 rounded"
              placeholder="00652820300"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">DOD ID</label>
            <input
              value={newPatient.dodId}
              onChange={(e) => setNewPatient({ ...newPatient, dodId: e.target.value })}
              className="w-full px-3 py-1.5 text-xs font-mono border border-slate-300 rounded"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Primary ICD-10</label>
            <input
              value={newPatient.primaryIcd10}
              onChange={(e) => setNewPatient({ ...newPatient, primaryIcd10: e.target.value })}
              className="w-full px-3 py-1.5 text-xs font-mono border border-slate-300 rounded"
              placeholder="R45.82"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Diagnosis Description</label>
            <input
              value={newPatient.primaryDxDesc}
              onChange={(e) => setNewPatient({ ...newPatient, primaryDxDesc: e.target.value })}
              className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded"
              placeholder="Worries / Adjustment disorder"
            />
          </div>
          <div className="flex items-end gap-2">
            <button
              type="submit"
              className="flex-1 px-3 py-1.5 text-xs font-medium text-white bg-[#0369A1] rounded hover:bg-[#075985]"
            >
              Save Patient
            </button>
            <button
              type="button"
              onClick={() => setShowAddForm(false)}
              className="px-3 py-1.5 text-xs text-slate-600 bg-white border border-slate-300 rounded"
            >
              Cancel
            </button>
          </div>
        </form>
      )}

      {/* Split Workspace: Patient List + Authorization Detail */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left Roster */}
        <div className="lg:col-span-5 bg-white border border-slate-200 rounded-lg overflow-hidden">
          <div className="p-3.5 border-b border-slate-200">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search patient, DBN, Auth #, ICD-10..."
                className="w-full pl-8 pr-3 py-1.5 text-xs border border-slate-300 rounded focus:outline-none focus:border-[#0369A1]"
              />
            </div>
          </div>

          <div className="divide-y divide-slate-200 max-h-[600px] overflow-y-auto">
            {filteredPatients.map((p) => {
              const active = selectedPatient?.id === p.id;
              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => setSelectedPatientId(p.id)}
                  className={`w-full text-left px-4 py-3.5 transition-colors block ${
                    active ? 'bg-sky-50/70' : 'hover:bg-slate-50'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className={`text-sm font-medium ${active ? 'text-[#0369A1]' : 'text-slate-900'}`}>
                      {p.fullName}
                    </span>
                    <span className="text-xs font-mono text-slate-500 tabular-nums">
                      {p.activeAuthNumber ? `Auth ${p.activeAuthNumber}` : 'No Auth'}
                    </span>
                  </div>
                  <div className="mt-1 text-xs text-slate-500 font-mono tabular-nums flex flex-wrap gap-x-2">
                    <span>DOB {p.dob || '—'}</span>
                    <span>·</span>
                    <span>DBN {p.dbnId || '—'}</span>
                    {p.primaryIcd10 && (
                      <>
                        <span>·</span>
                        <span className="text-slate-700">{p.primaryIcd10}</span>
                      </>
                    )}
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Right Detail Panel */}
        <div className="lg:col-span-7 bg-white border border-slate-200 rounded-lg overflow-hidden">
          {!selectedPatient ? (
            <div className="p-10 text-center text-sm text-slate-500">
              Select a patient to view demographics, TriWest authorizations, and referral documents.
            </div>
          ) : (
            <div>
              <div className="px-6 py-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <h2 className="font-display text-base font-bold text-slate-900">
                    {selectedPatient.fullName}
                  </h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    {selectedPatient.insurancePlan || 'TRICARE West'}
                    {selectedPatient.primaryIcd10
                      ? ` · Primary DX ${selectedPatient.primaryIcd10} (${selectedPatient.primaryDxDesc})`
                      : ''}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  {selectedPatient.referralPdfUrl && (
                    <button
                      type="button"
                      onClick={() =>
                        onPreviewPdf({
                          title: `${selectedPatient.fullName} — TriWest Patient Referral`,
                          subtitle: selectedPatient.referralFilename,
                          url: selectedPatient.referralPdfUrl,
                          requiresAuth: selectedPatient.referralPdfUrl.startsWith('/api/'),
                          filename: selectedPatient.referralFilename || 'referral.pdf',
                        })
                      }
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded hover:bg-slate-50 whitespace-nowrap"
                    >
                      <FileText className="w-3.5 h-3.5 text-[#0369A1]" />
                      Open Referral PDF
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() =>
                      onOpenVoiceSms({
                        patientId: selectedPatient.id,
                        patientName: selectedPatient.fullName,
                        phoneNumber: selectedPatient.phone,
                      })
                    }
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded hover:bg-slate-50 whitespace-nowrap"
                  >
                    <PhoneCall className="w-3.5 h-3.5" />
                    Call / SMS
                  </button>
                  <button
                    type="button"
                    onClick={() => onStartSuperbillForPatient(selectedPatient, patientAuths[0])}
                    className="px-3.5 py-1.5 text-xs font-medium text-white bg-[#0369A1] rounded hover:bg-[#075985] whitespace-nowrap"
                  >
                    New Superbill
                  </button>
                </div>
              </div>

              <div className="p-6 space-y-6">
                {/* Beneficiary Demographics Grid */}
                <dl className="grid grid-cols-2 sm:grid-cols-3 gap-4 text-xs">
                  <div>
                    <dt className="text-slate-500">Date of Birth</dt>
                    <dd className="mt-0.5 font-mono font-medium text-slate-900 tabular-nums">
                      {selectedPatient.dob || '—'}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-slate-500">Phone</dt>
                    <dd className="mt-0.5 font-mono font-medium text-slate-900 tabular-nums">
                      {selectedPatient.phone || '—'}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-slate-500">DBN ID</dt>
                    <dd className="mt-0.5 font-mono font-medium text-slate-900 tabular-nums">
                      {selectedPatient.dbnId || '—'}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-slate-500">DOD ID</dt>
                    <dd className="mt-0.5 font-mono font-medium text-slate-900 tabular-nums">
                      {selectedPatient.dodId || '—'}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-slate-500">Sponsor / SSN</dt>
                    <dd className="mt-0.5 font-mono font-medium text-slate-900 tabular-nums">
                      {selectedPatient.sponsorName || '—'} {selectedPatient.sponsorSsnLast4}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-slate-500">Group / DMIS</dt>
                    <dd className="mt-0.5 font-mono font-medium text-slate-900">
                      {selectedPatient.groupNumber || '—'}
                    </dd>
                  </div>
                </dl>

                {selectedPatient.clinicalNotes && (
                  <div className="pt-4 border-t border-slate-200">
                    <div className="text-xs font-medium text-slate-700 mb-1">
                      Referral Clinical Message & Notes
                    </div>
                    <p className="text-xs text-slate-600 leading-relaxed">
                      {selectedPatient.clinicalNotes}
                    </p>
                  </div>
                )}

                {/* Authorizations */}
                <div className="pt-4 border-t border-slate-200 space-y-4">
                  <h3 className="font-display text-sm font-semibold text-slate-900">
                    TriWest Authorizations ({patientAuths.length})
                  </h3>

                  {patientAuths.length === 0 ? (
                    <p className="text-xs text-slate-500">
                      No TriWest authorization extracted yet for {selectedPatient.fullName}. Upload their referral PDF above ({selectedPatient.referralFilename || 'Referral.pdf'}) to extract UTN, auth dates, and CPT visit limits automatically.
                    </p>
                  ) : (
                    patientAuths.map((auth) => (
                      <div key={auth.id} className="border border-slate-200 rounded-md overflow-hidden">
                        <div className="px-4 py-3 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2 text-xs">
                          <div className="font-mono font-semibold text-slate-900 tabular-nums">
                            Ref #{auth.triwestRefNumber} · {auth.status}
                          </div>
                          <div className="font-mono text-slate-600 tabular-nums">
                            Valid {auth.validFrom} to {auth.validTo}
                          </div>
                        </div>

                        <div className="p-4 space-y-4">
                          <dl className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                            <div>
                              <dt className="text-slate-500">UTN</dt>
                              <dd className="font-mono text-slate-900 break-all">{auth.utn || '—'}</dd>
                            </div>
                            <div>
                              <dt className="text-slate-500">MTF Order #</dt>
                              <dd className="font-mono text-slate-900">{auth.mtfOrderNumber || '—'}</dd>
                            </div>
                            <div>
                              <dt className="text-slate-500">DMIS / Facility</dt>
                              <dd className="text-slate-900">
                                {auth.dmisCode} {auth.dmisName}
                              </dd>
                            </div>
                            <div>
                              <dt className="text-slate-500">Requesting Provider</dt>
                              <dd className="text-slate-900">
                                {auth.requestingProvider} {auth.requestingNpi ? `(NPI ${auth.requestingNpi})` : ''}
                                {auth.mtfFax ? ` · Fax ${auth.mtfFax}` : ''}
                              </dd>
                            </div>
                          </dl>

                          {auth.authorizedServices.length > 0 && (
                            <div className="overflow-x-auto border border-slate-200 rounded">
                              <table className="w-full text-left text-xs">
                                <thead>
                                  <tr className="bg-slate-50 border-b border-slate-200 text-slate-500">
                                    <th className="py-2 px-3">CPT/HCPCS Range</th>
                                    <th className="py-2 px-3">Authorized Service</th>
                                    <th className="py-2 px-3 text-right">Limit</th>
                                  </tr>
                                </thead>
                                <tbody className="divide-y divide-slate-200">
                                  {auth.authorizedServices.map((svc, idx) => (
                                    <tr key={idx}>
                                      <td className="py-2 px-3 font-mono text-slate-900 whitespace-nowrap">
                                        {svc.codeLow}
                                        {svc.codeHigh && svc.codeHigh !== svc.codeLow
                                          ? ` – ${svc.codeHigh}`
                                          : ''}
                                      </td>
                                      <td className="py-2 px-3 text-slate-700">{svc.description}</td>
                                      <td className="py-2 px-3 text-right font-mono tabular-nums text-slate-900 whitespace-nowrap">
                                        {svc.qty} {svc.unitType}
                                      </td>
                                    </tr>
                                  ))}
                                </tbody>
                              </table>
                            </div>
                          )}
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
