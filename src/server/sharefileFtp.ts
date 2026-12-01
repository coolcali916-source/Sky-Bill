import { Readable } from 'stream';
import { Client } from 'basic-ftp';

const DEFAULT_SHAREFILE_HOST = 'pgmbilling.sharefileftp.com';
const DEFAULT_SHAREFILE_PORT = 990;
const PRIMARY_USERNAME = 'pgmbilling/psychologistdr.jasonsmith@outlook.com';
const ALTERNATE_USERNAME = 'u56f28bf6f';

const SHAREFILE_HOST_RE = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.sharefileftp\.com$/i;

export interface ShareFileConfigStatus {
  host: string;
  port: number;
  security: string;
  defaultUsername: string;
  primaryUsername: string;
  alternateUsername: string;
  defaultFolder: string;
  passwordConfiguredInSecrets: boolean;
}

export interface ShareFileFolderItem {
  name: string;
  path: string;
  isDirectory: boolean;
  size: number;
  modifiedAt: string;
}

export interface ShareFileUploadResult {
  host: string;
  port: number;
  remoteFolder: string;
  filename: string;
  remotePath: string;
  bytesUploaded: number;
  uploadedAt: string;
  usernameUsed: string;
}

export function resolveShareFileHost(): string {
  const configured = (process.env.SHAREFILE_FTP_HOST || DEFAULT_SHAREFILE_HOST).trim();
  if (!SHAREFILE_HOST_RE.test(configured)) {
    return DEFAULT_SHAREFILE_HOST;
  }
  return configured.toLowerCase();
}

export function sanitizeRemoteFolder(input?: string): string {
  const raw = String(input || '/').replace(/[\r\n\0]/g, '').trim();
  if (!raw || raw === '/') return '/';
  const segments = raw
    .replace(/\\/g, '/')
    .split('/')
    .map((s) => s.trim())
    .filter(Boolean);
  for (const seg of segments) {
    if (seg === '.' || seg === '..') {
      throw new Error('Invalid ShareFile folder path.');
    }
  }
  return '/' + segments.join('/');
}

export function sanitizeRemoteFilename(input: string): string {
  const cleaned = String(input || 'Superbill.pdf')
    .replace(/[\r\n\0/\\]/g, '_')
    .replace(/[^a-zA-Z0-9._-]/g, '_')
    .replace(/_+/g, '_')
    .slice(0, 116);
  const withExt = cleaned.toLowerCase().endsWith('.pdf') ? cleaned : `${cleaned}.pdf`;
  return withExt.replace(/^\.+/, '') || 'Superbill.pdf';
}

export function getShareFileConfigStatus(overrides?: {
  savedUsername?: string;
  savedFolder?: string;
}): ShareFileConfigStatus {
  const host = resolveShareFileHost();
  const envUser = (process.env.SHAREFILE_FTP_USERNAME || '').trim();
  const defaultUsername = overrides?.savedUsername?.trim() || envUser || ALTERNATE_USERNAME;
  let defaultFolder = '/';
  try {
    defaultFolder = sanitizeRemoteFolder(
      overrides?.savedFolder || process.env.SHAREFILE_FTP_FOLDER || '/'
    );
  } catch {
    defaultFolder = '/';
  }
  return {
    host,
    port: DEFAULT_SHAREFILE_PORT,
    security: 'Implicit SSL/TLS (Port 990)',
    defaultUsername,
    primaryUsername: PRIMARY_USERNAME,
    alternateUsername: ALTERNATE_USERNAME,
    defaultFolder,
    passwordConfiguredInSecrets: Boolean((process.env.SHAREFILE_FTP_PASSWORD || '').trim()),
  };
}

function resolveCredentials(input?: { username?: string; password?: string }): {
  host: string;
  port: number;
  usernamesToTry: string[];
  password: string;
} {
  const host = resolveShareFileHost();
  const password = (process.env.SHAREFILE_FTP_PASSWORD || '').trim() || (input?.password || '').trim();
  if (!password) {
    throw new Error(
      'ShareFile FTP password is required. Add SHAREFILE_FTP_PASSWORD in Settings > Secrets, or enter your ShareFile password for this session.'
    );
  }

  const preferred =
    (input?.username || '').trim() ||
    (process.env.SHAREFILE_FTP_USERNAME || '').trim() ||
    ALTERNATE_USERNAME;

  const fallback = preferred === ALTERNATE_USERNAME ? PRIMARY_USERNAME : ALTERNATE_USERNAME;
  const usernamesToTry = Array.from(new Set([preferred, fallback].filter(Boolean)));

  return { host, port: DEFAULT_SHAREFILE_PORT, usernamesToTry, password };
}

