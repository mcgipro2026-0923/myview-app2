import { useEffect, useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import {
  Check,
  Copy,
  Download,
  Edit2,
  ExternalLink,
  Laptop,
  Smartphone,
  Tablet,
  Wifi,
  WifiOff,
} from 'lucide-react';
import type { DiscoveredDevice } from '../types/myview';
import { PWAInstallButton } from './PWAInstallButton';

interface DeviceSidebarProps {
  connected: boolean;
  pin: string;
  deviceName: string;
  onChangeDeviceName: (name: string) => void;
  devices: DiscoveredDevice[];
  activePeerId: string | null;
  inviteOrigin: string;
  onChangeInviteOrigin: (origin: string) => void;
  onConnectByPin: (pin: string) => void;
  onWatchByPin: (pin: string) => void;
  onSelectDevice: (deviceId: string) => void;
  onWatchDevice: (deviceId: string) => void;
}

function formatPin(pin: string): string {
  if (pin.length !== 6) return pin || '------';
  return `${pin.slice(0, 3)} ${pin.slice(3, 6)}`;
}

function DeviceIcon({ type }: { type: DiscoveredDevice['deviceType'] }) {
  if (type === 'mobile') return <Smartphone className="h-4 w-4 text-slate-500 shrink-0" />;
  if (type === 'tablet') return <Tablet className="h-4 w-4 text-slate-500 shrink-0" />;
  return <Laptop className="h-4 w-4 text-slate-500 shrink-0" />;
}

export function DeviceSidebar({
  connected,
  pin,
  deviceName,
  onChangeDeviceName,
  devices,
  activePeerId,
  inviteOrigin,
  onChangeInviteOrigin,
  onConnectByPin,
  onWatchByPin,
  onSelectDevice,
  onWatchDevice,
}: DeviceSidebarProps) {
  const [editingName, setEditingName] = useState(false);
  const [draftName, setDraftName] = useState(deviceName);
  const [copiedPin, setCopiedPin] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const [targetPinInput, setTargetPinInput] = useState('');
  const [downloadingZip, setDownloadingZip] = useState(false);
  const [zipError, setZipError] = useState<string | null>(null);
  const [lanUrls, setLanUrls] = useState<string[]>([]);

  const currentOrigin = typeof window !== 'undefined' ? window.location.origin : '';
  const isAiStudioDevHost =
    typeof window !== 'undefined' && window.location.hostname.startsWith('ais-dev-');
  const sharedAppOrigin =
    isAiStudioDevHost && typeof window !== 'undefined'
      ? `${window.location.protocol}//${window.location.hostname.replace(/^ais-dev-/, 'ais-pre-')}`
      : '';

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const host = window.location.hostname;
    if (host !== 'localhost' && host !== '127.0.0.1') return;

    fetch('/api/network-info')
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (data && Array.isArray(data.lanIps) && data.lanIps.length > 0) {
          const proto = window.location.protocol;
          const port = data.port || window.location.port || 3000;
          const urls = (data.lanIps as string[]).map((ip) => `${proto}//${ip}:${port}`);
          setLanUrls(urls);
          onChangeInviteOrigin(urls[0]);
        }
      })
      .catch(() => {});
  }, [onChangeInviteOrigin]);

  const effectiveOrigin = inviteOrigin || currentOrigin;
  const joinUrl =
    effectiveOrigin && pin ? `${effectiveOrigin.replace(/\/$/, '')}/watch/${pin}` : '';

  const handleSaveName = () => {
    const trimmed = draftName.trim();
    if (trimmed) {
      onChangeDeviceName(trimmed);
    } else {
      setDraftName(deviceName);
    }
    setEditingName(false);
  };

  const handleCopyPin = async () => {
    if (!pin) return;
    try {
      await navigator.clipboard.writeText(pin);
      setCopiedPin(true);
      window.setTimeout(() => setCopiedPin(false), 1800);
    } catch {
      // Clipboard blocked
    }
  };

  const handleCopyLink = async () => {
    if (!joinUrl) return;
    try {
      await navigator.clipboard.writeText(joinUrl);
      setCopiedLink(true);
      window.setTimeout(() => setCopiedLink(false), 1800);
    } catch {
      // Clipboard blocked
    }
  };

  const handlePinSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = targetPinInput.replace(/\D/g, '');
    if (cleaned.length >= 6) {
      onConnectByPin(cleaned.slice(0, 6));
    }
  };

  const handleDownloadZip = async () => {
    if (downloadingZip) return;
    setDownloadingZip(true);
    setZipError(null);
    try {
      const response = await fetch('/api/download-zip', {
        credentials: 'include',
        cache: 'no-store',
      });
      if (!response.ok) {
        throw new Error(`Download failed (${response.status})`);
      }
      const buffer = await response.arrayBuffer();
      const bytes = new Uint8Array(buffer);
      if (bytes.length < 22 || bytes[0] !== 0x50 || bytes[1] !== 0x4b) {
        throw new Error('Server returned an invalid archive response.');
      }

      const blob = new Blob([buffer], { type: 'application/zip' });
      const blobUrl = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = blobUrl;
      anchor.download = 'myview-compiled.zip';
      document.body.appendChild(anchor);
      anchor.click();
      document.body.removeChild(anchor);
      window.setTimeout(() => URL.revokeObjectURL(blobUrl), 10000);
    } catch (err) {
      setZipError(err instanceof Error ? err.message : 'Unable to download ZIP.');
    } finally {
      setDownloadingZip(false);
    }
  };

  return (
    <aside className="w-full lg:w-[272px] shrink-0 rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
      {/* Section 1: This Device Identity & Pairing */}
      <div className="border-b border-slate-200 p-5 dark:border-slate-800">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
            This Receiver
          </span>
          <span
            className={`inline-flex items-center gap-1.5 text-xs font-medium ${
              connected
                ? 'text-emerald-700 dark:text-emerald-400'
                : 'text-amber-700 dark:text-amber-400'
            }`}
          >
            {connected ? (
              <>
                <Wifi className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Ready</span>
              </>
            ) : (
              <>
                <WifiOff className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Reconnecting</span>
              </>
            )}
          </span>
        </div>

        {/* Editable Device Name */}
        <div className="mt-2">
          {editingName ? (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                handleSaveName();
              }}
              className="flex items-center gap-1.5"
            >
              <input
                type="text"
                value={draftName}
                onChange={(e) => setDraftName(e.target.value)}
                maxLength={36}
                autoFocus
                aria-label="Device name"
                className="w-full rounded-md border border-slate-300 bg-slate-50 px-2.5 py-1.5 text-sm font-medium text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
              />
              <button
                type="submit"
                aria-label="Save device name"
                className="inline-flex h-8 w-8 items-center justify-center rounded-md bg-blue-600 text-white hover:bg-blue-700 shrink-0"
              >
                <Check className="h-4 w-4" />
              </button>
            </form>
          ) : (
            <div className="flex items-center justify-between gap-2">
              <h2 className="truncate text-sm font-semibold text-slate-900 dark:text-slate-100">
                {deviceName}
              </h2>
              <button
                type="button"
                onClick={() => {
                  setDraftName(deviceName);
                  setEditingName(true);
                }}
                aria-label="Rename device"
                className="inline-flex h-7 w-7 items-center justify-center rounded-md text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200 shrink-0"
              >
                <Edit2 className="h-3.5 w-3.5" />
              </button>
            </div>
          )}
        </div>

        {/* Pairing PIN Display */}
        <div className="mt-4 flex items-center justify-between border-t border-slate-100 pt-4 dark:border-slate-800">
          <div>
            <div className="text-xs text-slate-500 dark:text-slate-400">MyView PIN</div>
            <div className="mt-0.5 font-mono text-2xl font-semibold tracking-wider text-slate-900 tabular-nums dark:text-slate-100">
              {formatPin(pin)}
            </div>
          </div>
          <button
            type="button"
            onClick={handleCopyPin}
            disabled={!pin}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
          >
            {copiedPin ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
            <span>{copiedPin ? 'Copied' : 'Copy'}</span>
          </button>
        </div>

        {/* QR Code */}
        {joinUrl && (
          <div className="mt-4 space-y-2.5 border-t border-slate-100 pt-4 dark:border-slate-800">
            <div className="flex items-center gap-3.5">
              <div className="rounded-lg border border-slate-200 bg-white p-1.5 shrink-0">
                <QRCodeSVG value={joinUrl} size={68} level="M" />
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-xs font-medium text-slate-800 dark:text-slate-200">
                  Scan to mirror
                </p>
                <p className="mt-0.5 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
                  Point a phone camera or open on another tab.
                </p>
                <button
                  type="button"
                  onClick={handleCopyLink}
                  className="mt-1.5 inline-flex items-center gap-1 text-xs font-medium text-blue-600 hover:text-blue-700 dark:text-blue-400"
                >
                  {copiedLink ? 'Link copied' : 'Copy invite link'}
                </button>
              </div>
            </div>
            {lanUrls.length > 0 && (
              <div>
                <label
                  htmlFor="lan-origin-select"
                  className="block text-[11px] text-slate-500 dark:text-slate-400"
                >
                  WiFi / Hotspot QR Address
                </label>
                <select
                  id="lan-origin-select"
                  value={effectiveOrigin}
                  onChange={(e) => onChangeInviteOrigin(e.target.value)}
                  className="mt-1 w-full rounded-md border border-slate-200 bg-slate-50 px-2 py-1 font-mono text-[11px] text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                >
                  {lanUrls.map((url) => (
                    <option key={url} value={url}>
                      {url}
                    </option>
                  ))}
                  <option value={currentOrigin}>{currentOrigin}</option>
                </select>
              </div>
            )}
            {isAiStudioDevHost && sharedAppOrigin && (
              <div className="space-y-1.5 rounded-lg border border-amber-200 bg-amber-50/70 p-2.5 text-[11px] text-amber-900 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-200">
                <p className="leading-relaxed">
                  Preview links (<span className="font-mono">ais-dev-</span>) require dev login on phones. Open the Shared App URL on both devices so your phone can join cleanly.
                </p>
                <a
                  href={sharedAppOrigin}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 font-semibold text-blue-700 hover:underline dark:text-blue-400"
                >
                  <span>Open Shared App URL</span>
                  <ExternalLink className="h-3 w-3" aria-hidden="true" />
                </a>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Section 2: Quick Connect by PIN */}
      <div className="border-b border-slate-200 p-5 dark:border-slate-800">
        <label
          htmlFor="sidebar-pin-input"
          className="block text-xs font-medium text-slate-500 dark:text-slate-400"
        >
          Connect by PIN
        </label>
        <form onSubmit={handlePinSubmit} className="mt-2 space-y-2">
          <input
            id="sidebar-pin-input"
            type="text"
            inputMode="numeric"
            placeholder="000 000"
            maxLength={7}
            value={targetPinInput}
            onChange={(e) => setTargetPinInput(e.target.value)}
            className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 font-mono text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:bg-white focus:outline-none tabular-nums dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
          />
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              disabled={targetPinInput.replace(/\D/g, '').length < 6}
              onClick={() => {
                const cleaned = targetPinInput.replace(/\D/g, '');
                if (cleaned.length >= 6) {
                  onWatchByPin(cleaned.slice(0, 6));
                }
              }}
              className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-800 transition-colors hover:bg-slate-100 disabled:opacity-40 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700 whitespace-nowrap"
            >
              Watch
            </button>
            <button
              type="submit"
              disabled={targetPinInput.replace(/\D/g, '').length < 6}
              className="rounded-lg bg-slate-900 px-3 py-2 text-xs font-semibold text-white transition-colors hover:bg-slate-800 disabled:opacity-40 dark:bg-slate-100 dark:text-slate-900 dark:hover:bg-white whitespace-nowrap"
            >
              Cast
            </button>
          </div>
        </form>
      </div>

      {/* Section 3: Nearby / Online Receivers */}
      <div className="p-5">
        <div className="flex items-center justify-between">
          <h3 className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Online Devices ({devices.length})
          </h3>
          {joinUrl && (
            <a
              href={joinUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 text-xs font-medium text-blue-600 hover:underline dark:text-blue-400 whitespace-nowrap"
            >
              <span>New tab</span>
              <ExternalLink className="h-3 w-3" aria-hidden="true" />
            </a>
          )}
        </div>

        {devices.length === 0 ? (
          <div className="mt-3 py-3 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
            No other MyView tabs or devices are online yet. Open the invite link on your phone or in a second browser tab to mirror wirelessly.
          </div>
        ) : (
          <ul className="mt-3 divide-y divide-slate-100 dark:divide-slate-800">
            {devices.map((dev) => {
              const isPaired = activePeerId === dev.clientId;
              const isHosting = Boolean(dev.isHosting);
              return (
                <li
                  key={dev.clientId}
                  className="flex items-center justify-between gap-2 py-2.5 first:pt-0 last:pb-0"
                >
                  <div className="flex min-w-0 items-center gap-2.5">
                    <DeviceIcon type={dev.deviceType} />
                    <div className="min-w-0">
                      <p className="truncate text-xs font-medium text-slate-900 dark:text-slate-100">
                        {dev.deviceName}
                      </p>
                      <p className="font-mono text-[11px] text-slate-500 tabular-nums dark:text-slate-400">
                        {formatPin(dev.pin)}
                        {isHosting
                          ? ` · ${dev.viewerCount ?? 0} watching`
                          : dev.busy && !isPaired
                            ? ' · Busy'
                            : ''}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={!isHosting && dev.busy && !isPaired}
                    onClick={() =>
                      isHosting ? onWatchDevice(dev.clientId) : onSelectDevice(dev.clientId)
                    }
                    className={`rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                      isPaired
                        ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
                        : isHosting
                          ? 'bg-blue-600 text-white hover:bg-blue-700'
                          : 'border border-slate-200 text-slate-700 hover:bg-slate-50 disabled:opacity-40 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800'
                    }`}
                  >
                    {isPaired ? 'Active' : isHosting ? 'Watch' : 'Cast'}
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      {/* Section 4: Install PWA & Export Package */}
      <div className="flex flex-col gap-2.5 border-t border-slate-200 p-5 dark:border-slate-800">
        <PWAInstallButton />
        <button
          type="button"
          onClick={handleDownloadZip}
          disabled={downloadingZip}
          className="inline-flex w-full items-center justify-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-100 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700 whitespace-nowrap"
        >
          <Download className="h-3.5 w-3.5" aria-hidden="true" />
          <span>{downloadingZip ? 'Packaging ZIP...' : 'Download App (.zip)'}</span>
        </button>
        {zipError && (
          <p className="text-xs text-red-600 dark:text-red-400">{zipError}</p>
        )}
      </div>
    </aside>
  );
}
