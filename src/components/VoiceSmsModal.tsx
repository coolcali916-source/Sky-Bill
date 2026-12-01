import React, { useMemo, useState } from 'react';
import { Check, Copy, ExternalLink, MessageSquare, PhoneCall, Plus, X } from 'lucide-react';
import { apiJson } from '../lib/api.ts';
import type { CommunicationLog, GoogleVoiceAccount } from '../types/skybill.ts';

interface VoiceSmsModalProps {
  patientId: number;
  patientName: string;
  phoneNumber: string;
  appointmentId?: number | null;
  appointmentDate?: string;
  appointmentTime?: string;
  providerPhone: string;
  voiceAccounts: GoogleVoiceAccount[];
  onOpenVoiceSettings?: () => void;
  onClose: () => void;
  onLogged: (log: CommunicationLog) => void;
}

function normalizeUsDigits(raw: string): string {
  const digits = (raw || '').replace(/\D/g, '');
  if (digits.length === 11 && digits.startsWith('1')) return digits.slice(1);
  return digits;
}

export function VoiceSmsModal({
  patientId,
  patientName,
  phoneNumber: initialPhone,
  appointmentId,
  appointmentDate,
  appointmentTime,
  providerPhone,
  voiceAccounts,
  onOpenVoiceSettings,
  onClose,
  onLogged,
}: VoiceSmsModalProps) {
  const defaultAccount = useMemo(
    () => voiceAccounts.find((a) => a.isDefault) || voiceAccounts[0] || null,
    [voiceAccounts]
  );
  const [selectedAccountId, setSelectedAccountId] = useState<number | ''>(
    defaultAccount ? defaultAccount.id : ''
  );

  const selectedAccount = useMemo(
    () => voiceAccounts.find((a) => a.id === selectedAccountId) || defaultAccount,
    [voiceAccounts, selectedAccountId, defaultAccount]
  );

  const activeCallbackNumber = selectedAccount?.phoneNumber || providerPhone;

  const firstName = patientName.split(/\s+/)[0] || 'Patient';
  const formattedFirst = firstName.charAt(0).toUpperCase() + firstName.slice(1).toLowerCase();
  const defaultTemplate = appointmentDate
    ? `Hi ${formattedFirst}, this is Dr. Jason Smith's office (Sky Therapist). Friendly reminder of your upcoming telehealth appointment on ${appointmentDate}${appointmentTime ? ` at ${appointmentTime}` : ''}. Please reply CONFIRM or call ${activeCallbackNumber} if you need to reschedule.`
    : `Hi ${formattedFirst}, this is Dr. Jason Smith's office (Sky Therapist) reaching out regarding your TRICARE West behavioral health referral. Please reply or call ${activeCallbackNumber} to confirm your telehealth appointment time.`;

  const [phone, setPhone] = useState(initialPhone || '');
  const [message, setMessage] = useState(defaultTemplate);
  const [copied, setCopied] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const cleanDigits = normalizeUsDigits(phone);
  const isValidPhone = cleanDigits.length === 10;
  const authUserParam = selectedAccount?.accountEmail
    ? `authuser=${encodeURIComponent(selectedAccount.accountEmail)}`
    : '';

  const gvCallUrl = isValidPhone
    ? `https://voice.google.com/u/0/calls?a=nc,%2B1${cleanDigits}${authUserParam ? `&${authUserParam}` : ''}`
    : `https://voice.google.com/u/0/calls${authUserParam ? `?${authUserParam}` : ''}`;
  const gvSmsUrl = isValidPhone
    ? `https://voice.google.com/u/0/messages?itemId=t.%2B1${cleanDigits}${authUserParam ? `&${authUserParam}` : ''}`
    : `https://voice.google.com/u/0/messages${authUserParam ? `?${authUserParam}` : ''}`;

  const handleCopyMessage = async () => {
    try {
      await navigator.clipboard.writeText(message);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setError('Clipboard copy was blocked by the browser.');
    }
  };

  const logOutreach = async (channel: 'voice_call' | 'sms') => {
    if (!phone.trim()) {
      setError('Enter a patient phone number first.');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      if (channel === 'sms') {
        try {
          await navigator.clipboard.writeText(message);
          setCopied(true);
        } catch {
          // non-fatal
        }
      }
      const created = await apiJson<CommunicationLog>('/api/communications', {
        method: 'POST',
        body: JSON.stringify({
          patientId,
          appointmentId: appointmentId ?? null,
          channel,
          phoneNumber: phone.trim(),
          voiceAccountEmail: selectedAccount?.accountEmail || '',
          voiceAccountNumber: selectedAccount?.phoneNumber || providerPhone,
          messageBody: channel === 'sms' ? message : `Google Voice outbound call placed to ${phone.trim()}`,
          status: 'launched_gv',
        }),
      });
      onLogged(created);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to log outreach.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Google Voice Outreach"
    >
      <div className="bg-white border border-slate-200 rounded-lg w-full max-w-lg overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
          <div>
            <h3 className="font-display text-base font-semibold text-slate-900">
              Google Voice Call & SMS Reminder
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              {patientName} {appointmentDate ? `· Appt ${appointmentDate}` : ''}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="p-1.5 text-slate-500 hover:text-slate-900 rounded hover:bg-slate-100"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          {/* Connected Google Voice Account Selector */}
          <div className="p-3 bg-slate-50 border border-slate-200 rounded-md space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <label className="text-xs font-medium text-slate-700">
                Google Voice Account
              </label>
              {onOpenVoiceSettings && (
                <button
                  type="button"
                  onClick={onOpenVoiceSettings}
                  className="inline-flex items-center gap-1 text-xs font-medium text-[#0369A1] hover:underline"
                >
                  <Plus className="w-3 h-3" />
                  {voiceAccounts.length > 0 ? 'Manage Accounts' : 'Connect Google Voice'}
                </button>
              )}
            </div>
            {voiceAccounts.length > 0 ? (
              <select
                value={selectedAccount?.id ?? ''}
                onChange={(e) => setSelectedAccountId(Number(e.target.value))}
                className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded focus:outline-none focus:border-[#0369A1]"
              >
                {voiceAccounts.map((acc) => (
                  <option key={acc.id} value={acc.id}>
                    {acc.accountLabel} ({acc.accountEmail})
                    {acc.phoneNumber ? ` · ${acc.phoneNumber}` : ''}
                    {acc.isDefault ? ' [Default]' : ''}
                  </option>
                ))}
              </select>
            ) : (
              <p className="text-xs text-slate-600">
                No Google Voice account connected yet. Launches default browser Google Voice session using clinic callback number <span className="font-mono">{providerPhone}</span>.
              </p>
            )}
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1.5">
              Patient Phone Number
            </label>
            <input
              type="tel"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="e.g. 925-381-7152"
              className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-300 rounded focus:outline-none focus:border-[#0369A1]"
            />
            {!isValidPhone && phone.trim().length > 0 && (
              <p className="text-xs text-amber-700 mt-1">
                Enter a 10-digit US phone number to pre-fill the Google Voice dialer/SMS thread.
              </p>
            )}
          </div>

          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label className="text-xs font-medium text-slate-700">
                SMS Reminder Message (HIPAA-Conscious Template)
              </label>
              <button
                type="button"
                onClick={handleCopyMessage}
                className="inline-flex items-center gap-1 text-xs font-medium text-[#0369A1] hover:underline"
              >
                {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                {copied ? 'Copied' : 'Copy Text'}
              </button>
            </div>
            <textarea
              rows={4}
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded focus:outline-none focus:border-[#0369A1] leading-relaxed"
            />
            <p className="text-xs text-slate-500 mt-1">
              Clicking Launch SMS copies this reminder to your clipboard, logs the outreach in SQLite, and opens Google Voice
              {selectedAccount ? ` as ${selectedAccount.accountEmail}` : ''}.
            </p>
          </div>

          {error && (
            <div className="p-3 rounded border border-red-200 bg-red-50 text-xs text-red-700">
              {error}
            </div>
          )}

          <div className="pt-2 border-t border-slate-200 flex flex-wrap items-center justify-end gap-2.5">
            <button
              type="button"
              onClick={onClose}
              className="px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded hover:bg-slate-50"
            >
              Cancel
            </button>
            <a
              href={gvCallUrl}
              target="_blank"
              rel="noopener noreferrer"
              onClick={() => void logOutreach('voice_call')}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-800 bg-slate-100 border border-slate-300 rounded hover:bg-slate-200 transition-colors whitespace-nowrap"
            >
              <PhoneCall className="w-3.5 h-3.5" />
              Call via Google Voice
              <ExternalLink className="w-3 h-3 opacity-70" />
            </a>
            <a
              href={gvSmsUrl}
              target="_blank"
              rel="noopener noreferrer"
              onClick={() => void logOutreach('sms')}
              className={`inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-[#0369A1] rounded hover:bg-[#075985] transition-colors whitespace-nowrap ${
                saving ? 'opacity-70 pointer-events-none' : ''
              }`}
            >
              <MessageSquare className="w-3.5 h-3.5" />
              Launch SMS & Log
              <ExternalLink className="w-3 h-3 opacity-80" />
            </a>
          </div>
        </div>
      </div>
    </div>
  );
}
