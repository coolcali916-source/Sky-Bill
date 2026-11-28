import React, { useEffect, useState } from 'react';
import {
  CalendarPlus,
  CheckCircle2,
  FileText,
  Mail,
  PhoneCall,
  RefreshCw,
  Sparkles,
  Upload,
} from 'lucide-react';
import { apiJson } from '../lib/api.ts';
import type {
  Appointment,
  EmailSyncLog,
  GmailScheduleVetMessage,
  Patient,
} from '../types/skybill.ts';
import { GoogleSignInButton } from './GoogleSignInButton.tsx';

interface ScheduleVetInboxViewProps {
  authProvider: 'google' | 'microsoft';
  hasGmailToken: boolean;
  onReconnectGmail: () => Promise<void>;
  appointments: Appointment[];
  patients: Patient[];
  emailLogs: EmailSyncLog[];
  onRefreshAll: () => Promise<void>;
  onStartSuperbillFromAppointment: (appt: Appointment) => void;
  onPreviewPdf: (opts: { title: string; subtitle?: string; url: string; requiresAuth?: boolean; filename?: string }) => void;
  onOpenVoiceSms: (opts: {
    patientId: number;
    patientName: string;
    phoneNumber: string;
    appointmentId?: number | null;
    appointmentDate?: string;
    appointmentTime?: string;
  }) => void;
  onNotify: (msg: string, tone?: 'success' | 'error') => void;
}

