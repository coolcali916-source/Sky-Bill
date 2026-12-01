import React from 'react';
import { ShieldCheck, FileText, Mail, PhoneCall } from 'lucide-react';

interface GoogleSignInButtonProps {
  onClick: () => void;
  disabled?: boolean;
  label?: string;
}

export function GoogleSignInButton({
  onClick,
  disabled = false,
  label = 'Sign in with Google',
}: GoogleSignInButtonProps) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className="gsi-material-button w-full"
    >
      <div className="gsi-material-button-content-wrapper">
        <div className="gsi-material-button-icon">
          <svg
            version="1.1"
            xmlns="http://www.w3.org/2000/svg"
            viewBox="0 0 48 48"
            style={{ display: 'block', width: '100%', height: '100%' }}
          >
            <path
              fill="#EA4335"
              d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
            />
            <path
              fill="#4285F4"
              d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
            />
            <path
              fill="#FBBC05"
              d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
            />
            <path
              fill="#34A853"
              d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
            />
            <path fill="none" d="M0 0h48v48H0z" />
          </svg>
        </div>
        <span>{label}</span>
      </div>
    </button>
  );
}

interface MicrosoftSignInButtonProps {
  onClick: () => void;
  disabled?: boolean;
  label?: string;
}

export function MicrosoftSignInButton({
  onClick,
  disabled = false,
  label = 'Sign in with Microsoft',
}: MicrosoftSignInButtonProps) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className="gsi-material-button w-full"
    >
      <div className="gsi-material-button-content-wrapper">
        <div className="gsi-material-button-icon">
          <svg
            xmlns="http://www.w3.org/2000/svg"
            viewBox="0 0 21 21"
            style={{ display: 'block', width: '100%', height: '100%' }}
          >
            <rect x="1" y="1" width="9" height="9" fill="#F25022" />
            <rect x="11" y="1" width="9" height="9" fill="#7FBA00" />
            <rect x="1" y="11" width="9" height="9" fill="#00A4EF" />
            <rect x="11" y="11" width="9" height="9" fill="#FFB900" />
          </svg>
        </div>
        <span>{label}</span>
      </div>
    </button>
  );
}

export interface MicrosoftDeviceCodeState {
  pollId: string;
  userCode: string;
  verificationUri: string;
}

interface SignInScreenProps {
  onSignInGoogle: () => void;
  onSignInMicrosoft: (usePersonalOutlook: boolean) => void;
  onStartMicrosoftDeviceCode: (usePersonalOutlook: boolean) => void;
  onCancelMicrosoftDeviceCode: () => void;
  deviceCodeInfo: MicrosoftDeviceCodeState | null;
  isSigningIn: boolean;
  signingInProvider: 'google' | 'microsoft' | 'microsoft_code' | null;
  microsoftConfigured: boolean;
  microsoftCallbackUrl?: string;
  error: string | null;
}