async function withShareFileClient<T>(
  opts: { username?: string; password?: string },
  fn: (client: Client, usernameUsed: string, host: string, port: number) => Promise<T>
): Promise<T> {
  const { host, port, usernamesToTry, password } = resolveCredentials(opts);
  let lastError: unknown = null;

  for (let i = 0; i < usernamesToTry.length; i++) {
    const user = usernamesToTry[i];
    const client = new Client(20000);
    try {
      await client.access({
        host,
        port,
        user,
        password,
        secure: 'implicit',
        secureOptions: {
          minVersion: 'TLSv1.2',
          rejectUnauthorized: true,
          servername: host,
        },
      });
      return await fn(client, user, host, port);
    } catch (err: any) {
      lastError = err;
      const msg = String(err?.message || '');
      const isAuthFailure = err?.code === 530 || /\b530\b/.test(msg) || /login|auth|user/i.test(msg);
      if (isAuthFailure && i < usernamesToTry.length - 1) {
        continue;
      }
      throw err;
    } finally {
      client.close();
    }
  }

  throw lastError instanceof Error ? lastError : new Error('Failed to connect to ShareFile FTPS.');
}

export async function testShareFileConnection(opts: {
  username?: string;
  password?: string;
  folder?: string;
}): Promise<{
  connected: boolean;
  host: string;
  port: number;
  security: string;
  usernameUsed: string;
  currentFolder: string;
  items: ShareFileFolderItem[];
  checkedAt: string;
}> {
  const remoteFolder = sanitizeRemoteFolder(opts.folder || '/');

  return withShareFileClient(opts, async (client, usernameUsed, host, port) => {
    if (remoteFolder !== '/') {
      await client.cd(remoteFolder);
    }
    const entries = await client.list();
    const basePrefix = remoteFolder === '/' ? '' : remoteFolder;
    const items: ShareFileFolderItem[] = entries
      .filter((e) => e.name && e.name !== '.' && e.name !== '..')
      .map((e) => ({
        name: e.name,
        path: `${basePrefix}/${e.name}`,
        isDirectory: e.isDirectory,
        size: Number(e.size || 0),
        modifiedAt: e.rawModifiedAt || '',
      }))
      .sort((a, b) => Number(b.isDirectory) - Number(a.isDirectory) || a.name.localeCompare(b.name));

    return {
      connected: true,
      host,
      port,
      security: 'Implicit SSL/TLS (Port 990)',
      usernameUsed,
      currentFolder: remoteFolder,
      items,
      checkedAt: new Date().toISOString(),
    };
  });
}

export async function uploadPdfToShareFile(opts: {
  pdfBytes: Uint8Array;
  filename: string;
  remoteFolder?: string;
  username?: string;
  password?: string;
}): Promise<ShareFileUploadResult> {
  const remoteFolder = sanitizeRemoteFolder(opts.remoteFolder || '/');
  const safeFilename = sanitizeRemoteFilename(opts.filename);
  const buffer = Buffer.from(opts.pdfBytes);

  return withShareFileClient(opts, async (client, usernameUsed, host, port) => {
    if (remoteFolder !== '/') {
      try {
        await client.cd(remoteFolder);
      } catch {
        await client.ensureDir(remoteFolder);
      }
    }
    const stream = Readable.from(buffer);
    await client.uploadFrom(stream, safeFilename);
    const remotePath = remoteFolder === '/' ? `/${safeFilename}` : `${remoteFolder}/${safeFilename}`;

    return {
      host,
      port,
      remoteFolder,
      filename: safeFilename,
      remotePath,
      bytesUploaded: buffer.length,
      uploadedAt: new Date().toISOString(),
      usernameUsed,
    };
  });
}
