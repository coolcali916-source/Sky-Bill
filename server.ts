import 'dotenv/config';
import crypto from 'crypto';
import express from 'express';
import fs from 'fs';
import multer from 'multer';
import path from 'path';
import { createServer as createViteServer } from 'vite';
import {
  consumeMicrosoftExchangeCode,
  createMicrosoftExchangeCode,
  createMicrosoftSession,
  requireAuth,
  revokeMicrosoftSession,
  type AuthRequest,
} from './src/server/auth.ts';
import {
  createAppointment,
  deleteAppointment,
  deleteClaim,
  deleteGoogleVoiceAccount,
  deletePatient,
  exportFullDatabaseSnapshot,
  getClaimById,
  getDashboardSummary,
  getPatientById,
  getProviderSettings,
  getRateSheet,
  hasEmailBeenSynced,
  listAppointments,
  listAuthorizations,
  listClaims,
  listCommunications,
  listDsm5Codes,
  listEmailSyncLogs,
  listGoogleVoiceAccounts,
  listPatients,
  recordCommunication,
  recordEmailSyncLog,
  saveClaim,
  setDefaultGoogleVoiceAccount,
  updateAppointment,
  updateClaimPortalSync,
  updateClaimShareFileUpload,
  updateProviderSettings,
  upsertAuthorization,
  upsertDsm5Code,
  upsertGoogleVoiceAccount,
  upsertPatient,
} from './src/server/db.ts';
import { generateBasicTreatmentPlan } from './src/shared/dsm5Catalog.ts';
import {
  parseScheduleVetEmailWithGemini,
  parseScheduleVetTextDeterministic,
  parseTriWestReferralPdf,
  sendBillingChatMessage,
  verifyGeminiApiKey,
} from './src/server/gemini.ts';
import {
  getShareFileConfigStatus,
  sanitizeRemoteFolder,
  testShareFileConnection,
  uploadPdfToShareFile,
} from './src/server/sharefileFtp.ts';
import { generateFilledSuperbillPdf } from './src/server/superbillPdf.ts';
import type { GmailAttachmentMeta, GmailScheduleVetMessage } from './src/types/skybill.ts';

const PORT = Number(process.env.PORT || 3000);
const UPLOADS_DIR = path.resolve(process.cwd(), 'uploads');
if (!fs.existsSync(UPLOADS_DIR)) {
  fs.mkdirSync(UPLOADS_DIR, { recursive: true });
}

const SAMPLE_FILES: Record<string, string> = {
  'R._ACEBO_Patient_Referral_39e7c284.pdf': path.resolve(
    process.cwd(),
    'public/assets/aistudio/R._ACEBO_Patient_Referral_39e7c284.pdf'
  ),
  'Appt_Email_e9f233b7.pdf': path.resolve(
    process.cwd(),
    'public/assets/aistudio/Appt_Email_e9f233b7.pdf'
  ),
};

// In-memory Microsoft/Outlook OAuth state & access token store
const outlookStates = new Map<
  string,
  {
    mode: 'signin' | 'connect';
    uid?: string;
    redirectUri: string;
    scope: string;
    tenant: string;
    expiresAt: number;
  }
>();
const outlookTokens = new Map<
  string,
  { accessToken: string; expiresAt: number; accountEmail?: string; displayName?: string }
>();
const microsoftDeviceFlows = new Map<
  string,
  { deviceCode: string; tenant: string; clientId: string; expiresAt: number }
>();

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 15 * 1024 * 1024 }, // 15MB
  fileFilter: (_req, file, cb) => {
    const isPdf =
      file.mimetype === 'application/pdf' ||
      file.originalname.toLowerCase().endsWith('.pdf');
    if (!isPdf) {
      cb(new Error('Only PDF files are accepted.'));
      return;
    }
    cb(null, true);
  },
});

function savePdfToUploads(buffer: Buffer): { filename: string; url: string } {
  const filename = `referral-${crypto.randomUUID()}.pdf`;
  const target = path.resolve(UPLOADS_DIR, filename);
  if (!target.startsWith(UPLOADS_DIR + path.sep)) {
    throw new Error('Invalid upload path.');
  }
  fs.writeFileSync(target, buffer);
  return { filename, url: `/api/uploads/${filename}` };
}

function decodeBase64Url(input: string): Buffer {
  const normalized = input.replace(/-/g, '+').replace(/_/g, '/');
  return Buffer.from(normalized, 'base64');
}

function extractGmailBodyAndAttachments(payload: any): {
  bodyText: string;
  attachments: GmailAttachmentMeta[];
} {
  let bodyText = '';
  const attachments: GmailAttachmentMeta[] = [];

  const walk = (part: any) => {
    if (!part) return;
    const filename = part.filename || '';
    const mimeType = part.mimeType || '';
    if (filename && part.body?.attachmentId) {
      if (mimeType === 'application/pdf' || filename.toLowerCase().endsWith('.pdf')) {
        attachments.push({
          filename,
          attachmentId: part.body.attachmentId,
          mimeType: mimeType || 'application/pdf',
          size: Number(part.body.size || 0),
        });
      }
    } else if (mimeType === 'text/plain' && part.body?.data) {
      bodyText += '\n' + decodeBase64Url(part.body.data).toString('utf8');
    } else if (mimeType === 'text/html' && part.body?.data && !bodyText) {
      const html = decodeBase64Url(part.body.data).toString('utf8');
      const stripped = html
        .replace(/<br\s*\/?>/gi, '\n')
        .replace(/<\/p>/gi, '\n')
        .replace(/<\/div>/gi, '\n')
        .replace(/<[^>]+>/g, ' ')
        .replace(/&nbsp;/g, ' ')
        .replace(/&amp;/g, '&');
      bodyText += '\n' + stripped;
    }

    if (Array.isArray(part.parts)) {
      for (const child of part.parts) {
        walk(child);
      }
    }
  };

  walk(payload);
  return { bodyText: bodyText.trim(), attachments };
}

function getHeaderValue(headers: Array<{ name: string; value: string }> | undefined, name: string): string {
  if (!Array.isArray(headers)) return '';
  const found = headers.find((h) => h.name.toLowerCase() === name.toLowerCase());
  return found?.value || '';
}

function getAppBaseUrl(): string {
  return (process.env.APP_URL || `http://localhost:${PORT}`).replace(/\/+$/, '');
}

