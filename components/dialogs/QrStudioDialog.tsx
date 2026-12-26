'use client';

import { useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import QRCode from 'qrcode';
import {
  Check,
  Contact,
  Download,
  FileCode2,
  Link2,
  Stamp,
  Type,
  Wifi,
  X,
} from 'lucide-react';
import { triggerBlobDownload } from '@/lib/exif';

type QrTemplate = 'url' | 'wifi' | 'vcard' | 'text';
type ErrorLevel = 'L' | 'M' | 'Q' | 'H';

interface QrStudioDialogProps {
  open: boolean;
  onClose: () => void;
  canStampOnActiveDocument: boolean;
  activeDocumentLabel?: string;
  onStampOnDocument: (payload: {
    dataUrl: string;
    label: string;
    size: number;
  }) => void;
}

const FG_PRESETS = ['#14171F', '#2F6BFF', '#1E3A8A', '#065F46', '#7F1D1D'];

function escapeWifi(val: string): string {
  return val.replace(/([\\;,:"])/g, '\\$1');
}

export function QrStudioDialog({
  open,
  onClose,
  canStampOnActiveDocument,
  activeDocumentLabel,
  onStampOnDocument,
}: QrStudioDialogProps) {
  const [template, setTemplate] = useState<QrTemplate>('url');

  // Template fields
  const [urlText, setUrlText] = useState('https://');
  const [plainText, setPlainText] = useState('');
  const [wifiSsid, setWifiSsid] = useState('');
  const [wifiPassword, setWifiPassword] = useState('');
  const [wifiSecurity, setWifiSecurity] = useState<'WPA' | 'WEP' | 'nopass'>(
    'WPA'
  );
  const [wifiHidden, setWifiHidden] = useState(false);

  const [vName, setVName] = useState('');
  const [vPhone, setVPhone] = useState('');
  const [vEmail, setVEmail] = useState('');
  const [vOrg, setVOrg] = useState('');

  // Styling
  const [fgColor, setFgColor] = useState('#14171F');
  const [bgTransparent, setBgTransparent] = useState(false);
  const [bgColor, setBgColor] = useState('#FFFFFF');
  const [errorLevel, setErrorLevel] = useState<ErrorLevel>('M');
  const [exportSize, setExportSize] = useState<256 | 512 | 1024>(512);

  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [copiedSvg, setCopiedSvg] = useState(false);

  const encodedPayload = useMemo(() => {
    if (template === 'url') {
      const trimmed = urlText.trim();
      return trimmed && trimmed !== 'https://' ? trimmed : '';
    }
    if (template === 'text') {
      return plainText.trim();
    }
    if (template === 'wifi') {
      if (!wifiSsid.trim()) return '';
      const passPart =
        wifiSecurity === 'nopass' ? '' : `P:${escapeWifi(wifiPassword)};`;
      const hiddenPart = wifiHidden ? 'H:true;' : '';
      return `WIFI:T:${wifiSecurity};S:${escapeWifi(wifiSsid.trim())};${passPart}${hiddenPart};`;
    }
    // vCard
    if (!vName.trim() && !vPhone.trim() && !vEmail.trim()) return '';
    const lines = ['BEGIN:VCARD', 'VERSION:3.0'];
    if (vName.trim()) lines.push(`FN:${vName.trim()}`);
    if (vOrg.trim()) lines.push(`ORG:${vOrg.trim()}`);
    if (vPhone.trim()) lines.push(`TEL:${vPhone.trim()}`);
    if (vEmail.trim()) lines.push(`EMAIL:${vEmail.trim()}`);
    lines.push('END:VCARD');
    return lines.join('\n');
  }, [
    template,
    urlText,
    plainText,
    wifiSsid,
    wifiPassword,
    wifiSecurity,
    wifiHidden,
    vName,
    vOrg,
    vPhone,
    vEmail,
  ]);

  useEffect(() => {
    if (!open) return;
    if (!encodedPayload) {
      const t = window.setTimeout(() => setPreviewUrl(null), 0);
      return () => window.clearTimeout(t);
    }

    let cancelled = false;
    QRCode.toDataURL(encodedPayload, {
      errorCorrectionLevel: errorLevel,
      margin: 2,
      width: exportSize,
      color: {
        dark: fgColor,
        light: bgTransparent ? '#00000000' : bgColor,
      },
    })
      .then((url) => {
        if (!cancelled) setPreviewUrl(url);
      })
      .catch(() => {
        if (!cancelled) setPreviewUrl(null);
      });

    return () => {
      cancelled = true;
    };
  }, [open, encodedPayload, errorLevel, exportSize, fgColor, bgColor, bgTransparent]);

  const handleDownloadPng = () => {
    if (!previewUrl) return;
    const link = document.createElement('a');
    link.href = previewUrl;
    link.download = 'folio-qr.png';
    document.body.appendChild(link);
    link.click();
    link.remove();
  };

  const handleDownloadSvg = async () => {
    if (!encodedPayload) return;
    const svg = await QRCode.toString(encodedPayload, {
      type: 'svg',
      errorCorrectionLevel: errorLevel,
      margin: 2,
      width: exportSize,
      color: {
        dark: fgColor,
        light: bgTransparent ? '#00000000' : bgColor,
      },
    });
    const blob = new Blob([svg], { type: 'image/svg+xml;charset=utf-8' });
    triggerBlobDownload(blob, 'folio-qr.svg');
    setCopiedSvg(true);
    window.setTimeout(() => setCopiedSvg(false), 1400);
  };

  const handleStamp = () => {
    if (!previewUrl) return;
    onStampOnDocument({
      dataUrl: previewUrl,
      label: 'QR Code',
      size: exportSize,
    });
    onClose();
  };

  return (
    <AnimatePresence>
      {open && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="QR Code Studio"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
          onClick={onClose}
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.97, y: 4 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.97, y: 4 }}
            transition={{ duration: 0.15, ease: [0.16, 1, 0.3, 1] }}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-[660px] rounded-[10px] border border-[var(--border)] bg-[var(--surface-elevated)]"
            style={{ boxShadow: 'var(--shadow-dialog)' }}
          >
            {/* Header */}
            <div className="flex items-center justify-between border-b border-[var(--border)] px-5 py-3.5">
              <div>
                <h2 className="text-[14px] font-medium text-[var(--text)]">
                  QR Code Studio
                </h2>
                <p className="text-[11px] text-[var(--text-subtle)]">
                  Generated locally in your browser with zero external requests
                </p>
              </div>
              <button
                type="button"
                aria-label="Close"
                onClick={onClose}
                className="flex h-7 w-7 items-center justify-center rounded-[6px] text-[var(--text-muted)] hover:bg-[var(--surface-hover)] hover:text-[var(--text)]"
              >
                <X size={16} strokeWidth={1.6} />
              </button>
            </div>

            {/* Body */}
            <div className="grid grid-cols-1 gap-5 p-5 sm:grid-cols-[1fr_210px]">
              {/* Left form */}
              <div className="space-y-4">
                {/* Template selector */}
                <div className="grid grid-cols-4 gap-1 rounded-[6px] border border-[var(--border)] bg-[var(--surface-subtle)] p-1">
                  {(
                    [
                      { id: 'url', label: 'Link', icon: Link2 },
                      { id: 'wifi', label: 'Wi-Fi', icon: Wifi },
                      { id: 'vcard', label: 'Contact', icon: Contact },
                      { id: 'text', label: 'Text', icon: Type },
                    ] as const
                  ).map((item) => {
                    const Icon = item.icon;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => setTemplate(item.id)}
                        className={`flex h-7 items-center justify-center gap-1 rounded-[5px] text-[12px] font-medium transition-colors ${
                          template === item.id
                            ? 'bg-[var(--surface)] text-[var(--text)] shadow-xs'
                            : 'text-[var(--text-muted)] hover:text-[var(--text)]'
                        }`}
                      >
                        <Icon size={12} strokeWidth={1.6} />
                        <span>{item.label}</span>
                      </button>
                    );
                  })}
                </div>

                {/* Dynamic fields */}
                {template === 'url' && (
                  <div className="space-y-1.5">
                    <label className="text-[12px] font-medium text-[var(--text-muted)]">
                      Destination URL
                    </label>
                    <input
                      type="url"
                      autoFocus
                      value={urlText}
                      onChange={(e) => setUrlText(e.target.value)}
                      placeholder="https://example.com"
                      className="h-9 w-full rounded-[6px] border border-[var(--border)] bg-[var(--surface-subtle)] px-3 text-[13px] text-[var(--text)] outline-none focus:border-[var(--accent)]"
                    />
                  </div>
                )}

                {template === 'text' && (
                  <div className="space-y-1.5">
                    <label className="text-[12px] font-medium text-[var(--text-muted)]">
                      Plain text content
                    </label>
                    <textarea
                      rows={3}
                      autoFocus
                      value={plainText}
                      onChange={(e) => setPlainText(e.target.value)}
                      placeholder="Enter any text, note, or serial code…"
                      className="w-full resize-none rounded-[6px] border border-[var(--border)] bg-[var(--surface-subtle)] p-2.5 text-[13px] text-[var(--text)] outline-none focus:border-[var(--accent)]"
                    />
                  </div>
                )}

                {template === 'wifi' && (
                  <div className="space-y-2.5">
                    <div className="grid grid-cols-2 gap-2">
                      <input
                        type="text"
                        placeholder="Network name (SSID)"
                        value={wifiSsid}
                        onChange={(e) => setWifiSsid(e.target.value)}
                        className="h-8 rounded-[6px] border border-[var(--border)] bg-[var(--surface-subtle)] px-2.5 text-[12px] text-[var(--text)] outline-none focus:border-[var(--accent)]"
                      />
                      <select
                        value={wifiSecurity}
                        onChange={(e) =>
                          setWifiSecurity(
                            e.target.value as 'WPA' | 'WEP' | 'nopass'
                          )
                        }
                        className="h-8 rounded-[6px] border border-[var(--border)] bg-[var(--surface-subtle)] px-2 text-[12px] text-[var(--text)] outline-none focus:border-[var(--accent)]"
                      >
                        <option value="WPA">WPA / WPA2</option>
                        <option value="WEP">WEP</option>
                        <option value="nopass">Open (no password)</option>
                      </select>
                    </div>
                    {wifiSecurity !== 'nopass' && (
                      <input
                        type="text"
                        placeholder="Wi-Fi password"
                        value={wifiPassword}
                        onChange={(e) => setWifiPassword(e.target.value)}
                        className="h-8 w-full rounded-[6px] border border-[var(--border)] bg-[var(--surface-subtle)] px-2.5 text-[12px] text-[var(--text)] outline-none focus:border-[var(--accent)]"
                      />
                    )}
                    <label className="flex cursor-pointer items-center gap-2 text-[12px] text-[var(--text-muted)]">
                      <input
                        type="checkbox"
                        checked={wifiHidden}
                        onChange={(e) => setWifiHidden(e.target.checked)}
                        className="h-3.5 w-3.5 rounded accent-[#2F6BFF]"
                      />
                      <span>Hidden SSID</span>
                    </label>
                  </div>
                )}

                {template === 'vcard' && (
                  <div className="grid grid-cols-2 gap-2">
                    <input
                      type="text"
                      placeholder="Full name"
                      value={vName}
                      onChange={(e) => setVName(e.target.value)}
                      className="h-8 rounded-[6px] border border-[var(--border)] bg-[var(--surface-subtle)] px-2.5 text-[12px] text-[var(--text)] outline-none focus:border-[var(--accent)]"
                    />
                    <input
                      type="text"
                      placeholder="Organization"
                      value={vOrg}
                      onChange={(e) => setVOrg(e.target.value)}
                      className="h-8 rounded-[6px] border border-[var(--border)] bg-[var(--surface-subtle)] px-2.5 text-[12px] text-[var(--text)] outline-none focus:border-[var(--accent)]"
                    />
                    <input
                      type="tel"
                      placeholder="Phone number"
                      value={vPhone}
                      onChange={(e) => setVPhone(e.target.value)}
                      className="h-8 rounded-[6px] border border-[var(--border)] bg-[var(--surface-subtle)] px-2.5 text-[12px] text-[var(--text)] outline-none focus:border-[var(--accent)]"
                    />
                    <input
                      type="email"
                      placeholder="Email address"
                      value={vEmail}
                      onChange={(e) => setVEmail(e.target.value)}
                      className="h-8 rounded-[6px] border border-[var(--border)] bg-[var(--surface-subtle)] px-2.5 text-[12px] text-[var(--text)] outline-none focus:border-[var(--accent)]"
                    />
                  </div>
                )}

                {/* Appearance options */}
                <div className="space-y-3 border-t border-[var(--border)] pt-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[12px] font-medium text-[var(--text-muted)]">
                      Ink color
                    </span>
                    <div className="flex items-center gap-1.5">
                      {FG_PRESETS.map((c) => (
                        <button
                          key={c}
                          type="button"
                          onClick={() => setFgColor(c)}
                          aria-label={`Set QR color ${c}`}
                          className={`h-5 w-5 rounded-[4px] border ${
                            fgColor === c
                              ? 'border-[var(--accent)] ring-2 ring-[var(--accent-ring)]'
                              : 'border-[var(--border-strong)]'
                          }`}
                          style={{ backgroundColor: c }}
                        />
                      ))}
                      <input
                        type="color"
                        value={fgColor}
                        onChange={(e) => setFgColor(e.target.value)}
                        aria-label="Custom QR ink color"
                        className="h-5 w-6 cursor-pointer rounded border border-[var(--border)] bg-transparent"
                      />
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[12px] font-medium text-[var(--text-muted)]">
                      Background
                    </span>
                    <div className="flex items-center gap-2">
                      <label className="flex cursor-pointer items-center gap-1.5 text-[12px] text-[var(--text-muted)]">
                        <input
                          type="checkbox"
                          checked={bgTransparent}
                          onChange={(e) => setBgTransparent(e.target.checked)}
                          className="h-3.5 w-3.5 rounded accent-[#2F6BFF]"
                        />
                        <span>Transparent</span>
                      </label>
                      {!bgTransparent && (
                        <input
                          type="color"
                          value={bgColor}
                          onChange={(e) => setBgColor(e.target.value)}
                          aria-label="QR background color"
                          className="h-5 w-6 cursor-pointer rounded border border-[var(--border)] bg-transparent"
                        />
                      )}
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <div className="space-y-1">
                      <span className="text-[11px] text-[var(--text-subtle)]">
                        Error correction
                      </span>
                      <div className="grid grid-cols-4 gap-1">
                        {(['L', 'M', 'Q', 'H'] as ErrorLevel[]).map((lvl) => (
                          <button
                            key={lvl}
                            type="button"
                            onClick={() => setErrorLevel(lvl)}
                            className={`h-7 rounded-[5px] border text-[11px] font-medium ${
                              errorLevel === lvl
                                ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
                                : 'border-[var(--border)] bg-[var(--surface-subtle)] text-[var(--text-muted)] hover:text-[var(--text)]'
                            }`}
                          >
                            {lvl}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="space-y-1">
                      <span className="text-[11px] text-[var(--text-subtle)]">
                        Resolution
                      </span>
                      <div className="grid grid-cols-3 gap-1">
                        {([256, 512, 1024] as const).map((sz) => (
                          <button
                            key={sz}
                            type="button"
                            onClick={() => setExportSize(sz)}
                            className={`h-7 rounded-[5px] border text-[11px] font-medium tabular-nums ${
                              exportSize === sz
                                ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
                                : 'border-[var(--border)] bg-[var(--surface-subtle)] text-[var(--text-muted)] hover:text-[var(--text)]'
                            }`}
                          >
                            {sz}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>
                </div>
              </div>

              {/* Right live preview */}
              <div className="flex flex-col items-center justify-between gap-3 rounded-[8px] border border-[var(--border)] bg-[var(--surface-subtle)] p-4">
                <div
                  className="flex h-[176px] w-[176px] items-center justify-center overflow-hidden rounded-[6px] border border-[var(--border)] bg-white"
                  style={
                    bgTransparent
                      ? {
                          backgroundImage:
                            'repeating-conic-gradient(#e5e7eb 0% 25%, #ffffff 0% 50%)',
                          backgroundSize: '14px 14px',
                        }
                      : undefined
                  }
                >
                  {previewUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={previewUrl}
                      alt="Generated QR code preview"
                      className="h-full w-full object-contain"
                    />
                  ) : (
                    <span className="px-4 text-center text-[12px] text-[#9CA3AF]">
                      Enter details to generate QR
                    </span>
                  )}
                </div>

                <div className="flex w-full flex-col gap-1.5">
                  <button
                    type="button"
                    disabled={!previewUrl}
                    onClick={handleDownloadPng}
                    className="flex h-8 w-full items-center justify-center gap-1.5 rounded-[6px] border border-[var(--border)] bg-[var(--surface)] text-[12px] font-medium text-[var(--text)] hover:bg-[var(--surface-hover)] disabled:pointer-events-none disabled:opacity-40"
                  >
                    <Download size={13} strokeWidth={1.6} />
                    <span>Download PNG</span>
                  </button>
                  <button
                    type="button"
                    disabled={!previewUrl}
                    onClick={() => void handleDownloadSvg()}
                    className="flex h-8 w-full items-center justify-center gap-1.5 rounded-[6px] border border-[var(--border)] bg-[var(--surface)] text-[12px] font-medium text-[var(--text)] hover:bg-[var(--surface-hover)] disabled:pointer-events-none disabled:opacity-40"
                  >
                    {copiedSvg ? (
                      <Check size={13} strokeWidth={1.7} />
                    ) : (
                      <FileCode2 size={13} strokeWidth={1.6} />
                    )}
                    <span>{copiedSvg ? 'Saved SVG' : 'Download SVG'}</span>
                  </button>
                </div>
              </div>
            </div>

            {/* Footer */}
            <div className="flex items-center justify-between border-t border-[var(--border)] px-5 py-3">
              <span className="text-[11px] text-[var(--text-subtle)]">
                {canStampOnActiveDocument
                  ? `Ready to stamp onto ${activeDocumentLabel || 'open file'}`
                  : 'Open a PDF or image to stamp QR codes directly onto it'}
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={onClose}
                  className="h-8 rounded-[6px] border border-[var(--border)] px-3 text-[12px] font-medium text-[var(--text)] hover:bg-[var(--surface-hover)]"
                >
                  Close
                </button>
                {canStampOnActiveDocument && (
                  <button
                    type="button"
                    disabled={!previewUrl}
                    onClick={handleStamp}
                    className="flex h-8 items-center gap-1.5 rounded-[6px] bg-[var(--accent)] px-3.5 text-[12px] font-medium text-white transition-colors hover:bg-[var(--accent-hover)] disabled:pointer-events-none disabled:opacity-40"
                  >
                    <Stamp size={13} strokeWidth={1.7} />
                    <span>Stamp on document</span>
                  </button>
                )}
              </div>
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
