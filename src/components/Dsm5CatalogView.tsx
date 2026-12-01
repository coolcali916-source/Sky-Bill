import React, { useMemo, useState } from 'react';
import {
  ArrowRight,
  BookOpen,
  ClipboardList,
  Plus,
  Search,
  X,
} from 'lucide-react';
import { apiJson } from '../lib/api.ts';
import {
  DEFAULT_DSM5_CATALOG,
  DSM5_CATEGORIES,
  generateBasicTreatmentPlan,
} from '../shared/dsm5Catalog.ts';
import type { Claim, Dsm5CodeEntry } from '../types/skybill.ts';

interface Dsm5CatalogViewProps {
  dsm5Codes: Dsm5CodeEntry[];
  claims: Claim[];
  onOpenClaim: (claimId: number) => void;
  onRefreshAll: () => Promise<void>;
  onNotify: (msg: string, tone?: 'success' | 'error') => void;
}

const VISIT_PRESETS = [1, 4, 6, 8, 12, 16, 24, 30];

export function Dsm5CatalogView({
  dsm5Codes,
  claims,
  onOpenClaim,
  onRefreshAll,
  onNotify,
}: Dsm5CatalogViewProps) {
  const catalog = dsm5Codes.length > 0 ? dsm5Codes : DEFAULT_DSM5_CATALOG;

  const [subTab, setSubTab] = useState<'directory' | 'active_plans'>('directory');
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [selectedCode, setSelectedCode] = useState<string>(catalog[0]?.code || 'F43.12');
  const [simulatedVisits, setSimulatedVisits] = useState<number>(12);

  // Add Custom DSM-5 Code modal/panel
  const [addOpen, setAddOpen] = useState(false);
  const [savingCode, setSavingCode] = useState(false);
  const [newCode, setNewCode] = useState('');
  const [newLabel, setNewLabel] = useState('');
  const [newCategory, setNewCategory] = useState<string>(DSM5_CATEGORIES[0]);
  const [newModality, setNewModality] = useState('Cognitive Behavioral Therapy (CBT)');
  const [newTool, setNewTool] = useState('PHQ-9 / GAD-7');
  const [newGoal, setNewGoal] = useState('');
  const [newDischarge, setNewDischarge] = useState('');

  const filteredCatalog = useMemo(() => {
    const q = search.trim().toLowerCase();
    return catalog.filter((entry) => {
      if (categoryFilter !== 'all' && entry.category !== categoryFilter) return false;
      if (!q) return true;
      return (
        entry.code.toLowerCase().includes(q) ||
        entry.dsm5Label.toLowerCase().includes(q) ||
        entry.category.toLowerCase().includes(q) ||
        entry.modality.toLowerCase().includes(q) ||
        entry.measurementTool.toLowerCase().includes(q)
      );
    });
  }, [catalog, search, categoryFilter]);

  const activeEntry = useMemo(
    () => catalog.find((c) => c.code === selectedCode) || filteredCatalog[0] || catalog[0],
    [catalog, filteredCatalog, selectedCode]
  );

  const simulatedPlan = useMemo(() => {
    if (!activeEntry) return null;
    return generateBasicTreatmentPlan({
      slot: 'A',
      code: activeEntry.code,
      authorizedAppointments: simulatedVisits,
      catalog,
    });
  }, [activeEntry, simulatedVisits, catalog]);

  const claimsWithPlans = useMemo(() => {
    return claims.filter((c) => (c.treatmentPlans && c.treatmentPlans.length > 0) || c.primaryIcd10);
  }, [claims]);

  const handleSaveCustomCode = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newCode.trim() || !newLabel.trim()) {
      onNotify('Enter both a DSM-5 / ICD-10 code and disorder label.', 'error');
      return;
    }
    setSavingCode(true);
    try {
      const created = await apiJson<Dsm5CodeEntry>('/api/dsm5', {
        method: 'POST',
        body: JSON.stringify({
          code: newCode.trim().toUpperCase(),
          dsm5Label: newLabel.trim(),
          category: newCategory,
          modality: newModality.trim() || undefined,
          measurementTool: newTool.trim() || undefined,
          coreGoals: newGoal.trim() ? [newGoal.trim()] : undefined,
          dischargeCriteria: newDischarge.trim() || undefined,
        }),
      });
      await onRefreshAll();
      setSelectedCode(created.code);
      setAddOpen(false);
      setNewCode('');
      setNewLabel('');
      setNewGoal('');
      setNewDischarge('');
      onNotify(`Saved DSM-5 code ${created.code} (${created.dsm5Label}) to SQLite.`, 'success');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to save custom DSM-5 code.', 'error');
    } finally {
      setSavingCode(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Page Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-xl font-bold text-slate-900">
            DSM-5 Codes &amp; Authorized-Visit Treatment Plans
          </h1>
          <p className="text-xs text-slate-500 mt-1">
            Browse DSM-5-TR / ICD-10-CM diagnoses, preview treatment plans scaled to TriWest authorized appointments, and review active claim plans.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <div className="inline-flex items-center p-0.5 bg-white border border-slate-300 rounded">
            <button
              type="button"
              onClick={() => setSubTab('directory')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded transition-colors ${
                subTab === 'directory' ? 'bg-[#0369A1] text-white' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <BookOpen className="w-3.5 h-3.5" />
              DSM-5 Directory ({catalog.length})
            </button>
            <button
              type="button"
              onClick={() => setSubTab('active_plans')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded transition-colors ${
                subTab === 'active_plans' ? 'bg-[#0369A1] text-white' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <ClipboardList className="w-3.5 h-3.5" />
              Claim Treatment Plans ({claimsWithPlans.length})
            </button>
          </div>

          <button
            type="button"
            onClick={() => setAddOpen((v) => !v)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-[#0369A1] rounded hover:bg-[#075985]"
          >
            <Plus className="w-3.5 h-3.5" />
            Add Custom DSM-5
          </button>
        </div>
      </div>

      {/* Add Custom DSM-5 Drawer */}
      {addOpen && (
        <form
          onSubmit={(e) => void handleSaveCustomCode(e)}
          className="bg-white border border-slate-200 rounded-lg p-5 space-y-4"
        >
          <div className="flex items-center justify-between border-b border-slate-200 pb-3">
            <h2 className="font-display text-sm font-semibold text-slate-900">
              Add Custom DSM-5 / ICD-10-CM Code
            </h2>
            <button
              type="button"
              onClick={() => setAddOpen(false)}
              className="p-1 text-slate-400 hover:text-slate-700"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                DSM-5 / ICD-10 Code *
              </label>
              <input
                value={newCode}
                onChange={(e) => setNewCode(e.target.value)}
                placeholder="e.g. F43.89"
                className="w-full px-3 py-1.5 text-xs font-mono border border-slate-300 rounded focus:outline-none focus:border-[#0369A1]"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-700 mb-1">
                DSM-5 Disorder Name *
              </label>
              <input
                value={newLabel}
                onChange={(e) => setNewLabel(e.target.value)}
                placeholder="Other Specified Trauma- and Stressor-Related Disorder"
                className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded focus:outline-none focus:border-[#0369A1]"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Category</label>
              <select
                value={newCategory}
                onChange={(e) => setNewCategory(e.target.value)}
                className="w-full px-3 py-1.5 text-xs bg-white border border-slate-300 rounded"
              >
                {DSM5_CATEGORIES.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Recommended Clinical Modality
              </label>
              <input
                value={newModality}
                onChange={(e) => setNewModality(e.target.value)}
                className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Outcome Measure
              </label>
              <input
                value={newTool}
                onChange={(e) => setNewTool(e.target.value)}
                placeholder="PCL-5, PHQ-9, GAD-7"
                className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Primary Goal (Optional)
              </label>
              <input
                value={newGoal}
                onChange={(e) => setNewGoal(e.target.value)}
                placeholder="Measurable symptom reduction goal"
                className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded"
              />
            </div>
            <div className="sm:col-span-4">
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Discharge Criteria (Optional)
              </label>
              <input
                value={newDischarge}
                onChange={(e) => setNewDischarge(e.target.value)}
                placeholder="Clinically meaningful symptom reduction and relapse-prevention mastery"
                className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded"
              />
            </div>
          </div>
          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => setAddOpen(false)}
              className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded hover:bg-slate-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={savingCode}
              className="px-4 py-1.5 text-xs font-medium text-white bg-[#0369A1] rounded hover:bg-[#075985] disabled:opacity-60"
            >
              {savingCode ? 'Saving...' : 'Save DSM-5 Code'}
            </button>
          </div>
        </form>
      )}

      {subTab === 'directory' ? (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left Searchable DSM-5 Directory */}
          <div className="lg:col-span-5 bg-white border border-slate-200 rounded-lg overflow-hidden">
            <div className="p-3.5 border-b border-slate-200 space-y-2.5 bg-slate-50/70">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search DSM-5 code, PTSD, MDD, insomnia, GAD..."
                  className="w-full pl-8 pr-3 py-1.5 text-xs bg-white border border-slate-300 rounded focus:outline-none focus:border-[#0369A1]"
                />
              </div>
              <select
                value={categoryFilter}
                onChange={(e) => setCategoryFilter(e.target.value)}
                className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded"
              >
                <option value="all">All DSM-5 Chapters ({catalog.length})</option>
                {DSM5_CATEGORIES.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>
            </div>

            <div className="divide-y divide-slate-200 max-h-[640px] overflow-y-auto">
              {filteredCatalog.map((entry) => {
                const isSelected = activeEntry?.code === entry.code;
                return (
                  <button
                    key={entry.code}
                    type="button"
                    onClick={() => setSelectedCode(entry.code)}
                    className={`w-full text-left px-4 py-3 transition-colors block ${
                      isSelected ? 'bg-sky-50/80' : 'hover:bg-slate-50'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span
                        className={`font-mono text-xs font-semibold ${
                          isSelected ? 'text-[#0369A1]' : 'text-slate-900'
                        }`}
                      >
                        {entry.code}
                      </span>
                      <span className="text-[11px] text-slate-500 truncate">
                        {entry.measurementTool}
                      </span>
                    </div>
                    <div className="text-xs font-medium text-slate-800 mt-0.5 leading-snug">
                      {entry.dsm5Label}
                    </div>
                    <div className="text-[11px] text-slate-500 mt-0.5 truncate">
                      {entry.category} · {entry.modality}
                    </div>
                  </button>
                );
              })}
              {filteredCatalog.length === 0 && (
                <div className="p-6 text-center text-xs text-slate-500">
                  No matching DSM-5 codes found.
                </div>
              )}
            </div>
          </div>

          {/* Right Authorized-Visit Basic Treatment Plan Simulator */}
          <div className="lg:col-span-7 bg-white border border-slate-200 rounded-lg overflow-hidden">
            {activeEntry && simulatedPlan ? (
              <div className="divide-y divide-slate-200">
                <div className="p-5 bg-slate-50/60">
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <div>
                      <span className="font-mono text-sm font-bold text-[#0369A1]">
                        {activeEntry.code}
                      </span>
                      <span className="mx-2 text-slate-300">|</span>
                      <span className="text-xs text-slate-500">{activeEntry.category}</span>
                    </div>
                    <span className="text-xs font-mono text-slate-600">
                      Measure: {activeEntry.measurementTool}
                    </span>
                  </div>
                  <h2 className="font-display text-base font-bold text-slate-900 mt-1">
                    {activeEntry.dsm5Label}
                  </h2>
                  <p className="text-xs text-slate-600 mt-1">
                    Recommended Modality: <span className="font-medium text-slate-800">{activeEntry.modality}</span>
                  </p>
                </div>

                {/* Authorized Visits Scaler */}
                <div className="p-5 space-y-3">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div>
                      <h3 className="text-xs font-semibold text-slate-900 uppercase tracking-wide">
                        Authorized Appointments Scaler
                      </h3>
                      <p className="text-xs text-slate-500 mt-0.5">
                        Adjust authorized visit count to preview how SkyBill automatically scales treatment phases on claims.
                      </p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <label className="text-xs text-slate-600">Authorized Visits:</label>
                      <input
                        type="number"
                        min={1}
                        max={120}
                        value={simulatedVisits}
                        onChange={(e) =>
                          setSimulatedVisits(Math.max(1, Math.min(120, Number(e.target.value) || 1)))
                        }
                        className="w-16 px-2 py-1 text-xs font-mono text-center border border-slate-300 rounded"
                      />
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {VISIT_PRESETS.map((n) => (
                      <button
                        key={n}
                        type="button"
                        onClick={() => setSimulatedVisits(n)}
                        className={`px-2.5 py-1 text-xs font-mono rounded border transition-colors ${
                          simulatedVisits === n
                            ? 'bg-[#0369A1] text-white border-[#0369A1]'
                            : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                        }`}
                      >
                        {n} {n === 1 ? 'visit' : 'visits'}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Generated Basic Treatment Plan Preview */}
                <div className="p-5 space-y-4">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                    <div className="p-3 bg-slate-50 border border-slate-200 rounded">
                      <span className="text-slate-500 block">Recommended Cadence</span>
                      <span className="font-medium text-slate-900 mt-0.5 block">
                        {simulatedPlan.frequency}
                      </span>
                    </div>
                    <div className="p-3 bg-slate-50 border border-slate-200 rounded">
                      <span className="text-slate-500 block">Outcome Tracking</span>
                      <span className="font-medium text-slate-900 mt-0.5 block">
                        {simulatedPlan.measurementTool} across {simulatedPlan.authorizedAppointments} authorized visits
                      </span>
                    </div>
                  </div>

                  <div>
                    <h4 className="text-xs font-semibold text-slate-900 mb-1.5">
                      Measurable Treatment Objectives
                    </h4>
                    <ul className="space-y-1.5 text-xs text-slate-700 list-disc pl-4">
                      {simulatedPlan.objectives.map((obj, idx) => (
                        <li key={idx} className="leading-relaxed">
                          {obj}
                        </li>
                      ))}
                    </ul>
                  </div>

                  <div>
                    <h4 className="text-xs font-semibold text-slate-900 mb-2">
                      Phased Session Plan ({simulatedPlan.authorizedAppointments} Authorized Appointments)
                    </h4>
                    <div className="space-y-2.5">
                      {simulatedPlan.sessionPhases.map((phase, idx) => (
                        <div
                          key={idx}
                          className="p-3 border border-slate-200 rounded bg-white"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-semibold text-slate-900">
                              {phase.phaseTitle}
                            </span>
                            <span className="font-mono text-[11px] font-semibold text-[#0369A1] shrink-0">
                              {phase.sessionRange}
                            </span>
                          </div>
                          <p className="text-xs text-slate-600 mt-1 leading-relaxed">
                            {phase.focus}
                          </p>
                        </div>
                      ))}
                    </div>
                  </div>

                  <div className="p-3 bg-slate-50 border border-slate-200 rounded text-xs">
                    <span className="font-semibold text-slate-900 block mb-0.5">
                      Discharge / Continuation Criteria
                    </span>
                    <span className="text-slate-600 leading-relaxed">
                      {simulatedPlan.dischargeCriteria}
                    </span>
                  </div>
                </div>
              </div>
            ) : null}
          </div>
        </div>
      ) : (
        /* Active Claim Treatment Plans Tab */
        <div className="space-y-4">
          {claimsWithPlans.length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-lg p-8 text-center text-xs text-slate-500">
              No claims with DSM-5 treatment plans yet. Add DSM-5 codes in the Superbill Builder to auto-generate plans.
            </div>
          ) : (
            claimsWithPlans.map((claim) => {
              const plans = claim.treatmentPlans || [];
              return (
                <div
                  key={claim.id}
                  className="bg-white border border-slate-200 rounded-lg overflow-hidden"
                >
                  <div className="px-5 py-3.5 border-b border-slate-200 bg-slate-50/70 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div>
                      <div className="flex items-center gap-2 text-xs">
                        <span className="font-mono font-semibold text-[#0369A1]">
                          {claim.claimNumber}
                        </span>
                        <span className="text-slate-300">·</span>
                        <span className="font-semibold text-slate-900">{claim.patientName}</span>
                        <span className="text-slate-300">·</span>
                        <span className="font-mono text-slate-600">
                          {claim.authorizedAppointments || 12} Authorized Visits
                        </span>
                      </div>
                      <div className="text-[11px] text-slate-500 mt-0.5">
                        Auth #{claim.authNumber || 'None'} · {plans.length}{' '}
                        {plans.length === 1 ? 'DSM-5 Treatment Plan' : 'DSM-5 Treatment Plans'}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => onOpenClaim(claim.id)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#0369A1] bg-white border border-slate-300 rounded hover:bg-slate-50 shrink-0"
                    >
                      Edit Plans in Superbill
                      <ArrowRight className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  <div className="p-5 grid grid-cols-1 md:grid-cols-2 gap-4">
                    {plans.map((plan) => (
                      <div
                        key={`${claim.id}-${plan.slot}-${plan.dsm5Code}`}
                        className="border border-slate-200 rounded-md p-4 space-y-2.5"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <span className="font-mono text-[11px] font-semibold text-slate-500">
                              Dx {plan.slot}
                            </span>
                            <span className="font-mono text-xs font-bold text-[#0369A1]">
                              {plan.dsm5Code}
                            </span>
                          </div>
                          <span className="font-mono text-[11px] text-slate-600">
                            {plan.authorizedAppointments} visits · {plan.measurementTool}
                          </span>
                        </div>
                        <div className="text-xs font-semibold text-slate-900">
                          {plan.dsm5Label}
                        </div>
                        <div className="text-[11px] text-slate-600">
                          {plan.modality} · {plan.frequency}
                        </div>
                        <div className="text-xs text-slate-700 leading-relaxed border-t border-slate-100 pt-2">
                          <span className="font-medium text-slate-900">Primary Goal: </span>
                          {plan.primaryGoal}
                        </div>
                        <div className="space-y-1 pt-1">
                          {plan.sessionPhases.map((ph, idx) => (
                            <div key={idx} className="text-[11px] text-slate-600 flex gap-2">
                              <span className="font-mono font-semibold text-slate-800 shrink-0">
                                {ph.sessionRange}:
                              </span>
                              <span>{ph.phaseTitle}</span>
                            </div>
                          ))}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              );
            })
          )}
        </div>
      )}
    </div>
  );
}