function resolveCallbackBaseUrl(req: express.Request): string {
  const rawOrigin = typeof req.query.origin === 'string' ? req.query.origin.trim() : '';
  if (rawOrigin) {
    try {
      const parsed = new URL(rawOrigin);
      const isAllowed =
        (parsed.protocol === 'https:' && parsed.hostname.endsWith('.run.app')) ||
        (parsed.protocol === 'http:' &&
          (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1'));
      if (isAllowed) {
        return parsed.origin.replace(/\/+$/, '');
      }
    } catch {
      // fall back to APP_URL
    }
  }
  return getAppBaseUrl();
}

const UUID_RE = /[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}/;

function getMicrosoftOAuthConfig() {
  const rawClientId = (process.env.MICROSOFT_CLIENT_ID || '').trim();
  const clientIdMatch = rawClientId.match(UUID_RE);
  const clientId = clientIdMatch ? clientIdMatch[0] : rawClientId;
  const clientSecret = (process.env.MICROSOFT_CLIENT_SECRET || '').trim();

  const rawTenant = (process.env.MICROSOFT_TENANT_ID || 'common').trim();
  const tenantMatch = rawTenant.match(UUID_RE);
  const tenant = ['common', 'consumers', 'organizations'].includes(rawTenant.toLowerCase())
    ? rawTenant.toLowerCase()
    : tenantMatch
      ? tenantMatch[0]
      : rawTenant || 'common';

  return {
    clientId,
    clientSecret,
    tenant,
    configured: Boolean(clientId && clientSecret),
  };
}

async function createApp() {
  const app = express();
  app.use(express.json({ limit: '5mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, service: 'SkyBill' });
  });

  // Protected uploaded PDF viewer
  app.get('/api/uploads/:filename', requireAuth, (req: AuthRequest, res) => {
    const filename = String(req.params.filename || '');
    if (!/^[a-zA-Z0-9._-]+$/.test(filename)) {
      res.status(400).json({ error: 'Invalid filename.' });
      return;
    }
    const resolved = path.resolve(UPLOADS_DIR, filename);
    if (!resolved.startsWith(UPLOADS_DIR + path.sep) || !fs.existsSync(resolved)) {
      res.status(404).json({ error: 'File not found.' });
      return;
    }
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `inline; filename="${filename}"`);
    res.sendFile(resolved);
  });

  // Dashboard & Settings
  app.get('/api/dashboard', requireAuth, (_req, res) => {
    res.json({
      summary: getDashboardSummary(),
      settings: getProviderSettings(),
      portalSecretsConfigured: Boolean(
        process.env.SKYTHERAPIST_PORTAL_USERNAME && process.env.SKYTHERAPIST_PORTAL_PASSWORD
      ),
    });
  });

  app.get('/api/settings', requireAuth, (_req, res) => {
    const msConfig = getMicrosoftOAuthConfig();
    res.json({
      settings: getProviderSettings(),
      portalSecretsConfigured: Boolean(
        process.env.SKYTHERAPIST_PORTAL_USERNAME && process.env.SKYTHERAPIST_PORTAL_PASSWORD
      ),
      outlookConfigured: msConfig.configured,
      outlookCallbackUrl: `${getAppBaseUrl()}/auth/outlook/callback`,
    });
  });

  // Live verification of configured server secrets (authenticated; never exposes secret values)
  app.post('/api/diagnostics/verify-secrets', requireAuth, async (_req: AuthRequest, res) => {
    const settings = getProviderSettings();
    const checkedAt = new Date().toISOString();

    const checkGemini = async () => {
      const result = await verifyGeminiApiKey();
      return {
        id: 'gemini',
        name: 'Gemini AI Extraction & Assistant',
        envVars: ['GEMINI_API_KEY'],
        configured: result.configured,
        status: result.ok ? ('pass' as const) : result.configured ? ('fail' as const) : ('missing' as const),
        detail: result.detail,
      };
    };

    const checkMicrosoft = async () => {
      const ms = getMicrosoftOAuthConfig();
      const hasClientId = Boolean(ms.clientId);
      const hasSecret = Boolean(ms.clientSecret);
      const hasTenantEnv = Boolean((process.env.MICROSOFT_TENANT_ID || '').trim());

      if (!hasClientId || !hasSecret) {
        return {
          id: 'microsoft',
          name: 'Microsoft / Outlook OAuth',
          envVars: ['MICROSOFT_CLIENT_ID', 'MICROSOFT_CLIENT_SECRET', 'MICROSOFT_TENANT_ID'],
          configured: false,
          status: 'missing' as const,
          detail: !hasClientId && !hasSecret
            ? 'MICROSOFT_CLIENT_ID and MICROSOFT_CLIENT_SECRET are not set in Settings > Secrets.'
            : !hasClientId
              ? 'MICROSOFT_CLIENT_ID is missing in Settings > Secrets.'
              : 'MICROSOFT_CLIENT_SECRET is missing in Settings > Secrets.',
        };
      }

      const tenantLabel = hasTenantEnv ? ms.tenant : 'common (default)';
      let secretStatus: 'valid' | 'invalid' | 'unknown' = 'unknown';
      let secretNote = '';
      let personalOutlookEnabled = false;
      let personalNote = '';

      // 1. Validate client_id + client_secret against Microsoft token endpoint
      try {
        const tokenTenant = ms.tenant === 'common' || ms.tenant === 'consumers' ? 'organizations' : ms.tenant;
        const tokenRes = await fetch(
          `https://login.microsoftonline.com/${encodeURIComponent(tokenTenant)}/oauth2/v2.0/token`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
            body: new URLSearchParams({
              client_id: ms.clientId,
              client_secret: ms.clientSecret,
              scope: 'https://graph.microsoft.com/.default',
              grant_type: 'client_credentials',
            }),
            signal: AbortSignal.timeout(8000),
          }
        );
        const tokenJson = (await tokenRes.json().catch(() => ({}))) as {
          access_token?: string;
          error?: string;
          error_description?: string;
        };
        const desc = String(tokenJson.error_description || '');
        if (tokenRes.ok && tokenJson.access_token) {
          secretStatus = 'valid';
          secretNote = 'Client ID & Client Secret verified live by Microsoft.';
        } else if (desc.includes('AADSTS7000215')) {
          secretStatus = 'invalid';
          secretNote =
            'MICROSOFT_CLIENT_SECRET rejected by Microsoft (AADSTS7000215). Ensure you pasted the Secret Value (not the Secret ID).';
        } else if (desc.includes('AADSTS7000222')) {
          secretStatus = 'invalid';
          secretNote = 'MICROSOFT_CLIENT_SECRET has expired in Azure Portal (AADSTS7000222). Create a new secret value.';
        } else if (desc.includes('AADSTS700016')) {
          secretStatus = 'invalid';
          secretNote = 'MICROSOFT_CLIENT_ID was not found in the configured tenant (AADSTS700016).';
        } else {
          // Any non-credential error (e.g., missing app-only permission or consumer-only tenant) means secret was not rejected as invalid
          secretStatus = 'valid';
          secretNote = `Client ID & Secret accepted by Microsoft (${tokenJson.error || `HTTP ${tokenRes.status}`}).`;
        }
      } catch (err: any) {
        secretNote = `Could not reach login.microsoftonline.com (${err?.message || 'network error'}).`;
      }

      // 2. Check whether Personal @outlook.com (/consumers) signInAudience is enabled
      try {
        const dcRes = await fetch('https://login.microsoftonline.com/consumers/oauth2/v2.0/devicecode', {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          body: new URLSearchParams({
            client_id: ms.clientId,
            scope: 'openid profile email',
          }),
          signal: AbortSignal.timeout(8000),
        });
        const dcJson = (await dcRes.json().catch(() => ({}))) as {
          device_code?: string;
          error_description?: string;
        };
        if (dcRes.ok && dcJson.device_code) {
          personalOutlookEnabled = true;
          personalNote = 'Personal @outlook.com (/consumers) sign-in is enabled.';
        } else if (String(dcJson.error_description || '').includes('AADSTS50194')) {
          personalNote =
            'Azure App is still single-tenant (AADSTS50194). Set Manifest "signInAudience" to "AzureADandPersonalMicrosoftAccount" to enable @outlook.com without Entra Error 530035.';
        } else if (dcJson.error_description) {
          personalNote = dcJson.error_description.split('\r\n')[0].split('\n')[0].slice(0, 180);
        }
      } catch {
        // non-blocking
      }

      const status =
        secretStatus === 'invalid'
          ? ('fail' as const)
          : secretStatus === 'valid' && personalOutlookEnabled
            ? ('pass' as const)
            : ('warn' as const);

      return {
        id: 'microsoft',
        name: 'Microsoft / Outlook OAuth',
        envVars: ['MICROSOFT_CLIENT_ID', 'MICROSOFT_CLIENT_SECRET', 'MICROSOFT_TENANT_ID'],
        configured: true,
        status,
        detail: `${secretNote} Tenant: ${tenantLabel}. ${personalNote}`.trim(),
      };
    };

    const checkShareFile = async () => {
      const sfCfg = getShareFileConfigStatus({
        savedUsername: settings.sharefileUsername,
        savedFolder: settings.sharefileFolder,
      });
      if (!sfCfg.passwordConfiguredInSecrets) {
        return {
          id: 'sharefile',
          name: 'ShareFile Implicit FTPS (Port 990)',
          envVars: ['SHAREFILE_FTP_PASSWORD', 'SHAREFILE_FTP_USERNAME', 'SHAREFILE_FTP_HOST'],
          configured: false,
          status: 'missing' as const,
          detail: `SHAREFILE_FTP_PASSWORD is not set in Settings > Secrets. Host: ${sfCfg.host}:990, Username: ${sfCfg.defaultUsername}.`,
        };
      }
      try {
        const result = await testShareFileConnection({
          username: sfCfg.defaultUsername,
          folder: sfCfg.defaultFolder,
        });
        return {
          id: 'sharefile',
          name: 'ShareFile Implicit FTPS (Port 990)',
          envVars: ['SHAREFILE_FTP_PASSWORD', 'SHAREFILE_FTP_USERNAME', 'SHAREFILE_FTP_HOST'],
          configured: true,
          status: 'pass' as const,
          detail: `Live Implicit SSL/TLS login succeeded on ${result.host}:${result.port} as ${result.usernameUsed} (${result.items.length} items in ${result.currentFolder}).`,
        };
      } catch (err: any) {
        const msg = String(err?.message || 'ShareFile FTPS connection failed.').slice(0, 220);
        return {
          id: 'sharefile',
          name: 'ShareFile Implicit FTPS (Port 990)',
          envVars: ['SHAREFILE_FTP_PASSWORD', 'SHAREFILE_FTP_USERNAME', 'SHAREFILE_FTP_HOST'],
          configured: true,
          status: 'fail' as const,
          detail: `SHAREFILE_FTP_PASSWORD is set, but FTPS login failed: ${msg}`,
        };
      }
    };

    const checkPortal = async () => {
      const hasUser = Boolean((process.env.SKYTHERAPIST_PORTAL_USERNAME || '').trim());
      const hasPass = Boolean((process.env.SKYTHERAPIST_PORTAL_PASSWORD || '').trim());
      let reachableNote = '';
      let reachable = false;
      try {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 6000);
        const resp = await fetch('https://portal.skytherapist.io', {
          method: 'HEAD',
          redirect: 'follow',
          signal: controller.signal,
        });
        clearTimeout(timer);
        reachable = resp.status >= 200 && resp.status < 500;
        reachableNote = `portal.skytherapist.io reachable (HTTP ${resp.status}).`;
      } catch (err: any) {
        reachableNote = `portal.skytherapist.io check failed (${err?.message || 'timeout'}).`;
      }

      const configured = hasUser && hasPass;
      return {
        id: 'portal',
        name: 'SkyTherapist Portal (Optional Secrets)',
        envVars: ['SKYTHERAPIST_PORTAL_USERNAME', 'SKYTHERAPIST_PORTAL_PASSWORD'],
        configured,
        status: configured && reachable ? ('pass' as const) : reachable ? ('warn' as const) : ('fail' as const),
        detail: configured
          ? `Both portal secrets are set in Settings > Secrets. ${reachableNote}`
          : `Optional portal secrets not set (manual browser sign-in is active). ${reachableNote}`,
      };
    };

    const checks = await Promise.all([
      checkGemini(),
      checkMicrosoft(),
      checkShareFile(),
      checkPortal(),
    ]);

    res.json({
      checkedAt,
      appUrlConfigured: Boolean((process.env.APP_URL || '').trim()),
      checks,
    });
  });

  app.put('/api/settings', requireAuth, (req, res) => {
    try {
      const updated = updateProviderSettings(req.body || {});
      res.json(updated);
    } catch (err: any) {
      res.status(400).json({ error: err.message || 'Failed to update settings.' });
    }
  });

  app.get('/api/rates', requireAuth, (_req, res) => {
    res.json(getRateSheet());
  });

  // DSM-5 / ICD-10-CM Catalog & Authorized-Appointment Treatment Plan Generator
  app.get('/api/dsm5', requireAuth, (req, res) => {
    const search = typeof req.query.search === 'string' ? req.query.search : undefined;
    const category = typeof req.query.category === 'string' ? req.query.category : undefined;
    res.json(listDsm5Codes({ search, category }));
  });

  app.post('/api/dsm5', requireAuth, (req, res) => {
    try {
      const created = upsertDsm5Code(req.body || {});
      res.status(201).json(created);
    } catch (err: any) {
      res.status(400).json({ error: err?.message || 'Failed to save DSM-5 code.' });
    }
  });

  app.post('/api/treatment-plans/generate', requireAuth, (req, res) => {
    const rawCodes = Array.isArray(req.body?.codes) ? req.body.codes : [];
    const authorizedAppointments = Math.max(
      1,
      Math.min(120, Math.round(Number(req.body?.authorizedAppointments) || 12))
    );
    const catalog = listDsm5Codes();
    const validSlots = new Set(['A', 'B', 'C', 'D']);
    const plans = rawCodes
      .filter((item: any) => item && typeof item.code === 'string' && item.code.trim())
      .slice(0, 4)
      .map((item: any, idx: number) => {
        const slot = (validSlots.has(item.slot) ? item.slot : (['A', 'B', 'C', 'D'][idx] || 'A')) as
          | 'A'
          | 'B'
          | 'C'
          | 'D';
        return generateBasicTreatmentPlan({
          slot,
          code: item.code.trim(),
          authorizedAppointments,
          catalog,
        });
      });
    res.json({ authorizedAppointments, plans });
  });

  // Database export backup (JSON)
  app.get('/api/database/export', requireAuth, (_req, res) => {
    const snapshot = exportFullDatabaseSnapshot();
    res.setHeader('Content-Type', 'application/json');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="skybill-sqlite-backup-${new Date().toISOString().slice(0, 10)}.json"`
    );
    res.send(JSON.stringify(snapshot, null, 2));
  });

  // Patients CRUD
  app.get('/api/patients', requireAuth, (req, res) => {
    const search = typeof req.query.search === 'string' ? req.query.search : undefined;
    res.json(listPatients(search));
  });

  app.post('/api/patients', requireAuth, (req, res) => {
    const body = req.body || {};
    if (!body.fullName || typeof body.fullName !== 'string' || !body.fullName.trim()) {
      res.status(400).json({ error: 'Patient full name is required.' });
      return;
    }
    const patient = upsertPatient(body);
    res.status(201).json(patient);
  });

  app.put('/api/patients/:id', requireAuth, (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) {
      res.status(400).json({ error: 'Invalid patient ID.' });
      return;
    }
    const existing = getPatientById(id);
    if (!existing) {
      res.status(404).json({ error: 'Patient not found.' });
      return;
    }
    const patient = upsertPatient({ ...req.body, id, fullName: req.body?.fullName || existing.fullName });
    res.json(patient);
  });

  app.delete('/api/patients/:id', requireAuth, (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) {
      res.status(400).json({ error: 'Invalid patient ID.' });
      return;
    }
    res.json({ deleted: deletePatient(id) });
  });

  // Authorizations
  app.get('/api/authorizations', requireAuth, (req, res) => {
    const patientId = req.query.patientId ? Number(req.query.patientId) : undefined;
    res.json(listAuthorizations(patientId && Number.isInteger(patientId) ? patientId : undefined));
  });

  // TriWest Referral PDF upload + Gemini AI extraction -> SQLite storage
  app.post('/api/referrals/parse', requireAuth, upload.single('file'), async (req, res) => {
    try {
      let pdfBuffer: Buffer;
      let originalFilename: string;
      let storedUrl: string;

      if (req.file) {
        pdfBuffer = req.file.buffer;
        originalFilename = req.file.originalname;
        const saved = savePdfToUploads(pdfBuffer);
        storedUrl = saved.url;
      } else if (
        typeof req.body?.sampleFile === 'string' &&
        Object.hasOwn(SAMPLE_FILES, req.body.sampleFile)
      ) {
        const samplePath = SAMPLE_FILES[req.body.sampleFile];
        pdfBuffer = fs.readFileSync(samplePath);
        originalFilename = req.body.sampleFile;
        storedUrl = `/assets/aistudio/${req.body.sampleFile}`;
      } else {
        res.status(400).json({ error: 'Please upload a TriWest Patient Referral PDF.' });
        return;
      }

      const parsed = await parseTriWestReferralPdf(pdfBuffer, originalFilename);
      const totalVisits = parsed.authorizedServices.reduce((sum, s) => {
        // Count primary treatment visits (exclude interactive complexity add-on 90785 from total cap)
        if (s.codeLow === '90785') return sum;
        return Math.max(sum, Number(s.qty || 0));
      }, 0) || parsed.authorizedServices.reduce((sum, s) => sum + Number(s.qty || 0), 0);

      const patient = upsertPatient({
        fullName: parsed.beneficiaryName || originalFilename.replace(/\.pdf$/i, ''),
        dob: parsed.dob,
        phone: parsed.phone,
        sponsorName: parsed.sponsorName,
        sponsorSsnLast4: parsed.sponsorSsnLast4,
        dodId: parsed.dodId,
        dbnId: parsed.dbnId,
        insurancePlan: parsed.insurancePlan || 'TRICARE West',
        groupNumber: parsed.dmisCode ? `DMIS ${parsed.dmisCode}` : '',
        primaryIcd10: parsed.primaryIcd10,
        primaryDxDesc: parsed.primaryDxDesc,
        clinicalNotes: parsed.clinicalNotes,
        referralPdfUrl: storedUrl,
        referralFilename: originalFilename,
      });

      const authorization = upsertAuthorization({
        patientId: patient.id,
        triwestRefNumber: parsed.triwestRefNumber,
        utn: parsed.utn,
        mtfOrderNumber: parsed.mtfOrderNumber,
        dmisCode: parsed.dmisCode,
        dmisName: parsed.dmisName,
        requestingProvider: parsed.requestingProvider,
        requestingNpi: parsed.requestingNpi,
        mtfPhone: parsed.mtfPhone,
        mtfFax: parsed.mtfFax,
        validFrom: parsed.validFrom,
        validTo: parsed.validTo,
        location: parsed.location,
        status: parsed.status || 'Approved',
        visitType: parsed.visitType || 'EVALUATE AND TREAT',
        authorizedServices: parsed.authorizedServices,
        visitsAuthorized: totalVisits || 1,
        visitsUsed: 0,
        sourcePdfUrl: storedUrl,
      });

      res.json({ parsed, patient, authorization });
    } catch (err: any) {
      console.error('Referral PDF parse error:', err);
      res.status(500).json({ error: err.message || 'Failed to parse referral PDF with Gemini AI.' });
    }
  });

  // Appointments CRUD
  app.get('/api/appointments', requireAuth, (req, res) => {
    const status = typeof req.query.status === 'string' ? req.query.status : undefined;
    const patientId = req.query.patientId ? Number(req.query.patientId) : undefined;
    res.json(
      listAppointments({
        status,
        patientId: patientId && Number.isInteger(patientId) ? patientId : undefined,
      })
    );
  });

  app.post('/api/appointments', requireAuth, (req, res) => {
    const body = req.body || {};
    const patientId = Number(body.patientId);
    if (!Number.isInteger(patientId) || !body.appointmentDate) {
      res.status(400).json({ error: 'Patient and appointment date are required.' });
      return;
    }
    const appt = createAppointment({
      patientId,
      authorizationId: body.authorizationId ? Number(body.authorizationId) : null,
      appointmentDate: String(body.appointmentDate),
      appointmentTime: body.appointmentTime ? String(body.appointmentTime) : '10:00',
      serviceType: body.serviceType ? String(body.serviceType) : 'Psychotherapy (45 min)',
      cptCode: body.cptCode ? String(body.cptCode) : '90834',
      telehealth: body.telehealth !== false,
      status: body.status || 'scheduled',
      source: body.source || 'manual',
      notes: body.notes ? String(body.notes) : '',
    });
    res.status(201).json(appt);
  });

  app.patch('/api/appointments/:id', requireAuth, (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) {
      res.status(400).json({ error: 'Invalid appointment ID.' });
      return;
    }
    const updated = updateAppointment(id, req.body || {});
    if (!updated) {
      res.status(404).json({ error: 'Appointment not found.' });
      return;
    }
    res.json(updated);
  });

  app.delete('/api/appointments/:id', requireAuth, (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) {
      res.status(400).json({ error: 'Invalid appointment ID.' });
      return;
    }
    res.json({ deleted: deleteAppointment(id) });
  });

  // Claims & Superbill PDF Export
  app.get('/api/claims', requireAuth, (_req, res) => {
    res.json(listClaims());
  });

  app.post('/api/claims', requireAuth, (req, res) => {
    const body = req.body || {};
    const patientId = Number(body.patientId);
    if (!Number.isInteger(patientId)) {
      res.status(400).json({ error: 'Valid patientId is required.' });
      return;
    }
    const saved = saveClaim({
      ...body,
      patientId,
      rateTrack: body.rateTrack === 'med_mgmt_60' ? 'med_mgmt_60' : 'therapy_65',
      lineItems: Array.isArray(body.lineItems) ? body.lineItems : [],
    });
    res.status(201).json(saved);
  });

  app.put('/api/claims/:id', requireAuth, (req, res) => {
    const id = Number(req.params.id);
    const body = req.body || {};
    if (!Number.isInteger(id) || !Number.isInteger(Number(body.patientId))) {
      res.status(400).json({ error: 'Valid claim ID and patientId are required.' });
      return;
    }
    const saved = saveClaim({
      ...body,
      id,
      patientId: Number(body.patientId),
      rateTrack: body.rateTrack === 'med_mgmt_60' ? 'med_mgmt_60' : 'therapy_65',
      lineItems: Array.isArray(body.lineItems) ? body.lineItems : [],
    });
    res.json(saved);
  });

  app.delete('/api/claims/:id', requireAuth, (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) {
      res.status(400).json({ error: 'Invalid claim ID.' });
      return;
    }
    res.json({ deleted: deleteClaim(id) });
  });

  app.get('/api/claims/:id/pdf', requireAuth, async (req, res) => {
    try {
      const id = Number(req.params.id);
      if (!Number.isInteger(id)) {
        res.status(400).json({ error: 'Invalid claim ID.' });
        return;
      }
      const claim = getClaimById(id);
      if (!claim) {
        res.status(404).json({ error: 'Claim not found.' });
        return;
      }
      const flatten = req.query.flatten !== '0';
      const download = req.query.download === '1';
      const pdfBytes = await generateFilledSuperbillPdf(claim, flatten);
      const safeName = `${claim.claimNumber}-${(claim.patientName || 'Superbill').replace(/[^a-zA-Z0-9_-]/g, '_')}.pdf`;

      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader(
        'Content-Disposition',
        `${download ? 'attachment' : 'inline'}; filename="${safeName}"`
      );
      res.send(Buffer.from(pdfBytes));
    } catch (err: any) {
      console.error('Superbill PDF generation failed:', err);
      res.status(500).json({ error: err.message || 'Failed to generate Superbill PDF.' });
    }
  });

  // SkyTherapist Portal Sync (https://portal.skytherapist.io — strict host allowlist, zero hardcoded passwords)
  app.post('/api/portal/check-connection', requireAuth, async (_req, res) => {
    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 7000);
      const response = await fetch('https://portal.skytherapist.io', {
        method: 'GET',
        redirect: 'follow',
        signal: controller.signal,
      });
      clearTimeout(timeout);
      res.json({
        reachable: response.status < 500,
        statusCode: response.status,
        portalUrl: 'https://portal.skytherapist.io',
        credentialsConfiguredInSecrets: Boolean(
          process.env.SKYTHERAPIST_PORTAL_USERNAME && process.env.SKYTHERAPIST_PORTAL_PASSWORD
        ),
        checkedAt: new Date().toISOString(),
      });
    } catch (err: any) {
      res.json({
        reachable: false,
        statusCode: 0,
        portalUrl: 'https://portal.skytherapist.io',
        credentialsConfiguredInSecrets: Boolean(
          process.env.SKYTHERAPIST_PORTAL_USERNAME && process.env.SKYTHERAPIST_PORTAL_PASSWORD
        ),
        error: err.message || 'Could not reach portal.skytherapist.io from server.',
        checkedAt: new Date().toISOString(),
      });
    }
  });

  app.post('/api/portal/claims/:id/sync', requireAuth, (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) {
      res.status(400).json({ error: 'Invalid claim ID.' });
      return;
    }
    const { portalSyncStatus, portalClaimRef, claimStatus } = req.body || {};
    const allowedSync = new Set(['not_synced', 'queued', 'synced', 'needs_review']);
    const nextSync = allowedSync.has(portalSyncStatus) ? portalSyncStatus : 'synced';
    const ref = typeof portalClaimRef === 'string' && portalClaimRef.trim()
      ? portalClaimRef.trim()
      : `SKY-${Date.now().toString().slice(-6)}`;

    const updated = updateClaimPortalSync(id, nextSync, ref, claimStatus);
    if (!updated) {
      res.status(404).json({ error: 'Claim not found.' });
      return;
    }
    res.json(updated);
  });

  // ShareFile Implicit FTPS (Port 990) — Strict pgmbilling.sharefileftp.com allowlist, zero hardcoded passwords
  app.get('/api/sharefile/status', requireAuth, (_req, res) => {
    const settings = getProviderSettings();
    res.json(
      getShareFileConfigStatus({
        savedUsername: settings.sharefileUsername,
        savedFolder: settings.sharefileFolder,
      })
    );
  });

  app.post('/api/sharefile/test', requireAuth, async (req, res) => {
    try {
      const settings = getProviderSettings();
      const body = req.body || {};
      const username =
        typeof body.username === 'string' && body.username.trim()
          ? body.username.trim()
          : settings.sharefileUsername;
      const password = typeof body.password === 'string' ? body.password : undefined;
      const folder = sanitizeRemoteFolder(
        typeof body.folder === 'string' && body.folder.trim()
          ? body.folder
          : settings.sharefileFolder || '/'
      );

      const result = await testShareFileConnection({ username, password, folder });

      if (body.savePreferences) {
        updateProviderSettings({
          sharefileUsername: result.usernameUsed,
          sharefileFolder: folder,
        });
      }

      const updatedSettings = getProviderSettings();
      res.json({
        ...result,
        config: getShareFileConfigStatus({
          savedUsername: updatedSettings.sharefileUsername,
          savedFolder: updatedSettings.sharefileFolder,
        }),
      });
    } catch (err: any) {
      res.status(400).json({
        connected: false,
        error: err?.message || 'Could not connect to ShareFile FTPS (Port 990).',
      });
    }
  });

  app.post('/api/sharefile/claims/:id/upload', requireAuth, async (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'Invalid claim ID.' });
      return;
    }
    const claim = getClaimById(id);
    if (!claim) {
      res.status(404).json({ error: 'Claim not found.' });
      return;
    }

    const settings = getProviderSettings();
    const body = req.body || {};
    const username =
      typeof body.username === 'string' && body.username.trim()
        ? body.username.trim()
        : settings.sharefileUsername;
    const password = typeof body.password === 'string' ? body.password : undefined;

    try {
      const remoteFolder = sanitizeRemoteFolder(
        typeof body.folder === 'string' && body.folder.trim()
          ? body.folder
          : settings.sharefileFolder || '/'
      );
      const pdfBytes = await generateFilledSuperbillPdf(claim, true);
      const filename = `${claim.claimNumber}-${(claim.patientName || 'Superbill').replace(/[^a-zA-Z0-9_-]/g, '_')}.pdf`;
      const uploadResult = await uploadPdfToShareFile({
        pdfBytes,
        filename,
        remoteFolder,
        username,
        password,
      });

      const updated = updateClaimShareFileUpload(id, 'uploaded', uploadResult.remotePath, true);
      res.json({ claim: updated, upload: uploadResult });
    } catch (err: any) {
      updateClaimShareFileUpload(id, 'failed', claim.sharefileRemotePath || '', false);
      res.status(400).json({
        error: err?.message || 'Failed to upload claim PDF to ShareFile FTPS.',
      });
    }
  });

  app.post('/api/sharefile/claims/upload-completed', requireAuth, async (req, res) => {
    const settings = getProviderSettings();
    const body = req.body || {};
    const username =
      typeof body.username === 'string' && body.username.trim()
        ? body.username.trim()
        : settings.sharefileUsername;
    const password = typeof body.password === 'string' ? body.password : undefined;

    let remoteFolder = '/';
    try {
      remoteFolder = sanitizeRemoteFolder(
        typeof body.folder === 'string' && body.folder.trim()
          ? body.folder
          : settings.sharefileFolder || '/'
      );
    } catch (err: any) {
      res.status(400).json({ error: err?.message || 'Invalid ShareFile folder path.' });
      return;
    }

    const allClaims = listClaims();
    const requestedIds = Array.isArray(body.claimIds)
      ? body.claimIds
          .map((n: unknown) => Number(n))
          .filter((n: number) => Number.isInteger(n) && n > 0)
          .slice(0, 50)
      : null;

    const targetClaims = requestedIds
      ? allClaims.filter((c) => requestedIds.includes(c.id))
      : allClaims.filter(
          (c) =>
            (c.status === 'ready' || c.status === 'submitted' || c.status === 'paid') &&
            c.sharefileUploadStatus !== 'uploaded'
        );

    if (targetClaims.length === 0) {
      res.json({
        uploadedCount: 0,
        failedCount: 0,
        results: [],
        message: 'No pending completed claims to upload.',
      });
      return;
    }

    const results: Array<{
      claimId: number;
      claimNumber: string;
      patientName: string;
      ok: boolean;
      remotePath?: string;
      error?: string;
    }> = [];
    let uploadedCount = 0;
    let failedCount = 0;

    for (const claim of targetClaims) {
      try {
        const pdfBytes = await generateFilledSuperbillPdf(claim, true);
        const filename = `${claim.claimNumber}-${(claim.patientName || 'Superbill').replace(/[^a-zA-Z0-9_-]/g, '_')}.pdf`;
        const uploadResult = await uploadPdfToShareFile({
          pdfBytes,
          filename,
          remoteFolder,
          username,
          password,
        });
        updateClaimShareFileUpload(claim.id, 'uploaded', uploadResult.remotePath, true);
        uploadedCount += 1;
        results.push({
          claimId: claim.id,
          claimNumber: claim.claimNumber,
          patientName: claim.patientName || '',
          ok: true,
          remotePath: uploadResult.remotePath,
        });
      } catch (err: any) {
        updateClaimShareFileUpload(claim.id, 'failed', claim.sharefileRemotePath || '', false);
        failedCount += 1;
        results.push({
          claimId: claim.id,
          claimNumber: claim.claimNumber,
          patientName: claim.patientName || '',
          ok: false,
          error: err?.message || 'Upload failed.',
        });
      }
    }

    res.json({ uploadedCount, failedCount, remoteFolder, results });
  });

  // ScheduleVet Email Logs & Manual/PDF Email Importer
  app.get('/api/emails/logs', requireAuth, (_req, res) => {
    res.json(listEmailSyncLogs());
  });

  app.post('/api/emails/parse-schedulevet', requireAuth, upload.single('file'), async (req, res) => {
    try {
      const textInput = typeof req.body?.emailText === 'string' ? req.body.emailText.trim() : '';
      const sampleFile = typeof req.body?.sampleFile === 'string' ? req.body.sampleFile : '';
      let pdfBuffer: Buffer | undefined;

      if (req.file) {
        pdfBuffer = req.file.buffer;
      } else if (sampleFile && Object.hasOwn(SAMPLE_FILES, sampleFile)) {
        pdfBuffer = fs.readFileSync(SAMPLE_FILES[sampleFile]);
      }

      if (!textInput && !pdfBuffer) {
        res.status(400).json({ error: 'Provide either a ScheduleVet email PDF or pasted email text.' });
        return;
      }

      let subject = 'New Skytherapist Appointment';
      let sender = 'schedulevet@skytherapist.com';
      let receivedAt = new Date().toISOString();
      let entries = textInput ? parseScheduleVetTextDeterministic(textInput, 2026) : [];

      if (entries.length === 0 || pdfBuffer) {
        const aiResult = await parseScheduleVetEmailWithGemini({
          text: textInput || undefined,
          pdfBuffer,
          referenceYear: 2026,
        });
        subject = aiResult.subject;
        sender = aiResult.sender;
        receivedAt = aiResult.receivedAt;
        entries = aiResult.entries;
      }

      const importedAppointments = [];
      const messageId = `import-${Date.now()}`;
      for (const entry of entries) {
        const patient = upsertPatient({
          fullName: entry.patientName,
          insurancePlan: 'TRICARE West',
          referralFilename: entry.attachmentFilename || '',
        });
        const appt = createAppointment({
          patientId: patient.id,
          appointmentDate: entry.appointmentDate,
          appointmentTime: '10:00',
          serviceType: 'Psychotherapy (45 min)',
          cptCode: '90834',
          telehealth: true,
          status: 'scheduled',
          source: 'schedulevet_pdf',
          emailMessageId: messageId,
          attachmentFilename: entry.attachmentFilename || '',
          attachmentUrl: patient.referralPdfUrl || '',
          notes: `Parsed from ScheduleVet email (${subject})`,
        });
        importedAppointments.push(appt);
      }

      const log = recordEmailSyncLog({
        provider: 'pdf_import',
        messageId,
        subject,
        sender,
        receivedAt,
        patientsParsed: entries.length,
        rawSummary: entries.map((e) => `${e.patientName} ${e.appointmentDateRaw}`).join(' · '),
        attachmentNames: entries.map((e) => e.attachmentFilename).filter(Boolean),
      });

      res.json({ entries, appointments: importedAppointments, log });
    } catch (err: any) {
      console.error('ScheduleVet email parse failed:', err);
      res.status(500).json({ error: err.message || 'Failed to parse ScheduleVet email.' });
    }
  });

  // Live Gmail API ScheduleVet Inbox Sync
  app.get('/api/gmail/schedulevet', requireAuth, async (req, res) => {
    const gmailToken = String(req.headers['x-gmail-token'] || '').trim();
    if (!gmailToken) {
      res.status(401).json({ error: 'Gmail access token missing. Please click "Connect Gmail" to grant read-only access.' });
      return;
    }

    const customQuery = typeof req.query.q === 'string' && req.query.q.trim()
      ? req.query.q.trim()
      : '(schedulevet OR skytherapist OR "Patient Referral" OR "New Skytherapist Appointment") has:attachment';

    try {
      const listUrl = new URL('https://gmail.googleapis.com/gmail/v1/users/me/messages');
      listUrl.searchParams.set('q', customQuery);
      listUrl.searchParams.set('maxResults', '15');

      const listRes = await fetch(listUrl.toString(), {
        headers: { Authorization: `Bearer ${gmailToken}` },
      });
      if (!listRes.ok) {
        const errBody = await listRes.text();
        res.status(listRes.status).json({
          error: listRes.status === 401
            ? 'Gmail session expired. Please reconnect Gmail.'
            : `Gmail API error (${listRes.status}): ${errBody.slice(0, 200)}`,
        });
        return;
      }

      const listJson = (await listRes.json()) as { messages?: Array<{ id: string; threadId: string }> };
      const messageRefs = listJson.messages || [];

      const messages: GmailScheduleVetMessage[] = [];
      for (const ref of messageRefs.slice(0, 12)) {
        const msgRes = await fetch(
          `https://gmail.googleapis.com/gmail/v1/users/me/messages/${encodeURIComponent(ref.id)}?format=full`,
          { headers: { Authorization: `Bearer ${gmailToken}` } }
        );
        if (!msgRes.ok) continue;
        const msg = (await msgRes.json()) as any;
        const headers = msg.payload?.headers || [];
        const subject = getHeaderValue(headers, 'Subject') || '(No Subject)';
        const sender = getHeaderValue(headers, 'From');
        const dateHeader = getHeaderValue(headers, 'Date');
        const parsedYear = dateHeader && !Number.isNaN(Date.parse(dateHeader))
          ? new Date(dateHeader).getFullYear()
          : 2026;

        const { bodyText, attachments } = extractGmailBodyAndAttachments(msg.payload);
        const entries = parseScheduleVetTextDeterministic(bodyText, parsedYear);

        messages.push({
          messageId: msg.id,
          threadId: msg.threadId,
          subject,
          sender,
          receivedAt: dateHeader || new Date().toISOString(),
          snippet: msg.snippet || '',
          bodyText,
          entries,
          attachments,
          alreadyImported: hasEmailBeenSynced(msg.id),
        });
      }

      res.json({ messages });
    } catch (err: any) {
      console.error('Gmail sync error:', err);
      res.status(500).json({ error: err.message || 'Failed to read Gmail messages.' });
    }
  });

  // Import parsed appointments from a Gmail message into SQLite
  app.post('/api/gmail/import-message', requireAuth, async (req, res) => {
    try {
      const { messageId, subject, sender, receivedAt, bodyText, attachments } = req.body || {};
      if (!messageId) {
        res.status(400).json({ error: 'messageId is required.' });
        return;
      }

      const refYear = receivedAt && !Number.isNaN(Date.parse(receivedAt))
        ? new Date(receivedAt).getFullYear()
        : 2026;
      let entries = parseScheduleVetTextDeterministic(String(bodyText || ''), refYear);
      if (entries.length === 0 && bodyText) {
        const ai = await parseScheduleVetEmailWithGemini({ text: String(bodyText), referenceYear: refYear });
        entries = ai.entries;
      }

      const importedAppointments = [];
      for (const entry of entries) {
        const patient = upsertPatient({
          fullName: entry.patientName,
          insurancePlan: 'TRICARE West',
          referralFilename: entry.attachmentFilename || '',
        });
        const appt = createAppointment({
          patientId: patient.id,
          appointmentDate: entry.appointmentDate,
          appointmentTime: '10:00',
          serviceType: 'Psychotherapy (45 min)',
          cptCode: '90834',
          telehealth: true,
          status: 'scheduled',
          source: 'schedulevet_gmail',
          emailMessageId: String(messageId),
          attachmentFilename: entry.attachmentFilename || '',
          notes: `Imported from Gmail ScheduleVet email: ${subject || ''}`,
        });
        importedAppointments.push(appt);
      }

      const log = recordEmailSyncLog({
        provider: 'gmail',
        messageId: String(messageId),
        subject: String(subject || 'ScheduleVet Appointment'),
        sender: String(sender || ''),
        receivedAt: String(receivedAt || new Date().toISOString()),
        patientsParsed: entries.length,
        rawSummary: entries.map((e) => `${e.patientName} ${e.appointmentDateRaw}`).join(' · '),
        attachmentNames: Array.isArray(attachments) ? attachments.map((a: any) => String(a.filename || '')) : [],
      });

      res.json({ entries, appointments: importedAppointments, log });
    } catch (err: any) {
      res.status(500).json({ error: err.message || 'Failed to import Gmail ScheduleVet message.' });
    }
  });

  // Stream a Gmail PDF attachment directly for previewing in SkyBill
  app.get('/api/gmail/messages/:messageId/attachments/:attachmentId', requireAuth, async (req, res) => {
    const gmailToken = String(req.headers['x-gmail-token'] || '').trim();
    if (!gmailToken) {
      res.status(401).json({ error: 'Gmail token required.' });
      return;
    }
    const { messageId, attachmentId } = req.params;
    const filename = typeof req.query.filename === 'string'
      ? req.query.filename.replace(/[^a-zA-Z0-9._ -]/g, '_')
      : 'referral.pdf';

    try {
      const attRes = await fetch(
        `https://gmail.googleapis.com/gmail/v1/users/me/messages/${encodeURIComponent(messageId)}/attachments/${encodeURIComponent(attachmentId)}`,
        { headers: { Authorization: `Bearer ${gmailToken}` } }
      );
      if (!attRes.ok) {
        res.status(attRes.status).json({ error: 'Failed to download Gmail attachment.' });
        return;
      }
      const data = (await attRes.json()) as { data?: string };
      if (!data.data) {
        res.status(404).json({ error: 'Attachment data is empty.' });
        return;
      }
      const buffer = decodeBase64Url(data.data);
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `inline; filename="${filename}"`);
      res.send(buffer);
    } catch (err: any) {
      res.status(500).json({ error: err.message || 'Failed to load attachment.' });
    }
  });

  // Download a Gmail PDF attachment + extract TriWest Referral with Gemini AI -> SQLite
  app.post('/api/gmail/messages/:messageId/attachments/:attachmentId/extract', requireAuth, async (req, res) => {
    const gmailToken = String(req.headers['x-gmail-token'] || '').trim();
    if (!gmailToken) {
      res.status(401).json({ error: 'Gmail token required.' });
      return;
    }
    const { messageId, attachmentId } = req.params;
    const filename = typeof req.body?.filename === 'string' ? req.body.filename : 'referral.pdf';

    try {
      const attRes = await fetch(
        `https://gmail.googleapis.com/gmail/v1/users/me/messages/${encodeURIComponent(messageId)}/attachments/${encodeURIComponent(attachmentId)}`,
        { headers: { Authorization: `Bearer ${gmailToken}` } }
      );
      if (!attRes.ok) {
        res.status(attRes.status).json({ error: 'Failed to download Gmail attachment.' });
        return;
      }
      const data = (await attRes.json()) as { data?: string };
      if (!data.data) {
        res.status(404).json({ error: 'Attachment data is empty.' });
        return;
      }
      const buffer = decodeBase64Url(data.data);
      const saved = savePdfToUploads(buffer);
      const parsed = await parseTriWestReferralPdf(buffer, filename);

      const totalVisits = parsed.authorizedServices.reduce((sum, s) => {
        if (s.codeLow === '90785') return sum;
        return Math.max(sum, Number(s.qty || 0));
      }, 0) || 1;

      const patient = upsertPatient({
        fullName: parsed.beneficiaryName || filename.replace(/\.pdf$/i, ''),
        dob: parsed.dob,
        phone: parsed.phone,
        sponsorName: parsed.sponsorName,
        sponsorSsnLast4: parsed.sponsorSsnLast4,
        dodId: parsed.dodId,
        dbnId: parsed.dbnId,
        insurancePlan: parsed.insurancePlan || 'TRICARE West',
        groupNumber: parsed.dmisCode ? `DMIS ${parsed.dmisCode}` : '',
        primaryIcd10: parsed.primaryIcd10,
        primaryDxDesc: parsed.primaryDxDesc,
        clinicalNotes: parsed.clinicalNotes,
        referralPdfUrl: saved.url,
        referralFilename: filename,
      });

      const authorization = upsertAuthorization({
        patientId: patient.id,
        triwestRefNumber: parsed.triwestRefNumber,
        utn: parsed.utn,
        mtfOrderNumber: parsed.mtfOrderNumber,
        dmisCode: parsed.dmisCode,
        dmisName: parsed.dmisName,
        requestingProvider: parsed.requestingProvider,
        requestingNpi: parsed.requestingNpi,
        mtfPhone: parsed.mtfPhone,
        mtfFax: parsed.mtfFax,
        validFrom: parsed.validFrom,
        validTo: parsed.validTo,
        location: parsed.location,
        status: parsed.status || 'Approved',
        visitType: parsed.visitType || 'EVALUATE AND TREAT',
        authorizedServices: parsed.authorizedServices,
        visitsAuthorized: totalVisits,
        visitsUsed: 0,
        sourcePdfUrl: saved.url,
      });

      res.json({ parsed, patient, authorization, savedUrl: saved.url });
    } catch (err: any) {
      console.error('Gmail attachment extraction error:', err);
      res.status(500).json({ error: err.message || 'Failed to extract referral from Gmail attachment.' });
    }
  });

  // Public auth provider discovery (non-sensitive configuration metadata only)
  app.get('/api/auth/providers', (_req, res) => {
    const msConfig = getMicrosoftOAuthConfig();
    res.json({
      google: true,
      microsoftConfigured: msConfig.configured,
      microsoftCallbackUrl: `${getAppBaseUrl()}/auth/outlook/callback`,
    });
  });

  // Public Microsoft Sign-In URL generator (opens Microsoft authorize URL directly in popup)
  app.get('/api/auth/microsoft/url', (req, res) => {
    const { clientId, tenant: configuredTenant, configured } = getMicrosoftOAuthConfig();
    const redirectUri = `${resolveCallbackBaseUrl(req)}/auth/outlook/callback`;
    if (!configured) {
      res.status(400).json({
        error:
          'Microsoft Sign-In requires MICROSOFT_CLIENT_ID and MICROSOFT_CLIENT_SECRET in Settings > Secrets.',
        callbackUrl: redirectUri,
      });
      return;
    }

    const usePersonalConsumers = req.query.accountType === 'personal';
    const effectiveTenant = usePersonalConsumers ? 'consumers' : configuredTenant;

    const scope = 'openid profile email';
    const state = crypto.randomBytes(24).toString('hex');
    outlookStates.set(state, {
      mode: 'signin',
      redirectUri,
      scope,
      tenant: effectiveTenant,
      expiresAt: Date.now() + 10 * 60 * 1000,
    });

    const params = new URLSearchParams({
      client_id: clientId,
      response_type: 'code',
      redirect_uri: redirectUri,
      response_mode: 'query',
      scope,
      prompt: 'select_account',
      state,
    });

    res.json({
      url: `https://login.microsoftonline.com/${encodeURIComponent(effectiveTenant)}/oauth2/v2.0/authorize?${params.toString()}`,
    });
  });

  // Microsoft OAuth 2.0 Device Code Flow (works inside AI Studio preview iframe with zero redirect back to ais-dev)
  app.post('/api/auth/microsoft/device-code', async (req, res) => {
    const { clientId, tenant: configuredTenant, configured } = getMicrosoftOAuthConfig();
    if (!configured) {
      res.status(400).json({
        error:
          'Microsoft Sign-In requires MICROSOFT_CLIENT_ID and MICROSOFT_CLIENT_SECRET in Settings > Secrets.',
      });
      return;
    }

    const usePersonalConsumers = req.body?.accountType === 'personal';
    const effectiveTenant = usePersonalConsumers ? 'consumers' : configuredTenant;

    try {
      const dcRes = await fetch(
        `https://login.microsoftonline.com/${encodeURIComponent(effectiveTenant)}/oauth2/v2.0/devicecode`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          body: new URLSearchParams({
            client_id: clientId,
            scope: 'openid profile email',
          }),
        }
      );
      const data = (await dcRes.json()) as any;
      if (!dcRes.ok || !data?.device_code || !data?.user_code) {
        const rawDesc = String(data?.error_description || data?.error || '');
        if (rawDesc.includes('AADSTS7000218')) {
          res.status(400).json({
            error:
              'Enable "Allow public client flows" in Azure Portal → App Registrations → Authentication → Advanced settings → Save, then retry.',
          });
          return;
        }
        if (rawDesc.includes('AADSTS50194') || rawDesc.includes('AADSTS700016')) {
          res.status(400).json({
            error:
              'Your Azure App Registration is currently single-tenant. In Azure Portal → App Registrations → Sky Bill Email Read → Manifest, set "signInAudience" to "AzureADandPersonalMicrosoftAccount" and click Save so @outlook.com can sign in without Entra Error 530035.',
          });
          return;
        }
        res.status(502).json({
          error: rawDesc ? rawDesc.split('\r\n')[0].split('\n')[0].slice(0, 240) : 'Failed to start Microsoft device sign-in.',
        });
        return;
      }

      const pollId = crypto.randomBytes(24).toString('hex');
      const expiresIn = Number(data.expires_in || 900);
      microsoftDeviceFlows.set(pollId, {
        deviceCode: String(data.device_code),
        tenant: effectiveTenant,
        clientId,
        expiresAt: Date.now() + expiresIn * 1000,
      });

      res.json({
        pollId,
        userCode: String(data.user_code),
        verificationUri: String(data.verification_uri || 'https://microsoft.com/devicelogin'),
        expiresIn,
        interval: Math.max(3, Number(data.interval || 5)),
        message: String(data.message || ''),
      });
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'Failed to initiate Microsoft device sign-in.' });
    }
  });

  app.post('/api/auth/microsoft/device-poll', async (req, res) => {
    const pollId = typeof req.body?.pollId === 'string' ? req.body.pollId.trim() : '';
    const entry = pollId ? microsoftDeviceFlows.get(pollId) : undefined;
    if (!entry || entry.expiresAt <= Date.now()) {
      if (pollId) microsoftDeviceFlows.delete(pollId);
      res.status(400).json({ status: 'expired', error: 'Sign-in code expired. Generate a new code and try again.' });
      return;
    }

    try {
      const tokenRes = await fetch(
        `https://login.microsoftonline.com/${encodeURIComponent(entry.tenant)}/oauth2/v2.0/token`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          body: new URLSearchParams({
            grant_type: 'urn:ietf:params:oauth:grant-type:device_code',
            client_id: entry.clientId,
            device_code: entry.deviceCode,
          }),
        }
      );

      const tokenData = (await tokenRes.json()) as any;
      if (!tokenRes.ok) {
        const errCode = String(tokenData?.error || '');
        if (errCode === 'authorization_pending' || errCode === 'slow_down') {
          res.json({ status: 'pending' });
          return;
        }
        microsoftDeviceFlows.delete(pollId);
        const rawDesc = String(tokenData?.error_description || errCode || 'Microsoft sign-in failed.');
        if (rawDesc.includes('AADSTS7000218')) {
          res.status(400).json({
            status: 'error',
            error:
              'Enable "Allow public client flows" in Azure Portal → App Registrations → Authentication → Advanced settings → Save, then try again.',
          });
          return;
        }
        res.status(400).json({
          status: 'error',
          error: rawDesc.split('\r\n')[0].split('\n')[0].slice(0, 240),
        });
        return;
      }

      microsoftDeviceFlows.delete(pollId);

      let msId = '';
      let accountEmail = '';
      let displayName = '';
      if (tokenData.id_token) {
        const parts = String(tokenData.id_token).split('.');
        if (parts.length === 3) {
          const claims = JSON.parse(decodeBase64Url(parts[1]).toString('utf8'));
          if (claims.aud && claims.aud !== entry.clientId) {
            res.status(401).json({ status: 'error', error: 'Microsoft ID token audience mismatch.' });
            return;
          }
          msId = String(claims.oid || claims.sub || '');
          accountEmail = String(claims.email || claims.preferred_username || claims.upn || '');
          displayName = String(claims.name || accountEmail || 'Microsoft Clinician');
        }
      }

      const uid = `ms:${msId || crypto.createHash('sha256').update(accountEmail || crypto.randomUUID()).digest('hex').slice(0, 24)}`;
      const { sessionToken, user } = createMicrosoftSession({
        uid,
        email: accountEmail,
        name: displayName || accountEmail || 'Microsoft Clinician',
      });

      res.json({ status: 'authenticated', sessionToken, user });
    } catch (err: any) {
      res.status(500).json({ status: 'error', error: err?.message || 'Microsoft device poll failed.' });
    }
  });

  // Exchange single-use code from Microsoft popup for signed SkyBill session token
  app.post('/api/auth/microsoft/exchange', (req, res) => {
    const exchangeCode = typeof req.body?.exchangeCode === 'string' ? req.body.exchangeCode.trim() : '';
    if (!exchangeCode) {
      res.status(400).json({ error: 'Missing exchange code.' });
      return;
    }
    const result = consumeMicrosoftExchangeCode(exchangeCode);
    if (!result) {
      res.status(401).json({ error: 'Invalid or expired Microsoft sign-in code. Please try again.' });
      return;
    }
    res.json(result);
  });

  // Logout & revoke Microsoft session + Outlook token
  app.post('/api/auth/microsoft/logout', requireAuth, (req: AuthRequest, res) => {
    if (req.rawToken) {
      revokeMicrosoftSession(req.rawToken);
    }
    if (req.user?.uid) {
      outlookTokens.delete(req.user.uid);
    }
    res.json({ ok: true });
  });

  // Multi-turn Gemini Clinical Billing Assistant Chatbot
  app.post('/api/chat', requireAuth, async (req, res) => {
    const message = typeof req.body?.message === 'string' ? req.body.message.trim() : '';
    if (!message) {
      res.status(400).json({ error: 'Message is required.' });
      return;
    }
    const mode = req.body?.mode === 'fast' ? 'fast' : 'standard';
    const rawHistory = Array.isArray(req.body?.history) ? req.body.history : [];
    const history = rawHistory
      .filter(
        (h: any) =>
          h && (h.role === 'user' || h.role === 'model') && typeof h.text === 'string' && h.text.trim()
      )
      .map((h: any) => ({ role: h.role as 'user' | 'model', text: h.text.trim() }));

    try {
      const settings = getProviderSettings();
      const summary = getDashboardSummary();
      const rates = getRateSheet();
      const patients = listPatients();
      const claims = listClaims();
      const appointments = listAppointments();

      const workspaceContext = [
        `Provider: ${settings.renderingProviderName} | ${settings.practiceName} | NPI ${settings.npi} | TIN ${settings.tin} | Default Track: ${settings.defaultRateTrack}`,
        `KPI Summary: ${summary.totalPatients} patients, ${summary.activeAuthorizations} active auths, ${summary.upcomingAppointments} scheduled/completed visits, ${summary.readyClaimsCount} ready/draft claims, ${summary.submittedClaimsCount} submitted/paid claims, Total Billed $${summary.totalBilledAmount.toFixed(2)}, Est Payout $${summary.estimatedPayoutAmount.toFixed(2)}`,
        `Sept 2026 TRICARE Rates:\n${rates
          .map(
            (r) =>
              `- ${r.cptCode} [${r.category === 'med_mgmt' ? 'Med Mgmt 60% CMS' : 'Therapy $65/hr'}]: CMS $${r.cmsNonFacilityFee.toFixed(2)}, Payout $${r.providerPayout.toFixed(2)} — ${r.description}`
          )
          .join('\n')}`,
        `Patients (${patients.length}):\n${patients
          .slice(0, 15)
          .map(
            (p) =>
              `- ${p.fullName} | DOB ${p.dob || 'N/A'} | DX ${p.primaryIcd10 || 'N/A'} (${p.primaryDxDesc || ''}) | Plan ${p.insurancePlan}`
          )
          .join('\n')}`,
        `Recent Claims (${claims.length}):\n${claims
          .slice(0, 15)
          .map((c) => {
            const dxList = [c.primaryIcd10, c.secondaryIcd10, c.additionalIcd101, c.additionalIcd102]
              .filter(Boolean)
              .join(', ');
            const planSummary = (c.treatmentPlans || [])
              .map((tp) => `${tp.dsm5Code} (${tp.authorizedAppointments} visits: ${tp.modality})`)
              .join('; ');
            return `- ${c.claimNumber} | ${c.patientName} | Auth ${c.authNumber || 'None'} (${c.authorizedAppointments || 0} auth visits) | DSM-5: ${dxList || 'None'} | Plans: ${planSummary || 'None'} | Track ${c.rateTrack} | Status ${c.status} | Portal ${c.portalSyncStatus} | Billed $${c.totalBilled.toFixed(2)} / Payout $${c.estimatedPayout.toFixed(2)}`;
          })
          .join('\n')}`,
        `Recent Appointments (${appointments.length}):\n${appointments
          .slice(0, 15)
          .map(
            (a) =>
              `- ${a.appointmentDate} ${a.appointmentTime} | ${a.patientName} | CPT ${a.cptCode} | Status ${a.status} | Auth ${a.authNumber || 'Pending'}`
          )
          .join('\n')}`,
      ].join('\n\n');

      const result = await sendBillingChatMessage({
        history,
        message,
        mode,
        workspaceContext,
      });
      res.json(result);
    } catch (err: any) {
      console.error('Gemini chat error:', err);
      const status = typeof err?.status === 'number' && err.status >= 400 ? err.status : 500;
      res.status(status).json({
        error: err?.message || 'Failed to generate assistant response.',
      });
    }
  });

  // Microsoft Outlook / Graph OAuth (3P Popup Flow per oauth-integration skill)
  app.get('/api/outlook/status', requireAuth, (req: AuthRequest, res) => {
    const uid = req.user!.uid;
    const tokenInfo = outlookTokens.get(uid);
    const connected = Boolean(tokenInfo && tokenInfo.expiresAt > Date.now());
    const msConfig = getMicrosoftOAuthConfig();
    res.json({
      configured: msConfig.configured,
      connected,
      accountEmail: connected ? tokenInfo?.accountEmail : undefined,
      callbackUrl: `${getAppBaseUrl()}/auth/outlook/callback`,
    });
  });

  app.get('/api/outlook/auth-url', requireAuth, (req: AuthRequest, res) => {
    const { clientId, tenant, configured } = getMicrosoftOAuthConfig();
    if (!configured) {
      res.status(400).json({
        error: 'Microsoft Outlook OAuth is not configured yet. Add MICROSOFT_CLIENT_ID and MICROSOFT_CLIENT_SECRET in Settings > Secrets.',
        callbackUrl: `${getAppBaseUrl()}/auth/outlook/callback`,
      });
      return;
    }

    const redirectUri = `${getAppBaseUrl()}/auth/outlook/callback`;
    const scope = 'openid profile email User.Read Mail.Read';
    const state = crypto.randomBytes(24).toString('hex');
    outlookStates.set(state, {
      mode: 'connect',
      uid: req.user!.uid,
      redirectUri,
      scope,
      tenant,
      expiresAt: Date.now() + 10 * 60 * 1000,
    });

    const params = new URLSearchParams({
      client_id: clientId,
      response_type: 'code',
      redirect_uri: redirectUri,
      response_mode: 'query',
      scope,
      state,
    });

    res.json({
      url: `https://login.microsoftonline.com/${encodeURIComponent(tenant)}/oauth2/v2.0/authorize?${params.toString()}`,
    });
  });

  function decodeJwtPayload(jwt: string): Record<string, any> | null {
    try {
      const parts = jwt.split('.');
      if (parts.length !== 3) return null;
      return JSON.parse(decodeBase64Url(parts[1]).toString('utf8'));
    } catch {
      return null;
    }
  }

  function sendPopupError(res: express.Response, statusCode: number, message: string) {
    const safeMsg = JSON.stringify(message);
    res.status(statusCode).send(`<!doctype html><html><body><script>
      if (window.opener) {
        window.opener.postMessage({ type: 'MICROSOFT_SIGNIN_ERROR', error: ${safeMsg} }, '*');
        window.close();
      }
    </script><p>Microsoft sign-in could not be completed. You may close this window.</p></body></html>`);
  }

  const handleOutlookCallback = async (req: express.Request, res: express.Response) => {
    const oauthError = typeof req.query.error === 'string' ? req.query.error : '';
    const errorDesc = typeof req.query.error_description === 'string' ? req.query.error_description : '';
    if (oauthError || errorDesc) {
      const conciseError = errorDesc
        ? errorDesc.split('\r\n')[0].split('\n')[0].slice(0, 260)
        : `Microsoft authorization failed (${oauthError}).`;
      sendPopupError(res, 400, conciseError);
      return;
    }

    const code = typeof req.query.code === 'string' ? req.query.code : '';
    const state = typeof req.query.state === 'string' ? req.query.state : '';
    const stateEntry = state ? outlookStates.get(state) : undefined;
    if (!code || !stateEntry || stateEntry.expiresAt < Date.now()) {
      sendPopupError(res, 400, 'Invalid or expired Microsoft sign-in state. Please try again.');
      return;
    }
    outlookStates.delete(state);

    try {
      const { clientId, clientSecret, tenant: defaultTenant } = getMicrosoftOAuthConfig();
      const effectiveTenant = stateEntry.tenant || defaultTenant;
      const tokenRes = await fetch(
        `https://login.microsoftonline.com/${encodeURIComponent(effectiveTenant)}/oauth2/v2.0/token`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          body: new URLSearchParams({
            client_id: clientId,
            client_secret: clientSecret,
            code,
            redirect_uri: stateEntry.redirectUri,
            grant_type: 'authorization_code',
            scope: stateEntry.scope,
          }),
        }
      );

      if (!tokenRes.ok) {
        let tokenErrMsg = 'Microsoft token exchange failed. Check client secret and redirect URI.';
        try {
          const errBody = (await tokenRes.json()) as { error_description?: string };
          if (errBody?.error_description) {
            tokenErrMsg = errBody.error_description.split('\r\n')[0].split('\n')[0].slice(0, 260);
          }
        } catch {
          // ignore non-JSON body
        }
        sendPopupError(res, 502, tokenErrMsg);
        return;
      }

      const tokenData = (await tokenRes.json()) as {
        access_token?: string;
        id_token?: string;
        expires_in?: number;
      };
      let msId = '';
      let accountEmail = '';
      let displayName = '';

      // Read clinician identity directly from the OpenID Connect id_token (no Graph API scope needed for sign-in)
      if (tokenData.id_token) {
        const claims = decodeJwtPayload(tokenData.id_token);
        if (claims) {
          if (claims.aud && claims.aud !== clientId) {
            sendPopupError(res, 401, 'Microsoft ID token audience mismatch.');
            return;
          }
          msId = String(claims.oid || claims.sub || '');
          accountEmail = String(claims.email || claims.preferred_username || claims.upn || '');
          displayName = String(claims.name || accountEmail || 'Microsoft Clinician');
        }
      }

      // When connecting Outlook mailbox (Mail.Read / User.Read), also enrich from Graph /me if available
      if (stateEntry.mode === 'connect' && tokenData.access_token) {
        const meRes = await fetch('https://graph.microsoft.com/v1.0/me', {
          headers: { Authorization: `Bearer ${tokenData.access_token}` },
        });
        if (meRes.ok) {
          const me = (await meRes.json()) as any;
          msId = msId || String(me.id || '');
          accountEmail = String(me.mail || me.userPrincipalName || accountEmail);
          displayName = String(me.displayName || displayName || accountEmail || 'Microsoft Clinician');
        }
      }

      if (stateEntry.mode === 'signin') {
        const uid = `ms:${msId || crypto.createHash('sha256').update(accountEmail || crypto.randomUUID()).digest('hex').slice(0, 24)}`;

        const { sessionToken, user } = createMicrosoftSession({
          uid,
          email: accountEmail,
          name: displayName || accountEmail || 'Microsoft Clinician',
        });
        const exchangeCode = createMicrosoftExchangeCode(sessionToken, user);
        const safeCode = JSON.stringify(exchangeCode);

        res.send(`<!doctype html><html><body><script>
          if (window.opener) {
            window.opener.postMessage({ type: 'MICROSOFT_SIGNIN_CODE', exchangeCode: ${safeCode} }, '*');
            window.close();
          } else {
            window.location.href = '/';
          }
        </script><p>Microsoft sign-in complete. You may close this window.</p></body></html>`);
        return;
      }

      const targetUid = stateEntry.uid!;
      if (tokenData.access_token) {
        outlookTokens.set(targetUid, {
          accessToken: tokenData.access_token,
          expiresAt: Date.now() + (Number(tokenData.expires_in || 3600) - 60) * 1000,
          accountEmail,
          displayName,
        });
      }

      res.send(`<!doctype html><html><body><script>
        if (window.opener) {
          window.opener.postMessage({ type: 'OAUTH_AUTH_SUCCESS', provider: 'outlook' }, '*');
          window.close();
        } else {
          window.location.href = '/';
        }
      </script><p>Outlook connected. You may close this window.</p></body></html>`);
    } catch (err) {
      console.error('Microsoft OAuth callback error:', err);
      sendPopupError(res, 500, 'Failed to complete Microsoft authentication.');
    }
  };

  app.get(
    [
      '/auth/outlook/callback',
      '/auth/outlook/callback/',
      '/auth/microsoft/callback',
      '/auth/microsoft/callback/',
    ],
    handleOutlookCallback
  );

  app.get('/api/outlook/schedulevet', requireAuth, async (req: AuthRequest, res) => {
    const tokenInfo = outlookTokens.get(req.user!.uid);
    if (!tokenInfo || tokenInfo.expiresAt <= Date.now()) {
      res.status(401).json({ error: 'Outlook is not connected. Click Connect Outlook first.' });
      return;
    }

    try {
      const graphUrl =
        "https://graph.microsoft.com/v1.0/me/messages?$search=%22schedulevet%22&$top=12&$select=id,subject,from,receivedDateTime,bodyPreview,body,hasAttachments";
      const graphRes = await fetch(graphUrl, {
        headers: { Authorization: `Bearer ${tokenInfo.accessToken}` },
      });
      if (!graphRes.ok) {
        res.status(graphRes.status).json({ error: 'Failed to read Outlook messages.' });
        return;
      }
      const data = (await graphRes.json()) as { value?: any[] };
      const messages: GmailScheduleVetMessage[] = [];

      for (const m of data.value || []) {
        const bodyText = String(m.body?.content || m.bodyPreview || '')
          .replace(/<br\s*\/?>/gi, '\n')
          .replace(/<\/p>/gi, '\n')
          .replace(/<[^>]+>/g, ' ');
        const year = m.receivedDateTime ? new Date(m.receivedDateTime).getFullYear() : 2026;
        const entries = parseScheduleVetTextDeterministic(bodyText, year);

        let attachments: GmailAttachmentMeta[] = [];
        if (m.hasAttachments) {
          const attRes = await fetch(
            `https://graph.microsoft.com/v1.0/me/messages/${encodeURIComponent(m.id)}/attachments?$select=id,name,contentType,size`,
            { headers: { Authorization: `Bearer ${tokenInfo.accessToken}` } }
          );
          if (attRes.ok) {
            const attJson = (await attRes.json()) as { value?: any[] };
            attachments = (attJson.value || [])
              .filter((a) => String(a.name || '').toLowerCase().endsWith('.pdf'))
              .map((a) => ({
                filename: a.name,
                attachmentId: a.id,
                mimeType: a.contentType || 'application/pdf',
                size: Number(a.size || 0),
              }));
          }
        }

        messages.push({
          messageId: m.id,
          threadId: m.id,
          subject: m.subject || '(No Subject)',
          sender: m.from?.emailAddress?.address || '',
          receivedAt: m.receivedDateTime || new Date().toISOString(),
          snippet: m.bodyPreview || '',
          bodyText,
          entries,
          attachments,
          alreadyImported: hasEmailBeenSynced(m.id),
        });
      }

      res.json({ messages });
    } catch (err: any) {
      res.status(500).json({ error: err.message || 'Outlook sync error.' });
    }
  });

  // Stream an Outlook PDF attachment directly for in-app preview
  app.get('/api/outlook/messages/:messageId/attachments/:attachmentId', requireAuth, async (req: AuthRequest, res) => {
    const tokenInfo = outlookTokens.get(req.user!.uid);
    if (!tokenInfo || tokenInfo.expiresAt <= Date.now()) {
      res.status(401).json({ error: 'Outlook session expired. Please reconnect Outlook.' });
      return;
    }
    const { messageId, attachmentId } = req.params;
    const filename = typeof req.query.filename === 'string'
      ? req.query.filename.replace(/[^a-zA-Z0-9._ -]/g, '_')
      : 'referral.pdf';

    try {
      const attRes = await fetch(
        `https://graph.microsoft.com/v1.0/me/messages/${encodeURIComponent(messageId)}/attachments/${encodeURIComponent(attachmentId)}`,
        { headers: { Authorization: `Bearer ${tokenInfo.accessToken}` } }
      );
      if (!attRes.ok) {
        res.status(attRes.status).json({ error: 'Failed to download Outlook attachment.' });
        return;
      }
      const data = (await attRes.json()) as { contentBytes?: string };
      if (!data.contentBytes) {
        res.status(404).json({ error: 'Attachment content is empty.' });
        return;
      }
      const buffer = Buffer.from(data.contentBytes, 'base64');
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `inline; filename="${filename}"`);
      res.send(buffer);
    } catch (err: any) {
      res.status(500).json({ error: err.message || 'Failed to load Outlook attachment.' });
    }
  });

  // Extract TriWest Referral PDF from an Outlook attachment using Gemini AI
  app.post('/api/outlook/messages/:messageId/attachments/:attachmentId/extract', requireAuth, async (req: AuthRequest, res) => {
    const tokenInfo = outlookTokens.get(req.user!.uid);
    if (!tokenInfo || tokenInfo.expiresAt <= Date.now()) {
      res.status(401).json({ error: 'Outlook session expired. Please reconnect Outlook.' });
      return;
    }
    const { messageId, attachmentId } = req.params;
    const filename = typeof req.body?.filename === 'string' ? req.body.filename : 'referral.pdf';

    try {
      const attRes = await fetch(
        `https://graph.microsoft.com/v1.0/me/messages/${encodeURIComponent(messageId)}/attachments/${encodeURIComponent(attachmentId)}`,
        { headers: { Authorization: `Bearer ${tokenInfo.accessToken}` } }
      );
      if (!attRes.ok) {
        res.status(attRes.status).json({ error: 'Failed to download Outlook attachment.' });
        return;
      }
      const data = (await attRes.json()) as { contentBytes?: string };
      if (!data.contentBytes) {
        res.status(404).json({ error: 'Attachment content is empty.' });
        return;
      }
      const buffer = Buffer.from(data.contentBytes, 'base64');
      const saved = savePdfToUploads(buffer);
      const parsed = await parseTriWestReferralPdf(buffer, filename);

      const totalVisits = parsed.authorizedServices.reduce((sum, s) => {
        if (s.codeLow === '90785') return sum;
        return Math.max(sum, Number(s.qty || 0));
      }, 0) || 1;

      const patient = upsertPatient({
        fullName: parsed.beneficiaryName || filename.replace(/\.pdf$/i, ''),
        dob: parsed.dob,
        phone: parsed.phone,
        sponsorName: parsed.sponsorName,
        sponsorSsnLast4: parsed.sponsorSsnLast4,
        dodId: parsed.dodId,
        dbnId: parsed.dbnId,
        insurancePlan: parsed.insurancePlan || 'TRICARE West',
        groupNumber: parsed.dmisCode ? `DMIS ${parsed.dmisCode}` : '',
        primaryIcd10: parsed.primaryIcd10,
        primaryDxDesc: parsed.primaryDxDesc,
        clinicalNotes: parsed.clinicalNotes,
        referralPdfUrl: saved.url,
        referralFilename: filename,
      });

      const authorization = upsertAuthorization({
        patientId: patient.id,
        triwestRefNumber: parsed.triwestRefNumber,
        utn: parsed.utn,
        mtfOrderNumber: parsed.mtfOrderNumber,
        dmisCode: parsed.dmisCode,
        dmisName: parsed.dmisName,
        requestingProvider: parsed.requestingProvider,
        requestingNpi: parsed.requestingNpi,
        mtfPhone: parsed.mtfPhone,
        mtfFax: parsed.mtfFax,
        validFrom: parsed.validFrom,
        validTo: parsed.validTo,
        location: parsed.location,
        status: parsed.status || 'Approved',
        visitType: parsed.visitType || 'EVALUATE AND TREAT',
        authorizedServices: parsed.authorizedServices,
        visitsAuthorized: totalVisits,
        visitsUsed: 0,
        sourcePdfUrl: saved.url,
      });

      res.json({ parsed, patient, authorization, savedUrl: saved.url });
    } catch (err: any) {
      console.error('Outlook attachment extraction error:', err);
      res.status(500).json({ error: err.message || 'Failed to extract referral from Outlook attachment.' });
    }
  });

  // Google Voice Call / SMS Communication Logs
  app.get('/api/communications', requireAuth, (req, res) => {
    const patientId = req.query.patientId ? Number(req.query.patientId) : undefined;
    res.json(listCommunications(patientId && Number.isInteger(patientId) ? patientId : undefined));
  });

  app.post('/api/communications', requireAuth, (req, res) => {
    const body = req.body || {};
    const patientId = Number(body.patientId);
    if (!Number.isInteger(patientId) || !body.phoneNumber) {
      res.status(400).json({ error: 'Patient ID and phone number are required.' });
      return;
    }
    const log = recordCommunication({
      patientId,
      appointmentId: body.appointmentId ? Number(body.appointmentId) : null,
      channel: body.channel === 'voice_call' ? 'voice_call' : 'sms',
      phoneNumber: String(body.phoneNumber),
      voiceAccountEmail: typeof body.voiceAccountEmail === 'string' ? body.voiceAccountEmail.trim() : '',
      voiceAccountNumber: typeof body.voiceAccountNumber === 'string' ? body.voiceAccountNumber.trim() : '',
      messageBody: String(body.messageBody || ''),
      status: body.status || 'launched_gv',
    });
    res.status(201).json(log);
  });

  // Connected Google Voice Accounts (per signed-in SkyBill clinician account)
  app.get('/api/google-voice/accounts', requireAuth, (req: AuthRequest, res) => {
    res.json(listGoogleVoiceAccounts(req.user!.uid));
  });

  app.post('/api/google-voice/accounts', requireAuth, (req: AuthRequest, res) => {
    try {
      const body = req.body || {};
      const accountEmail = typeof body.accountEmail === 'string' ? body.accountEmail.trim() : '';
      if (!accountEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(accountEmail)) {
        res.status(400).json({ error: 'Enter a valid Google Voice account email address.' });
        return;
      }
      const saved = upsertGoogleVoiceAccount({
        ownerUid: req.user!.uid,
        accountEmail,
        accountLabel: typeof body.accountLabel === 'string' ? body.accountLabel : undefined,
        phoneNumber: typeof body.phoneNumber === 'string' ? body.phoneNumber : undefined,
        googleUid: typeof body.googleUid === 'string' ? body.googleUid : undefined,
        verifiedViaGoogle: Boolean(body.verifiedViaGoogle),
        setDefault: Boolean(body.setDefault),
      });
      res.status(201).json(saved);
    } catch (err: any) {
      res.status(400).json({ error: err?.message || 'Failed to connect Google Voice account.' });
    }
  });

  app.patch('/api/google-voice/accounts/:id/default', requireAuth, (req: AuthRequest, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'Invalid Google Voice account ID.' });
      return;
    }
    const updated = setDefaultGoogleVoiceAccount(id, req.user!.uid);
    if (!updated) {
      res.status(404).json({ error: 'Connected Google Voice account not found.' });
      return;
    }
    res.json(updated);
  });

  app.delete('/api/google-voice/accounts/:id', requireAuth, (req: AuthRequest, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'Invalid Google Voice account ID.' });
      return;
    }
    const deleted = deleteGoogleVoiceAccount(id, req.user!.uid);
    if (!deleted) {
      res.status(404).json({ error: 'Connected Google Voice account not found.' });
      return;
    }
    res.json({ deleted: true });
  });

  // Multer error handler
  app.use((err: any, _req: express.Request, res: express.Response, next: express.NextFunction) => {
    if (err instanceof multer.MulterError || err?.message === 'Only PDF files are accepted.') {
      res.status(400).json({ error: err.message });
      return;
    }
    next(err);
  });

  // Frontend serving (Vite middleware in dev, dist in prod)
  if (process.env.NODE_ENV === 'production') {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`SkyBill server listening on http://0.0.0.0:${PORT}`);
  });
}

createApp().catch((err) => {
  console.error('Failed to start SkyBill server:', err);
  process.exit(1);
});