export function ClinicianSignInScreen({
  onSignInGoogle,
  onSignInMicrosoft,
  onStartMicrosoftDeviceCode,
  onCancelMicrosoftDeviceCode,
  deviceCodeInfo,
  isSigningIn,
  signingInProvider,
  microsoftConfigured,
  microsoftCallbackUrl,
  error,
}: SignInScreenProps) {
  const [copiedCode, setCopiedCode] = React.useState(false);
  const [usePersonalOutlook, setUsePersonalOutlook] = React.useState(true);

  const handleCopyAndOpenDeviceLogin = () => {
    if (!deviceCodeInfo) return;
    if (navigator.clipboard?.writeText) {
      void navigator.clipboard.writeText(deviceCodeInfo.userCode).catch(() => {});
      setCopiedCode(true);
      window.setTimeout(() => setCopiedCode(false), 3000);
    }
    window.open(deviceCodeInfo.verificationUri, '_blank', 'noopener,noreferrer');
  };

  return (
    <div className="min-h-screen bg-[#F8FAFC] flex flex-col justify-between">
      <header className="h-16 px-8 border-b border-slate-200 bg-white flex items-center justify-between gap-8">
        <span className="font-display text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0">
          SkyBill
        </span>
        <span className="text-xs text-slate-500 whitespace-nowrap shrink-0">
          Sky Therapist MSO LLC · TRICARE West Billing Workstation
        </span>
      </header>

      <main className="flex-1 flex items-center justify-center px-6 py-12">
        <div className="w-full max-w-4xl grid grid-cols-1 lg:grid-cols-12 bg-white border border-slate-200 rounded-lg overflow-hidden">
          <div className="lg:col-span-7 p-8 lg:p-10 border-b lg:border-b-0 lg:border-r border-slate-200 flex flex-col justify-between">
            <div>
              <p className="text-xs font-medium text-[#0369A1] mb-3">
                Clinical Revenue & Referral Operations
              </p>
              <h1 className="font-display text-2xl sm:text-3xl font-bold text-slate-900 tracking-tight leading-snug mb-4 [text-wrap:balance]">
                TRICARE West Superbills, TriWest Referrals & ScheduleVet Sync
              </h1>
              <p className="text-sm text-slate-600 leading-relaxed mb-8">
                Purpose-built billing workspace for Dr. Jason Smith, PsyD (Sky Therapist MSO LLC).
                Extract TriWest authorization PDFs with Gemini AI, sync multi-patient ScheduleVet emails,
                and export print-ready Tricare West Claim Superbills priced to the September 2026 Rate Sheet.
              </p>

              <div className="space-y-4 border-t border-slate-200 pt-6">
                <div className="flex items-start gap-3">
                  <FileText className="w-4 h-4 text-[#0369A1] mt-0.5 shrink-0" />
                  <div className="text-sm">
                    <span className="font-medium text-slate-900">Official Superbill PDF & ShareFile FTPS</span>
                    <p className="text-slate-600 text-xs mt-0.5">
                      Auto-populates all AcroForm fields, generates DSM-5 treatment plans, and uploads completed claims via ShareFile Implicit FTPS (Port 990).
                    </p>
                  </div>
                </div>
                <div className="flex items-start gap-3">
                  <Mail className="w-4 h-4 text-[#0369A1] mt-0.5 shrink-0" />
                  <div className="text-sm">
                    <span className="font-medium text-slate-900">Gmail & Outlook ScheduleVet Ingestion</span>
                    <p className="text-slate-600 text-xs mt-0.5">
                      Parses multi-patient referral emails, logs visit dates, and opens attached referral forms.
                    </p>
                  </div>
                </div>
                <div className="flex items-start gap-3">
                  <PhoneCall className="w-4 h-4 text-[#0369A1] mt-0.5 shrink-0" />
                  <div className="text-sm">
                    <span className="font-medium text-slate-900">Connected Google Voice Accounts & Portal Sync</span>
                    <p className="text-slate-600 text-xs mt-0.5">
                      Link one or more Google Voice accounts once signed in to place calls/SMS reminders and prepare claim packets for portal.skytherapist.io.
                    </p>
                  </div>
                </div>
              </div>
            </div>

            <div className="mt-8 pt-4 border-t border-slate-100 text-xs text-slate-500 font-mono tabular-nums flex flex-wrap gap-x-4 gap-y-1">
              <span>NPI 1689363368</span>
              <span>·</span>
              <span>TIN 923614318</span>
              <span>·</span>
              <span>Sacramento, CA 95822</span>
            </div>
          </div>

          <div className="lg:col-span-5 p-8 lg:p-10 bg-slate-50/70 flex flex-col justify-center">
            <div className="flex items-center gap-2 text-slate-800 mb-3">
              <ShieldCheck className="w-5 h-5 text-[#0369A1]" />
              <h2 className="font-display text-lg font-semibold">Clinician Sign-In</h2>
            </div>
            <p className="text-sm text-slate-600 leading-relaxed mb-6">
              Sign in with your Google or Microsoft (Outlook) account to access SkyBill&apos;s clinical billing dashboard, superbill builder, and AI billing assistant.
            </p>

            {error && (
              <div className="mb-4 p-3 rounded border border-red-200 bg-red-50 text-xs text-red-700 leading-relaxed">
                {error}
              </div>
            )}

            {deviceCodeInfo ? (
              <div className="p-4 rounded-md border border-slate-300 bg-white space-y-3">
                <div className="text-xs font-semibold text-slate-900">
                  Microsoft Sign-In Code ({usePersonalOutlook ? 'Personal Outlook.com' : 'Entra Tenant'})
                </div>
                <p className="text-xs text-slate-600 leading-relaxed">
                  Enter this code at{' '}
                  <span className="font-mono text-slate-800">{deviceCodeInfo.verificationUri}</span>{' '}
                  to sign in without hitting the preview redirect proxy:
                </p>
                <div className="py-2.5 px-3 bg-slate-50 border border-slate-200 rounded text-center font-mono text-lg font-bold tracking-widest text-slate-900 select-all">
                  {deviceCodeInfo.userCode}
                </div>
                <button
                  type="button"
                  onClick={handleCopyAndOpenDeviceLogin}
                  className="w-full py-2 px-3 text-xs font-medium text-white bg-[#0369A1] rounded hover:bg-[#075985] transition-colors"
                >
                  {copiedCode
                    ? 'Code Copied — Complete Sign-In in Microsoft Tab'
                    : 'Copy Code & Open Microsoft Sign-In'}
                </button>
                <div className="flex items-center justify-between pt-1 text-[11px] text-slate-500">
                  <span>Waiting for Microsoft approval...</span>
                  <button
                    type="button"
                    onClick={onCancelMicrosoftDeviceCode}
                    className="text-slate-700 font-medium hover:underline"
                  >
                    Cancel
                  </button>
                </div>
                <p className="text-[11px] text-slate-500 border-t border-slate-100 pt-2 leading-relaxed">
                  Seeing Microsoft Error <span className="font-mono text-slate-700">530035</span>? Ensure <strong>Personal @outlook.com</strong> is selected below (or open{' '}
                  <a
                    href="https://ais-pre-euoxu6iqat7tkym2i2h6hz-514946430641.us-east1.run.app"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-[#0369A1] font-medium hover:underline"
                  >
                    the Shared App URL
                  </a>
                  ), and if your Entra tenant blocks unregistered devices, disable Security Defaults or switch the app&apos;s Azure Manifest <span className="font-mono">signInAudience</span> to <span className="font-mono">AzureADandPersonalMicrosoftAccount</span>.
                </p>
              </div>
            ) : (
              <div className="space-y-3">
                <GoogleSignInButton
                  onClick={onSignInGoogle}
                  disabled={isSigningIn}
                  label={
                    isSigningIn && signingInProvider === 'google'
                      ? 'Signing in with Google...'
                      : 'Sign in with Google'
                  }
                />
                <MicrosoftSignInButton
                  onClick={() => onSignInMicrosoft(usePersonalOutlook)}
                  disabled={isSigningIn}
                  label={
                    isSigningIn && signingInProvider === 'microsoft'
                      ? 'Signing in with Microsoft...'
                      : 'Sign in with Microsoft'
                  }
                />
                {microsoftConfigured && (
                  <>
                    <button
                      type="button"
                      disabled={isSigningIn}
                      onClick={() => onStartMicrosoftDeviceCode(usePersonalOutlook)}
                      className="w-full py-2 px-3 text-xs font-medium text-[#0369A1] bg-white border border-slate-300 rounded hover:bg-slate-50 transition-colors disabled:opacity-50"
                    >
                      {isSigningIn && signingInProvider === 'microsoft_code'
                        ? 'Generating Microsoft sign-in code...'
                        : 'Sign in with Microsoft Code (Preview / No 403 Redirect)'}
                    </button>
                    <label className="flex items-start gap-2 pt-1 text-[11px] text-slate-600 cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={usePersonalOutlook}
                        onChange={(e) => setUsePersonalOutlook(e.target.checked)}
                        className="mt-0.5 rounded border-slate-300 text-[#0369A1]"
                      />
                      <span>
                        Use Personal <span className="font-mono">@outlook.com</span> consumer endpoint (bypasses Entra tenant Error 530035 on unregistered devices)
                      </span>
                    </label>
                  </>
                )}
              </div>
            )}

            {!microsoftConfigured && (
              <div className="mt-4 p-3 rounded border border-slate-200 bg-white text-xs text-slate-600 space-y-1">
                <p className="font-medium text-slate-800">Microsoft Sign-In Setup</p>
                <p>
                  Add <span className="font-mono text-[11px]">MICROSOFT_CLIENT_ID</span> and{' '}
                  <span className="font-mono text-[11px]">MICROSOFT_CLIENT_SECRET</span> in Settings &gt; Secrets to activate Microsoft account login.
                </p>
                {microsoftCallbackUrl && (
                  <p className="font-mono text-[11px] text-slate-500 break-all pt-0.5">
                    Redirect URI: {microsoftCallbackUrl}
                  </p>
                )}
              </div>
            )}

            <p className="mt-5 text-xs text-slate-500 leading-relaxed">
              Session and mailbox access tokens stay strictly in memory for your active session and are never stored in browser storage.
            </p>
          </div>
        </div>
      </main>

      <footer className="px-8 py-4 border-t border-slate-200 bg-white text-xs text-slate-500 flex items-center justify-between">
        <span>SkyBill · Sky Therapist MSO LLC</span>
        <span>5960 South Land Park Drive, Sacramento, CA 95822 · 463-666-0887</span>
      </footer>
    </div>
  );
}
