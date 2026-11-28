import React, { useEffect, useState } from 'react';
import { Download, ExternalLink, Printer, X } from 'lucide-react';
import { apiFetchBlobUrl } from '../lib/api.ts';

interface PdfPreviewModalProps {
  title: string;
  subtitle?: string;
  sourceUrl: string;
  requiresAuth?: boolean;
  downloadFilename?: string;
  onClose: () => void;
}

export function PdfPreviewModal({
  title,
  subtitle,
  sourceUrl,
  requiresAuth = false,
  downloadFilename = 'document.pdf',
  onClose,
}: PdfPreviewModalProps) {
  const [viewerUrl, setViewerUrl] = useState<string | null>(requiresAuth ? null : sourceUrl);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(requiresAuth);

  useEffect(() => {
    let createdBlob: string | null = null;
    if (!requiresAuth) {
      setViewerUrl(sourceUrl);
      setLoading(false);
      return;
    }

    setLoading(true);
    setError(null);
    apiFetchBlobUrl(sourceUrl)
      .then((blobUrl) => {
        createdBlob = blobUrl;
        setViewerUrl(blobUrl);
      })
      .catch((err) => {
        setError(err instanceof Error ? err.message : 'Unable to load PDF preview.');
      })
      .finally(() => setLoading(false));

    return () => {
      if (createdBlob) URL.revokeObjectURL(createdBlob);
    };
  }, [sourceUrl, requiresAuth]);

  const handlePrint = () => {
    const iframe = document.getElementById('skybill-pdf-iframe') as HTMLIFrameElement | null;
    if (iframe?.contentWindow) {
      iframe.contentWindow.focus();
      iframe.contentWindow.print();
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-label={title}
    >
      <div className="bg-white border border-slate-200 rounded-lg w-full max-w-5xl h-[88vh] flex flex-col overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between gap-4">
          <div className="min-w-0">
            <h3 className="font-display text-sm font-semibold text-slate-900 truncate">{title}</h3>
            {subtitle && <p className="text-xs text-slate-500 truncate mt-0.5">{subtitle}</p>}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {viewerUrl && (
              <>
                <button
                  type="button"
                  onClick={handlePrint}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded hover:bg-slate-50 transition-colors whitespace-nowrap"
                >
                  <Printer className="w-3.5 h-3.5" />
                  Print
                </button>
                <a
                  href={viewerUrl}
                  download={downloadFilename}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-[#0369A1] rounded hover:bg-[#075985] transition-colors whitespace-nowrap"
                >
                  <Download className="w-3.5 h-3.5" />
                  Download PDF
                </a>
                <a
                  href={viewerUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded hover:bg-slate-50 transition-colors whitespace-nowrap"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  Open Tab
                </a>
              </>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Close PDF preview"
              className="p-1.5 text-slate-500 hover:text-slate-900 rounded hover:bg-slate-100 transition-colors"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="flex-1 bg-slate-100 relative">
          {loading && (
            <div className="absolute inset-0 flex items-center justify-center text-sm text-slate-600">
              Loading PDF document...
            </div>
          )}
          {error && (
            <div className="p-8 text-center">
              <p className="text-sm text-red-700 mb-2">{error}</p>
            </div>
          )}
          {viewerUrl && !loading && !error && (
            <iframe
              id="skybill-pdf-iframe"
              src={viewerUrl}
              title={title}
              className="w-full h-full border-0"
            />
          )}
        </div>
      </div>
    </div>
  );
}