export function ScheduleVetInboxView({
  authProvider,
  hasGmailToken,
  onReconnectGmail,
  appointments,
  patients,
  emailLogs,
  onRefreshAll,
  onStartSuperbillFromAppointment,
  onPreviewPdf,
  onOpenVoiceSms,
  onNotify,
}: ScheduleVetInboxViewProps) {
  const [sourceTab, setSourceTab] = useState<'gmail' | 'outlook' | 'import'>(
    authProvider === 'microsoft' ? 'outlook' : 'gmail'
  );
  const [gmailQuery, setGmailQuery] = useState(
    '(schedulevet OR skytherapist OR "New Skytherapist Appointment") has:attachment'
  );
  const [gmailMessages, setGmailMessages] = useState<GmailScheduleVetMessage[]>([]);
  const [loadingGmail, setLoadingGmail] = useState(false);

  const [outlookStatus, setOutlookStatus] = useState<{
    configured: boolean;
    connected: boolean;
    accountEmail?: string;
    callbackUrl: string;
  } | null>(null);
  const [outlookMessages, setOutlookMessages] = useState<GmailScheduleVetMessage[]>([]);
  const [loadingOutlook, setLoadingOutlook] = useState(false);

  const [importingMsgId, setImportingMsgId] = useState<string | null>(null);
  const [extractingAttId, setExtractingAttId] = useState<string | null>(null);

  // Manual / PDF email parser state
  const [emailText, setEmailText] = useState('');
  const [parsingEmail, setParsingEmail] = useState(false);

  // Appointment filter + manual quick add
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [showAddAppt, setShowAddAppt] = useState(false);
  const [newAppt, setNewAppt] = useState({
    patientId: patients[0]?.id ? String(patients[0].id) : '',
    appointmentDate: new Date().toISOString().slice(0, 10),
    appointmentTime: '10:00',
    cptCode: '90834',
    serviceType: 'Psychotherapy (45 min)',
    telehealth: true,
    notes: '',
  });

  useEffect(() => {
    apiJson<typeof outlookStatus>('/api/outlook/status')
      .then((st) => setOutlookStatus(st))
      .catch(() => {});
  }, []);

  useEffect(() => {
    const handleOAuthMsg = (event: MessageEvent) => {
      const origin = event.origin || '';
      if (
        origin !== window.location.origin &&
        !origin.endsWith('.run.app') &&
        !origin.includes('localhost')
      ) {
        return;
      }
      if (event.data?.type === 'OAUTH_AUTH_SUCCESS' && event.data?.provider === 'outlook') {
        apiJson<typeof outlookStatus>('/api/outlook/status')
          .then((st) => {
            setOutlookStatus(st);
            onNotify('Outlook connected. Loading ScheduleVet emails...', 'success');
            void fetchOutlookEmails();
          })
          .catch(() => {});
      }
    };
    window.addEventListener('message', handleOAuthMsg);
    return () => window.removeEventListener('message', handleOAuthMsg);
  }, []);

  const fetchGmailEmails = async () => {
    setLoadingGmail(true);
    try {
      const data = await apiJson<{ messages: GmailScheduleVetMessage[] }>(
        `/api/gmail/schedulevet?q=${encodeURIComponent(gmailQuery)}`
      );
      setGmailMessages(data.messages || []);
      onNotify(`Loaded ${data.messages?.length || 0} ScheduleVet email(s) from Gmail.`, 'success');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to read Gmail.', 'error');
    } finally {
      setLoadingGmail(false);
    }
  };

  const handleImportGmailMessage = async (msg: GmailScheduleVetMessage) => {
    setImportingMsgId(msg.messageId);
    try {
      const res = await apiJson<{ entries: any[]; appointments: Appointment[] }>(
        '/api/gmail/import-message',
        {
          method: 'POST',
          body: JSON.stringify({
            messageId: msg.messageId,
            subject: msg.subject,
            sender: msg.sender,
            receivedAt: msg.receivedAt,
            bodyText: msg.bodyText,
            attachments: msg.attachments,
          }),
        }
      );
      onNotify(
        `Recorded ${res.appointments.length} appointment(s) from "${msg.subject}".`,
        'success'
      );
      setGmailMessages((prev) =>
        prev.map((m) => (m.messageId === msg.messageId ? { ...m, alreadyImported: true } : m))
      );
      await onRefreshAll();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to import message.', 'error');
    } finally {
      setImportingMsgId(null);
    }
  };

  const handleExtractGmailAttachment = async (
    messageId: string,
    attachmentId: string,
    filename: string
  ) => {
    setExtractingAttId(attachmentId);
    try {
      const res = await apiJson<{ patient: Patient; authorization: any }>(
        `/api/gmail/messages/${encodeURIComponent(messageId)}/attachments/${encodeURIComponent(attachmentId)}/extract`,
        {
          method: 'POST',
          body: JSON.stringify({ filename }),
        }
      );
      onNotify(
        `Gemini AI extracted TriWest Referral for ${res.patient.fullName} (Auth #${res.authorization.triwestRefNumber || 'Saved'}).`,
        'success'
      );
      await onRefreshAll();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Gemini referral extraction failed.', 'error');
    } finally {
      setExtractingAttId(null);
    }
  };

  const handleConnectOutlook = async () => {
    try {
      const { url } = await apiJson<{ url: string }>('/api/outlook/auth-url');
      const popup = window.open(url, 'skybill_outlook_oauth', 'width=600,height=720');
      if (!popup) {
        onNotify('Popup was blocked by the browser. Please allow popups for this site.', 'error');
      }
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Outlook OAuth is not configured.', 'error');
    }
  };

  const fetchOutlookEmails = async () => {
    setLoadingOutlook(true);
    try {
      const data = await apiJson<{ messages: GmailScheduleVetMessage[] }>('/api/outlook/schedulevet');
      setOutlookMessages(data.messages || []);
      onNotify(`Loaded ${data.messages?.length || 0} ScheduleVet email(s) from Outlook.`, 'success');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to read Outlook inbox.', 'error');
    } finally {
      setLoadingOutlook(false);
    }
  };

  const handleExtractOutlookAttachment = async (
    messageId: string,
    attachmentId: string,
    filename: string
  ) => {
    setExtractingAttId(attachmentId);
    try {
      const res = await apiJson<{ patient: Patient; authorization: any }>(
        `/api/outlook/messages/${encodeURIComponent(messageId)}/attachments/${encodeURIComponent(attachmentId)}/extract`,
        {
          method: 'POST',
          body: JSON.stringify({ filename }),
        }
      );
      onNotify(
        `Gemini AI extracted TriWest Referral for ${res.patient.fullName} (Auth #${res.authorization.triwestRefNumber || 'Saved'}).`,
        'success'
      );
      await onRefreshAll();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Gemini referral extraction failed.', 'error');
    } finally {
      setExtractingAttId(null);
    }
  };

  const handleParseScheduleVetUpload = async (file?: File, sampleFile?: string) => {
    setParsingEmail(true);
    try {
      let res: { entries: any[]; appointments: Appointment[] };
      if (file) {
        const form = new FormData();
        form.append('file', file);
        res = await apiJson('/api/emails/parse-schedulevet', { method: 'POST', body: form });
      } else {
        res = await apiJson('/api/emails/parse-schedulevet', {
          method: 'POST',
          body: JSON.stringify({ emailText, sampleFile }),
        });
      }
      onNotify(
        `Parsed ${res.entries.length} patient row(s) and saved ${res.appointments.length} appointment(s) to SQLite.`,
        'success'
      );
      setEmailText('');
      await onRefreshAll();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to parse ScheduleVet email.', 'error');
    } finally {
      setParsingEmail(false);
    }
  };

  const handleAddManualAppointment = async (e: React.FormEvent) => {
    e.preventDefault();
    const pid = Number(newAppt.patientId || patients[0]?.id);
    if (!pid) {
      onNotify('Create or select a patient first.', 'error');
      return;
    }
    try {
      await apiJson('/api/appointments', {
        method: 'POST',
        body: JSON.stringify({
          patientId: pid,
          appointmentDate: newAppt.appointmentDate,
          appointmentTime: newAppt.appointmentTime,
          cptCode: newAppt.cptCode,
          serviceType: newAppt.serviceType,
          telehealth: newAppt.telehealth,
          notes: newAppt.notes,
        }),
      });
      setShowAddAppt(false);
      onNotify('Appointment recorded in SQLite.', 'success');
      await onRefreshAll();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to add appointment.', 'error');
    }
  };

  const handleStatusChange = async (apptId: number, status: Appointment['status']) => {
    try {
      await apiJson(`/api/appointments/${apptId}`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      });
      await onRefreshAll();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to update status.', 'error');
    }
  };

  const patientMap = new Map(patients.map((p) => [p.id, p]));
  const filteredAppointments = appointments.filter((a) =>
    statusFilter === 'all' ? true : a.status === statusFilter
  );

  return (
    <div className="space-y-6">
      {/* Multi-Provider Email Sync Panel */}
      <section className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div>
            <h1 className="font-display text-lg font-bold text-slate-900">
              ScheduleVet Multi-Patient Appointment Inbox
            </h1>
            <p className="text-xs text-slate-500 mt-0.5">
              Reads multi-patient emails (<span className="font-mono">PATIENT NAME MM/DD Referral.pdf</span>), logs each visit date, and opens attached referral forms.
            </p>
          </div>

          <div className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-md self-start sm:self-auto">
            <button
              type="button"
              onClick={() => setSourceTab('gmail')}
              className={`px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap ${
                sourceTab === 'gmail'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Gmail Live Sync
            </button>
            <button
              type="button"
              onClick={() => setSourceTab('outlook')}
              className={`px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap ${
                sourceTab === 'outlook'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Outlook / Graph
            </button>
            <button
              type="button"
              onClick={() => setSourceTab('import')}
              className={`px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap ${
                sourceTab === 'import'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              PDF / Email Parser
            </button>
          </div>
        </div>

        <div className="p-6">
          {sourceTab === 'gmail' && (
            <div className="space-y-4">
              {!hasGmailToken ? (
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 p-4 border border-slate-200 rounded-md bg-slate-50">
                  <div>
                    <p className="text-sm font-medium text-slate-900">
                      Reconnect Gmail to read live ScheduleVet emails
                    </p>
                    <p className="text-xs text-slate-600 mt-0.5">
                      Gmail tokens are held strictly in memory and cleared on reload. Re-authorize read-only Gmail access to search your inbox.
                    </p>
                  </div>
                  <GoogleSignInButton
                    onClick={() => void onReconnectGmail()}
                    label="Connect Gmail Inbox"
                  />
                </div>
              ) : (
                <div className="flex flex-col sm:flex-row gap-3">
                  <input
                    type="text"
                    value={gmailQuery}
                    onChange={(e) => setGmailQuery(e.target.value)}
                    className="flex-1 px-3 py-2 text-xs font-mono border border-slate-300 rounded focus:outline-none focus:border-[#0369A1]"
                    placeholder="Gmail search query..."
                  />
                  <button
                    type="button"
                    onClick={() => void fetchGmailEmails()}
                    disabled={loadingGmail}
                    className="inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-[#0369A1] rounded hover:bg-[#075985] disabled:opacity-60 whitespace-nowrap"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${loadingGmail ? 'animate-spin' : ''}`} />
                    {loadingGmail ? 'Searching Gmail...' : 'Fetch ScheduleVet Emails'}
                  </button>
                </div>
              )}

              {gmailMessages.length > 0 && (
                <div className="divide-y divide-slate-200 border border-slate-200 rounded-md">
                  {gmailMessages.map((msg) => (
                    <div key={msg.messageId} className="p-4 space-y-3">
                      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                        <div>
                          <div className="text-sm font-semibold text-slate-900">{msg.subject}</div>
                          <div className="text-xs text-slate-500 mt-0.5">
                            {msg.sender} · {msg.receivedAt}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => void handleImportGmailMessage(msg)}
                          disabled={importingMsgId === msg.messageId}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-[#0369A1] rounded hover:bg-[#075985] disabled:opacity-60 whitespace-nowrap shrink-0"
                        >
                          {msg.alreadyImported ? (
                            <>
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              Re-Import Visits
                            </>
                          ) : (
                            <>
                              <CalendarPlus className="w-3.5 h-3.5" />
                              {importingMsgId === msg.messageId
                                ? 'Recording...'
                                : `Record ${msg.entries.length || 'Email'} Visit(s)`}
                            </>
                          )}
                        </button>
                      </div>

                      {msg.entries.length > 0 && (
                        <div className="text-xs bg-slate-50 border border-slate-200 rounded p-3 space-y-1.5">
                          <div className="font-medium text-slate-700">Detected ScheduleVet Entries</div>
                          {msg.entries.map((e, idx) => (
                            <div
                              key={idx}
                              className="flex flex-wrap items-center gap-x-3 font-mono text-slate-800 tabular-nums"
                            >
                              <span className="font-sans font-medium">{e.patientName}</span>
                              <span>·</span>
                              <span>{e.appointmentDate}</span>
                              {e.attachmentFilename && (
                                <>
                                  <span>·</span>
                                  <span className="text-[#0369A1]">{e.attachmentFilename}</span>
                                </>
                              )}
                            </div>
                          ))}
                        </div>
                      )}

                      {msg.attachments.length > 0 && (
                        <div className="space-y-1.5">
                          <div className="text-xs font-medium text-slate-600">
                            Attached Patient Referral PDFs ({msg.attachments.length})
                          </div>
                          <div className="flex flex-wrap gap-2">
                            {msg.attachments.map((att) => (
                              <div
                                key={att.attachmentId}
                                className="inline-flex items-center gap-2 px-2.5 py-1.5 border border-slate-200 rounded bg-white text-xs"
                              >
                                <FileText className="w-3.5 h-3.5 text-[#0369A1]" />
                                <span className="font-medium text-slate-800">{att.filename}</span>
                                <button
                                  type="button"
                                  onClick={() =>
                                    onPreviewPdf({
                                      title: att.filename,
                                      subtitle: `Gmail Attachment · ${msg.subject}`,
                                      url: `/api/gmail/messages/${encodeURIComponent(msg.messageId)}/attachments/${encodeURIComponent(att.attachmentId)}?filename=${encodeURIComponent(att.filename)}`,
                                      requiresAuth: true,
                                      filename: att.filename,
                                    })
                                  }
                                  className="text-[#0369A1] hover:underline font-medium"
                                >
                                  Open PDF
                                </button>
                                <span className="text-slate-300">|</span>
                                <button
                                  type="button"
                                  disabled={extractingAttId === att.attachmentId}
                                  onClick={() =>
                                    void handleExtractGmailAttachment(
                                      msg.messageId,
                                      att.attachmentId,
                                      att.filename
                                    )
                                  }
                                  className="inline-flex items-center gap-1 text-slate-700 hover:text-[#0369A1] font-medium disabled:opacity-50"
                                >
                                  <Sparkles className="w-3 h-3" />
                                  {extractingAttId === att.attachmentId
                                    ? 'Extracting...'
                                    : 'Gemini Extract'}
                                </button>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {sourceTab === 'outlook' && (
            <div className="space-y-4">
              <div className="p-4 border border-slate-200 rounded-md bg-slate-50 flex flex-col md:flex-row md:items-center justify-between gap-4">
                <div>
                  <p className="text-sm font-medium text-slate-900">
                    Microsoft Outlook / Graph Connection ({outlookStatus?.connected ? `Connected: ${outlookStatus.accountEmail || 'Active'}` : 'Ready for Azure App Credentials'})
                  </p>
                  <p className="text-xs text-slate-600 mt-1">
                    {outlookStatus?.configured
                      ? 'Outlook OAuth credentials are configured. Connect your psychologistdr.jasonsmith@outlook.com inbox to pull ScheduleVet emails.'
                      : 'Add MICROSOFT_CLIENT_ID and MICROSOFT_CLIENT_SECRET in Settings > Secrets with Mail.Read permission, or use the PDF / Email Parser tab to import saved Outlook emails immediately.'}
                  </p>
                  {outlookStatus?.callbackUrl && (
                    <p className="text-xs font-mono text-slate-500 mt-1.5">
                      Redirect URI: {outlookStatus.callbackUrl}
                    </p>
                  )}
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  {outlookStatus?.connected ? (
                    <button
                      type="button"
                      onClick={() => void fetchOutlookEmails()}
                      disabled={loadingOutlook}
                      className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-[#0369A1] rounded hover:bg-[#075985] whitespace-nowrap"
                    >
                      <RefreshCw className={`w-3.5 h-3.5 ${loadingOutlook ? 'animate-spin' : ''}`} />
                      Sync Outlook ScheduleVet
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => void handleConnectOutlook()}
                      className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-[#0369A1] rounded hover:bg-[#075985] whitespace-nowrap"
                    >
                      <Mail className="w-3.5 h-3.5" />
                      Connect Outlook
                    </button>
                  )}
                </div>
              </div>

              {outlookMessages.length > 0 && (
                <div className="divide-y divide-slate-200 border border-slate-200 rounded-md">
                  {outlookMessages.map((msg) => (
                    <div key={msg.messageId} className="p-4 space-y-3">
                      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                        <div>
                          <div className="text-sm font-semibold text-slate-900">{msg.subject}</div>
                          <div className="text-xs text-slate-500 mt-0.5">
                            {msg.sender} · {msg.receivedAt}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => void handleImportGmailMessage(msg)}
                          disabled={importingMsgId === msg.messageId}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-[#0369A1] rounded hover:bg-[#075985] disabled:opacity-60 whitespace-nowrap shrink-0"
                        >
                          {msg.alreadyImported ? (
                            <>
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              Re-Import Visits
                            </>
                          ) : (
                            <>
                              <CalendarPlus className="w-3.5 h-3.5" />
                              Record {msg.entries.length || 'Email'} Visit(s)
                            </>
                          )}
                        </button>
                      </div>

                      {msg.entries.length > 0 && (
                        <div className="text-xs bg-slate-50 border border-slate-200 rounded p-3 space-y-1.5">
                          <div className="font-medium text-slate-700">Detected ScheduleVet Entries</div>
                          {msg.entries.map((e, idx) => (
                            <div
                              key={idx}
                              className="flex flex-wrap items-center gap-x-3 font-mono text-slate-800 tabular-nums"
                            >
                              <span className="font-sans font-medium">{e.patientName}</span>
                              <span>·</span>
                              <span>{e.appointmentDate}</span>
                              {e.attachmentFilename && (
                                <>
                                  <span>·</span>
                                  <span className="text-[#0369A1]">{e.attachmentFilename}</span>
                                </>
                              )}
                            </div>
                          ))}
                        </div>
                      )}

                      {msg.attachments.length > 0 && (
                        <div className="space-y-1.5">
                          <div className="text-xs font-medium text-slate-600">
                            Attached Patient Referral PDFs ({msg.attachments.length})
                          </div>
                          <div className="flex flex-wrap gap-2">
                            {msg.attachments.map((att) => (
                              <div
                                key={att.attachmentId}
                                className="inline-flex items-center gap-2 px-2.5 py-1.5 border border-slate-200 rounded bg-white text-xs"
                              >
                                <FileText className="w-3.5 h-3.5 text-[#0369A1]" />
                                <span className="font-medium text-slate-800">{att.filename}</span>
                                <button
                                  type="button"
                                  onClick={() =>
                                    onPreviewPdf({
                                      title: att.filename,
                                      subtitle: `Outlook Attachment · ${msg.subject}`,
                                      url: `/api/outlook/messages/${encodeURIComponent(msg.messageId)}/attachments/${encodeURIComponent(att.attachmentId)}?filename=${encodeURIComponent(att.filename)}`,
                                      requiresAuth: true,
                                      filename: att.filename,
                                    })
                                  }
                                  className="text-[#0369A1] hover:underline font-medium"
                                >
                                  Open PDF
                                </button>
                                <span className="text-slate-300">|</span>
                                <button
                                  type="button"
                                  disabled={extractingAttId === att.attachmentId}
                                  onClick={() =>
                                    void handleExtractOutlookAttachment(
                                      msg.messageId,
                                      att.attachmentId,
                                      att.filename
                                    )
                                  }
                                  className="inline-flex items-center gap-1 text-slate-700 hover:text-[#0369A1] font-medium disabled:opacity-50"
                                >
                                  <Sparkles className="w-3 h-3" />
                                  {extractingAttId === att.attachmentId
                                    ? 'Extracting...'
                                    : 'Gemini Extract'}
                                </button>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {sourceTab === 'import' && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <div className="space-y-3">
                <label className="block text-xs font-medium text-slate-700">
                  Paste Multi-Patient ScheduleVet Email Body
                </label>
                <textarea
                  rows={5}
                  value={emailText}
                  onChange={(e) => setEmailText(e.target.value)}
                  placeholder={`ERNESTO ACEBO 10/21 R. ACEBO.pdf\nCLINTON JELKS 10/21 UPDATED C JELKS.pdf\nADAM PORRAS 10/21 UPDATED A PORRAS.pdf\nYASMIM QUEIROZ 10/21 UPDATED Y QUEIROZ.pdf`}
                  className="w-full px-3 py-2 text-xs font-mono border border-slate-300 rounded focus:outline-none focus:border-[#0369A1]"
                />
                <div className="flex flex-wrap items-center gap-2.5">
                  <button
                    type="button"
                    disabled={parsingEmail || !emailText.trim()}
                    onClick={() => void handleParseScheduleVetUpload()}
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-[#0369A1] rounded hover:bg-[#075985] disabled:opacity-50"
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    {parsingEmail ? 'Parsing...' : 'Parse & Record Appointments'}
                  </button>
                  <button
                    type="button"
                    disabled={parsingEmail}
                    onClick={() => void handleParseScheduleVetUpload(undefined, 'Appt_Email_e9f233b7.pdf')}
                    className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded hover:bg-slate-50"
                  >
                    Re-parse Sample Outlook PDF (Gemini AI)
                  </button>
                </div>
              </div>

              <div className="border border-dashed border-slate-300 rounded-md p-6 flex flex-col items-center justify-center text-center bg-slate-50/70">
                <Upload className="w-6 h-6 text-[#0369A1] mb-2" />
                <p className="text-sm font-medium text-slate-900">
                  Upload Saved ScheduleVet Email PDF
                </p>
                <p className="text-xs text-slate-500 mt-1 mb-4 max-w-xs">
                  Print any Outlook or Gmail ScheduleVet appointment email to PDF and drop it here for automatic Gemini AI parsing.
                </p>
                <div className="flex flex-wrap items-center justify-center gap-2.5">
                  <label className="cursor-pointer inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-[#0369A1] rounded hover:bg-[#075985]">
                    <Upload className="w-3.5 h-3.5" />
                    Choose Email PDF
                    <input
                      type="file"
                      accept="application/pdf,.pdf"
                      className="hidden"
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        if (f) void handleParseScheduleVetUpload(f);
                        e.target.value = '';
                      }}
                    />
                  </label>
                  <button
                    type="button"
                    onClick={() =>
                      onPreviewPdf({
                        title: 'ScheduleVet Outlook Email — 10/16/2026',
                        subtitle: 'From: schedulevet@skytherapist.com (Jessica Bowden)',
                        url: '/assets/aistudio/Appt_Email_e9f233b7.pdf',
                        filename: 'Appt_Email_e9f233b7.pdf',
                      })
                    }
                    className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded hover:bg-slate-50"
                  >
                    <FileText className="w-3.5 h-3.5" />
                    View Attached Email PDF
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      </section>

      {/* Recorded Appointments Table */}
      <section className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-base font-semibold text-slate-900">
              Recorded Appointments ({filteredAppointments.length})
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Synced from ScheduleVet emails or added manually. Click any referral filename to inspect or bill.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-md">
              {(['all', 'scheduled', 'completed', 'billed'] as const).map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => setStatusFilter(st)}
                  className={`px-2.5 py-1 text-xs font-medium rounded transition-colors capitalize ${
                    statusFilter === st
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {st}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={() => setShowAddAppt((v) => !v)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-[#0369A1] rounded hover:bg-[#075985] whitespace-nowrap"
            >
              <CalendarPlus className="w-3.5 h-3.5" />
              Add Appointment
            </button>
          </div>
        </div>

        {showAddAppt && (
          <form
            onSubmit={handleAddManualAppointment}
            className="p-5 bg-slate-50 border-b border-slate-200 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3 items-end"
          >
            <div className="lg:col-span-2">
              <label className="block text-xs font-medium text-slate-700 mb-1">Patient</label>
              <select
                value={newAppt.patientId || patients[0]?.id || ''}
                onChange={(e) => setNewAppt({ ...newAppt, patientId: e.target.value })}
                className="w-full px-2.5 py-2 text-xs bg-white border border-slate-300 rounded"
              >
                {patients.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.fullName}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Date</label>
              <input
                type="date"
                required
                value={newAppt.appointmentDate}
                onChange={(e) => setNewAppt({ ...newAppt, appointmentDate: e.target.value })}
                className="w-full px-2.5 py-2 text-xs font-mono bg-white border border-slate-300 rounded"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Time</label>
              <input
                type="time"
                value={newAppt.appointmentTime}
                onChange={(e) => setNewAppt({ ...newAppt, appointmentTime: e.target.value })}
                className="w-full px-2.5 py-2 text-xs font-mono bg-white border border-slate-300 rounded"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">CPT Code</label>
              <select
                value={newAppt.cptCode}
                onChange={(e) => setNewAppt({ ...newAppt, cptCode: e.target.value })}
                className="w-full px-2.5 py-2 text-xs font-mono bg-white border border-slate-300 rounded"
              >
                <option value="90791">90791 (Diag Eval)</option>
                <option value="90792">90792 (Diag Eval w/Med)</option>
                <option value="90834">90834 (Therapy 45m)</option>
                <option value="90837">90837 (Therapy 60m)</option>
                <option value="90832">90832 (Therapy 30m)</option>
                <option value="99214">99214 (Est Visit 30-39m)</option>
              </select>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="submit"
                className="flex-1 px-3 py-2 text-xs font-medium text-white bg-[#0369A1] rounded hover:bg-[#075985]"
              >
                Save Visit
              </button>
              <button
                type="button"
                onClick={() => setShowAddAppt(false)}
                className="px-2.5 py-2 text-xs text-slate-600 bg-white border border-slate-300 rounded"
              >
                Cancel
              </button>
            </div>
          </form>
        )}

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-medium text-slate-500">
                <th className="py-2.5 px-6">Date & Time</th>
                <th className="py-2.5 px-4">Patient</th>
                <th className="py-2.5 px-4">Referral PDF</th>
                <th className="py-2.5 px-4">CPT / Mode</th>
                <th className="py-2.5 px-4">Visit Status</th>
                <th className="py-2.5 px-6 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 text-sm">
              {filteredAppointments.map((appt) => {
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
                        {appt.authNumber ? `Auth ${appt.authNumber}` : 'No Auth Linked'} · {appt.source.replace('_', ' ')}
                      </div>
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
                        <span className="text-slate-500 font-mono">
                          {appt.attachmentFilename || '—'}
                        </span>
                      )}
                    </td>
                    <td className="py-3 px-4 font-mono text-xs text-slate-700 whitespace-nowrap">
                      {appt.cptCode} · {appt.telehealth ? 'Telehealth' : 'Office'}
                    </td>
                    <td className="py-3 px-4">
                      <select
                        value={appt.status}
                        onChange={(e) =>
                          void handleStatusChange(appt.id, e.target.value as Appointment['status'])
                        }
                        className="text-xs border border-slate-300 rounded px-2 py-1 bg-white text-slate-800"
                      >
                        <option value="scheduled">Scheduled</option>
                        <option value="completed">Completed</option>
                        <option value="billed">Billed</option>
                        <option value="cancelled">Cancelled</option>
                      </select>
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
                          Remind
                        </button>
                        <button
                          type="button"
                          onClick={() => onStartSuperbillFromAppointment(appt)}
                          className="px-2.5 py-1.5 text-xs font-medium text-white bg-[#0369A1] rounded hover:bg-[#075985]"
                        >
                          Create Superbill
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      {/* Sync History Audit Table */}
      <section className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="px-6 py-3.5 border-b border-slate-200">
          <h3 className="font-display text-sm font-semibold text-slate-900">
            Email Sync History ({emailLogs.length})
          </h3>
        </div>
        <div className="divide-y divide-slate-200 text-xs">
          {emailLogs.map((log) => (
            <div key={log.id} className="px-6 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <span className="font-medium text-slate-900">{log.subject}</span>
                <span className="text-slate-400 mx-1.5">·</span>
                <span className="text-slate-600">{log.sender}</span>
                <div className="text-slate-500 mt-0.5">{log.rawSummary}</div>
              </div>
              <div className="font-mono text-slate-500 tabular-nums shrink-0">
                {log.patientsParsed} patients · {log.provider}
              </div>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
