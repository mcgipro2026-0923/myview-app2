import { useEffect, useRef, useState } from 'react';
import {
  Camera,
  Cast,
  Check,
  Copy,
  Eye,
  Laptop,
  Link2,
  Monitor,
  Radio,
  RefreshCw,
  Smartphone,
  StopCircle,
  Tablet,
  Users,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import type {
  AnnotationStroke,
  AnnotationTool,
  CaptureSource,
  DiscoveredDevice,
  QualityPreset,
  RoomViewer,
  StreamStats,
  StrokePoint,
  TransportMode,
} from '../types/myview';
import { AnnotationCanvas } from './AnnotationCanvas';
import { AnnotationToolbar } from './AnnotationToolbar';

interface CastControllerProps {
  hostPin: string;
  inviteOrigin: string;
  devices: DiscoveredDevice[];
  viewers: RoomViewer[];
  initialTargetPin: string;
  localStream: MediaStream | null;
  isCastingToPeer: boolean;
  peerName: string | null;
  connectionState: RTCPeerConnectionState | 'idle';
  transportMode: TransportMode;
  isRelaying: boolean;
  onToggleRelay: () => void;
  streamStats: StreamStats | null;
  clientId: string;
  strokes: AnnotationStroke[];
  remoteLaser: StrokePoint | null;
  onCommitStroke: (stroke: AnnotationStroke) => void;
  onUndoStroke: () => void;
  onClearStrokes: () => void;
  onLaserMove: (point: StrokePoint | null) => void;
  onStartBroadcast: (options: {
    source: CaptureSource;
    quality: QualityPreset;
    includeAudio: boolean;
    facingMode?: 'environment' | 'user';
  }) => void;
  onStartCast: (options: {
    targetPin?: string;
    targetDeviceId?: string;
    source: CaptureSource;
    quality: QualityPreset;
    includeAudio: boolean;
    facingMode?: 'environment' | 'user';
  }) => void;
  onWatchPin: (pin: string) => void;
  onSwitchSource: (options: {
    source: CaptureSource;
    quality: QualityPreset;
    includeAudio: boolean;
    facingMode?: 'environment' | 'user';
  }) => Promise<void> | void;
  onKickViewer: (viewerId: string) => void;
  onStopCast: () => void;
}

function formatPin(pin: string): string {
  if (pin.length !== 6) return pin || '------';
  return `${pin.slice(0, 3)} ${pin.slice(3, 6)}`;
}

function ViewerIcon({ type }: { type: RoomViewer['deviceType'] }) {
  if (type === 'mobile') return <Smartphone className="h-4 w-4 text-slate-500 shrink-0" />;
  if (type === 'tablet') return <Tablet className="h-4 w-4 text-slate-500 shrink-0" />;
  return <Laptop className="h-4 w-4 text-slate-500 shrink-0" />;
}

export function CastController({
  hostPin,
  inviteOrigin,
  devices,
  viewers,
  initialTargetPin,
  localStream,
  isCastingToPeer,
  peerName,
  connectionState,
  transportMode,
  isRelaying,
  onToggleRelay,
  streamStats,
  clientId,
  strokes,
  remoteLaser,
  onCommitStroke,
  onUndoStroke,
  onClearStrokes,
  onLaserMove,
  onStartBroadcast,
  onStartCast,
  onWatchPin,
  onSwitchSource,
  onKickViewer,
  onStopCast,
}: CastControllerProps) {
  const previewVideoRef = useRef<HTMLVideoElement | null>(null);
  const canCaptureScreen =
    typeof navigator !== 'undefined' &&
    typeof navigator.mediaDevices?.getDisplayMedia === 'function';

  const [castMode, setCastMode] = useState<'broadcast' | 'push'>(() =>
    initialTargetPin ? 'push' : 'broadcast'
  );
  const [source, setSource] = useState<CaptureSource>(() =>
    canCaptureScreen ? 'screen' : 'camera'
  );
  const [facingMode, setFacingMode] = useState<'environment' | 'user'>('environment');
  const [quality, setQuality] = useState<QualityPreset>('1080p60');
  const [includeAudio, setIncludeAudio] = useState(true);
  const [audioMutedLive, setAudioMutedLive] = useState(false);
  const [switchingSource, setSwitchingSource] = useState(false);
  const [targetPin, setTargetPin] = useState(initialTargetPin);
  const [selectedDeviceId, setSelectedDeviceId] = useState('');
  const [copiedLink, setCopiedLink] = useState(false);

  const [activeTool, setActiveTool] = useState<AnnotationTool>('pen');
  const [color, setColor] = useState('#EF4444');
  const [strokeWidth, setStrokeWidth] = useState(6);

  const effectiveOrigin =
    inviteOrigin || (typeof window !== 'undefined' ? window.location.origin : '');
  const viewerLink =
    effectiveOrigin && hostPin ? `${effectiveOrigin.replace(/\/$/, '')}/watch/${hostPin}` : '';

  const handleCopyViewerLink = async () => {
    if (!viewerLink) return;
    try {
      await navigator.clipboard.writeText(viewerLink);
      setCopiedLink(true);
      window.setTimeout(() => setCopiedLink(false), 1800);
    } catch {
      // Clipboard blocked
    }
  };

  useEffect(() => {
    if (initialTargetPin) {
      setTargetPin(initialTargetPin);
      setSelectedDeviceId('');
      setCastMode('push');
    }
  }, [initialTargetPin]);

  useEffect(() => {
    const video = previewVideoRef.current;
    if (!video) return;
    if (localStream) {
      video.srcObject = localStream;
      video.play().catch(() => {});
      const audioTracks = localStream.getAudioTracks();
      setAudioMutedLive(audioTracks.length > 0 ? !audioTracks[0].enabled : !includeAudio);
    } else {
      video.srcObject = null;
    }
  }, [localStream, includeAudio]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (castMode === 'broadcast') {
      onStartBroadcast({
        source,
        quality,
        includeAudio,
        facingMode,
      });
      return;
    }

    const cleanedPin = targetPin.replace(/\D/g, '');
    onStartCast({
      targetPin: cleanedPin.length >= 6 ? cleanedPin.slice(0, 6) : undefined,
      targetDeviceId: selectedDeviceId || undefined,
      source,
      quality,
      includeAudio,
      facingMode,
    });
  };

  const handleLiveSwitch = async (
    nextSource: CaptureSource,
    nextFacing: 'environment' | 'user' = facingMode
  ) => {
    if (switchingSource) return;
    setSwitchingSource(true);
    setSource(nextSource);
    setFacingMode(nextFacing);
    try {
      await onSwitchSource({
        source: nextSource,
        quality,
        includeAudio,
        facingMode: nextFacing,
      });
    } finally {
      setSwitchingSource(false);
    }
  };

  const handleToggleLiveAudio = async () => {
    if (!localStream) return;
    const audioTracks = localStream.getAudioTracks();
    if (audioTracks.length > 0) {
      const nextEnabled = !audioTracks[0].enabled;
      audioTracks.forEach((t) => {
        t.enabled = nextEnabled;
      });
      setAudioMutedLive(!nextEnabled);
      setIncludeAudio(nextEnabled);
    } else {
      setIncludeAudio(true);
      await handleLiveSwitch(source, facingMode);
    }
  };

  const cleanedTargetPin = targetPin.replace(/\D/g, '');
  const canStartPush = Boolean(selectedDeviceId) || cleanedTargetPin.length >= 6;
  const canWatchTarget = cleanedTargetPin.length >= 6;
  const matchedHostingDevice = devices.find(
    (d) =>
      (selectedDeviceId && d.clientId === selectedDeviceId) ||
      (cleanedTargetPin.length >= 6 && d.pin === cleanedTargetPin.slice(0, 6))
  );

  return (
    <section className="flex flex-1 flex-col gap-4">
      {/* Cast & Broadcast Setup Panel */}
      <div className="rounded-xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-100 pb-5 dark:border-slate-800">
          <div>
            <h1 className="text-xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
              Cast &amp; Multi-Viewer Broadcast
            </h1>
            <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
              Broadcast to multiple devices at once or cast directly to a receiver PIN. Switch sources anytime while live.
            </p>
          </div>
          {isCastingToPeer && (
            <button
              type="button"
              onClick={onStopCast}
              className="inline-flex items-center gap-2 rounded-lg bg-red-600 px-4 py-2 text-xs font-semibold text-white hover:bg-red-700 whitespace-nowrap shrink-0"
            >
              <StopCircle className="h-4 w-4" aria-hidden="true" />
              <span>Stop Sharing</span>
            </button>
          )}
        </div>

        <form onSubmit={handleSubmit} className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-2">
          {/* Left Column: Capture Source & Stream Quality */}
          <div className="space-y-5">
            <div>
              <span className="block text-xs font-medium text-slate-500 dark:text-slate-400">
                Capture Source
              </span>
              <div className="mt-2 grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setSource('screen')}
                  className={`flex items-center gap-2.5 rounded-lg border px-3.5 py-2.5 text-left text-xs font-medium transition-colors ${
                    source === 'screen'
                      ? 'border-blue-600 bg-blue-50 text-blue-700 dark:bg-blue-950/40 dark:text-blue-300'
                      : 'border-slate-200 text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800'
                  }`}
                >
                  <Monitor className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>Screen / Window</span>
                </button>
                <button
                  type="button"
                  onClick={() => setSource('camera')}
                  className={`flex items-center gap-2.5 rounded-lg border px-3.5 py-2.5 text-left text-xs font-medium transition-colors ${
                    source === 'camera'
                      ? 'border-blue-600 bg-blue-50 text-blue-700 dark:bg-blue-950/40 dark:text-blue-300'
                      : 'border-slate-200 text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800'
                  }`}
                >
                  <Camera className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>Camera Feed</span>
                </button>
              </div>

              {!canCaptureScreen && (
                <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
                  Mobile web browsers block full phone screen sharing for privacy. Use Camera Feed here, or mirror your phone to a PC first and share that window.
                </p>
              )}

              {source === 'camera' && (
                <div className="mt-2.5 flex items-center gap-1 rounded-lg bg-slate-100 p-1 dark:bg-slate-800">
                  {(
                    [
                      { id: 'environment', label: 'Rear Camera' },
                      { id: 'user', label: 'Front Camera' },
                    ] as const
                  ).map((cam) => (
                    <button
                      key={cam.id}
                      type="button"
                      onClick={() => setFacingMode(cam.id)}
                      className={`flex-1 rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                        facingMode === cam.id
                          ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-900 dark:text-slate-100'
                          : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
                      }`}
                    >
                      {cam.label}
                    </button>
                  ))}
                </div>
              )}
            </div>

            <div>
              <span className="block text-xs font-medium text-slate-500 dark:text-slate-400">
                Resolution &amp; Frame Rate
              </span>
              <div className="mt-2 flex items-center gap-1 rounded-lg bg-slate-100 p-1 dark:bg-slate-800">
                {(
                  [
                    { id: '1080p60', label: '1080p · 60fps' },
                    { id: '720p60', label: '720p · 60fps' },
                    { id: 'saver30', label: '540p · 30fps' },
                  ] as const
                ).map((preset) => (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => setQuality(preset.id)}
                    className={`flex-1 rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                      quality === preset.id
                        ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-900 dark:text-slate-100'
                        : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
                    }`}
                  >
                    {preset.label}
                  </button>
                ))}
              </div>
            </div>

            <label className="flex cursor-pointer items-center justify-between rounded-lg border border-slate-200 px-3.5 py-2.5 dark:border-slate-700">
              <span className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-200">
                <Volume2 className="h-4 w-4 text-slate-500" aria-hidden="true" />
                <span>Share system or microphone audio</span>
              </span>
              <input
                type="checkbox"
                checked={includeAudio}
                onChange={(e) => setIncludeAudio(e.target.checked)}
                className="h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-600"
              />
            </label>
          </div>

          {/* Right Column: Broadcast vs Direct Target Mode */}
          <div className="space-y-5">
            <div>
              <span className="block text-xs font-medium text-slate-500 dark:text-slate-400">
                Sharing Mode
              </span>
              <div className="mt-2 flex items-center gap-1 rounded-lg bg-slate-100 p-1 dark:bg-slate-800">
                <button
                  type="button"
                  onClick={() => setCastMode('broadcast')}
                  className={`flex-1 rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                    castMode === 'broadcast'
                      ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-900 dark:text-slate-100'
                      : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
                  }`}
                >
                  Broadcast (Multi-Viewer)
                </button>
                <button
                  type="button"
                  onClick={() => setCastMode('push')}
                  className={`flex-1 rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                    castMode === 'push'
                      ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-900 dark:text-slate-100'
                      : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
                  }`}
                >
                  Target PIN / Watch
                </button>
              </div>
            </div>

            {castMode === 'broadcast' ? (
              <div className="space-y-4 rounded-xl border border-slate-200 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-slate-950/50">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
                      Your Broadcast PIN
                    </div>
                    <div className="mt-0.5 font-mono text-2xl font-bold tracking-wider text-slate-900 tabular-nums dark:text-slate-100">
                      {formatPin(hostPin)}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    {viewerLink && (
                      <button
                        type="button"
                        onClick={handleCopyViewerLink}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800 whitespace-nowrap"
                      >
                        {copiedLink ? (
                          <Check className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
                        ) : (
                          <Link2 className="h-3.5 w-3.5" aria-hidden="true" />
                        )}
                        <span>{copiedLink ? 'Viewer Link Copied' : 'Copy Viewer Link'}</span>
                      </button>
                    )}
                    <Radio className="h-5 w-5 text-blue-600 dark:text-blue-400 shrink-0" aria-hidden="true" />
                  </div>
                </div>
                {viewerLink && (
                  <p className="truncate rounded-md border border-slate-200 bg-white px-2.5 py-1.5 font-mono text-[11px] text-slate-600 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300">
                    {viewerLink}
                  </p>
                )}
                <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                  Start a live room so multiple phones and PCs can watch full-screen on this dedicated viewer link without seeing the host studio.
                </p>
                <button
                  type="submit"
                  disabled={isCastingToPeer}
                  className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-blue-600 px-5 py-2.5 text-xs font-semibold text-white transition-colors hover:bg-blue-700 disabled:opacity-40"
                >
                  <Radio className="h-4 w-4" aria-hidden="true" />
                  <span>
                    {isCastingToPeer
                      ? `Live Room Active · ${viewers.length} watching`
                      : 'Start Multi-Viewer Broadcast'}
                  </span>
                </button>
              </div>
            ) : (
              <div className="space-y-4">
                <div>
                  <label
                    htmlFor="cast-pin-input"
                    className="block text-xs font-medium text-slate-500 dark:text-slate-400"
                  >
                    Receiver or Host PIN
                  </label>
                  <input
                    id="cast-pin-input"
                    type="text"
                    inputMode="numeric"
                    maxLength={7}
                    placeholder="Enter 6-digit PIN (e.g. 482 910)"
                    value={targetPin}
                    onChange={(e) => {
                      setTargetPin(e.target.value);
                      setSelectedDeviceId('');
                    }}
                    className="mt-2 w-full rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5 font-mono text-sm text-slate-900 placeholder:font-sans placeholder:text-slate-400 focus:border-blue-600 focus:bg-white focus:outline-none tabular-nums dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                  />
                </div>

                <div>
                  <span className="block text-xs font-medium text-slate-500 dark:text-slate-400">
                    Or Pick Online Device
                  </span>
                  {devices.length === 0 ? (
                    <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
                      No other devices discovered yet. Open MyView in another tab or phone to see it here.
                    </p>
                  ) : (
                    <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2">
                      {devices.map((dev) => {
                        const active = selectedDeviceId === dev.clientId;
                        return (
                          <button
                            key={dev.clientId}
                            type="button"
                            disabled={dev.busy && !dev.isHosting}
                            onClick={() => {
                              setSelectedDeviceId(dev.clientId);
                              setTargetPin(dev.pin);
                            }}
                            className={`flex items-center justify-between rounded-lg border px-3 py-2 text-left text-xs transition-colors disabled:opacity-40 ${
                              active
                                ? 'border-blue-600 bg-blue-50 text-blue-700 dark:bg-blue-950/40 dark:text-blue-300'
                                : 'border-slate-200 text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800'
                            }`}
                          >
                            <span className="truncate font-medium">
                              {dev.deviceName}
                              {dev.isHosting ? ` · ${dev.viewerCount ?? 0} watching` : ''}
                            </span>
                            <span className="ml-2 font-mono text-[11px] text-slate-500 tabular-nums">
                              {dev.pin}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>

                <div className="grid grid-cols-1 gap-2 pt-1 sm:grid-cols-2">
                  <button
                    type="submit"
                    disabled={!canStartPush || isCastingToPeer || Boolean(matchedHostingDevice?.isHosting)}
                    className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-blue-600 px-4 py-2.5 text-xs font-semibold text-white transition-colors hover:bg-blue-700 disabled:opacity-40"
                  >
                    <Cast className="h-4 w-4" aria-hidden="true" />
                    <span>{isCastingToPeer ? `Sharing (${peerName})` : 'Cast to This PIN'}</span>
                  </button>
                  <button
                    type="button"
                    disabled={!canWatchTarget}
                    onClick={() => onWatchPin(cleanedTargetPin.slice(0, 6))}
                    className="inline-flex w-full items-center justify-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-4 py-2.5 text-xs font-semibold text-slate-800 transition-colors hover:bg-slate-100 disabled:opacity-40 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700"
                  >
                    <Eye className="h-4 w-4" aria-hidden="true" />
                    <span>Watch Broadcast</span>
                  </button>
                </div>
              </div>
            )}
          </div>
        </form>
      </div>

      {/* Live Controls + Outgoing Stream Monitor + Viewer Roster */}
      {localStream && (
        <div className="grid grid-cols-1 gap-4 xl:grid-cols-[1fr_290px]">
          <div className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-semibold text-slate-900 dark:text-slate-100">
                  Outgoing Monitor
                </span>
                <span className="text-slate-300 dark:text-slate-700" aria-hidden="true">
                  ·
                </span>
                <span className="text-slate-600 dark:text-slate-400">
                  {viewers.length} {viewers.length === 1 ? 'viewer' : 'viewers'} watching
                </span>
                {streamStats && (
                  <>
                    <span className="text-slate-300 dark:text-slate-700" aria-hidden="true">
                      ·
                    </span>
                    <span className="font-mono text-slate-600 tabular-nums dark:text-slate-400">
                      {streamStats.width}×{streamStats.height}
                      {streamStats.frameRate > 0 ? ` · ${streamStats.frameRate} fps` : ''}
                    </span>
                  </>
                )}
              </div>
              <div className="flex items-center gap-2.5">
                <span className="text-slate-500 dark:text-slate-400">
                  {isRelaying
                    ? 'Cloud Relay'
                    : transportMode === 'local-p2p'
                      ? 'WiFi / LAN Direct'
                      : transportMode === 'internet-p2p'
                        ? 'Internet P2P'
                        : `WebRTC ${connectionState}`}
                </span>
                {isCastingToPeer && (
                  <button
                    type="button"
                    onClick={onToggleRelay}
                    className={`rounded-md border px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                      isRelaying
                        ? 'border-blue-600 bg-blue-50 text-blue-700 dark:bg-blue-950/40 dark:text-blue-300'
                        : 'border-slate-200 text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800'
                    }`}
                  >
                    {isRelaying ? 'Using Relay' : 'Force Relay'}
                  </button>
                )}
              </div>
            </div>

            {/* Live Source Switcher Bar */}
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 dark:border-slate-800 dark:bg-slate-950/60">
              <div className="flex items-center gap-1.5 text-xs font-medium text-slate-600 dark:text-slate-300">
                <RefreshCw
                  className={`h-3.5 w-3.5 ${switchingSource ? 'animate-spin text-blue-600' : ''}`}
                  aria-hidden="true"
                />
                <span>Switch Source Live:</span>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                {canCaptureScreen && (
                  <button
                    type="button"
                    disabled={switchingSource}
                    onClick={() => handleLiveSwitch('screen')}
                    className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                      source === 'screen'
                        ? 'border-blue-600 bg-blue-50 text-blue-700 dark:bg-blue-950/40 dark:text-blue-300'
                        : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800'
                    }`}
                  >
                    <Monitor className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Screen / Window</span>
                  </button>
                )}
                <button
                  type="button"
                  disabled={switchingSource}
                  onClick={() => handleLiveSwitch('camera', 'environment')}
                  className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                    source === 'camera' && facingMode === 'environment'
                      ? 'border-blue-600 bg-blue-50 text-blue-700 dark:bg-blue-950/40 dark:text-blue-300'
                      : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800'
                  }`}
                >
                  <Camera className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Rear Camera</span>
                </button>
                <button
                  type="button"
                  disabled={switchingSource}
                  onClick={() => handleLiveSwitch('camera', 'user')}
                  className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                    source === 'camera' && facingMode === 'user'
                      ? 'border-blue-600 bg-blue-50 text-blue-700 dark:bg-blue-950/40 dark:text-blue-300'
                      : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800'
                  }`}
                >
                  <Camera className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Front Camera</span>
                </button>
                <button
                  type="button"
                  disabled={switchingSource}
                  onClick={handleToggleLiveAudio}
                  className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800 whitespace-nowrap"
                >
                  {audioMutedLive ? (
                    <VolumeX className="h-3.5 w-3.5 text-red-500" aria-hidden="true" />
                  ) : (
                    <Volume2 className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
                  )}
                  <span>{audioMutedLive ? 'Audio Muted' : 'Audio On'}</span>
                </button>
              </div>
            </div>

            <AnnotationToolbar
              activeTool={activeTool}
              onSelectTool={setActiveTool}
              color={color}
              onSelectColor={setColor}
              strokeWidth={strokeWidth}
              onSelectWidth={setStrokeWidth}
              canUndo={strokes.length > 0}
              onUndo={onUndoStroke}
              onClear={onClearStrokes}
            />

            <div className="relative flex min-h-[340px] items-center justify-center overflow-hidden rounded-lg bg-slate-950">
              <video
                ref={previewVideoRef}
                autoPlay
                playsInline
                muted
                className="max-h-[55vh] w-full object-contain"
              />
              <AnnotationCanvas
                strokes={strokes}
                remoteLaser={remoteLaser}
                activeTool={activeTool}
                color={color}
                strokeWidth={strokeWidth}
                authorId={clientId || 'caster'}
                interactive={true}
                onCommitStroke={onCommitStroke}
                onLaserMove={onLaserMove}
              />
            </div>
          </div>

          {/* Live Viewer Roster ("Watching Now") */}
          <aside className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
            <div>
              <div className="flex items-center justify-between border-b border-slate-100 pb-3 dark:border-slate-800">
                <div className="flex items-center gap-2">
                  <Users className="h-4 w-4 text-slate-500" aria-hidden="true" />
                  <h2 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                    Watching Now ({viewers.length})
                  </h2>
                </div>
                <span className="font-mono text-[11px] text-slate-500 tabular-nums dark:text-slate-400">
                  PIN {formatPin(hostPin)}
                </span>
              </div>

              {viewers.length === 0 ? (
                <p className="mt-4 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
                  No viewers connected yet. Share PIN{' '}
                  <span className="font-mono font-semibold text-slate-700 dark:text-slate-200">
                    {formatPin(hostPin)}
                  </span>{' '}
                  or let others scan your QR code to watch together.
                </p>
              ) : (
                <ul className="mt-3 divide-y divide-slate-100 dark:divide-slate-800">
                  {viewers.map((v) => (
                    <li
                      key={v.clientId}
                      className="flex items-center justify-between gap-2 py-2.5 first:pt-0 last:pb-0"
                    >
                      <div className="flex min-w-0 items-center gap-2.5">
                        <ViewerIcon type={v.deviceType} />
                        <div className="min-w-0">
                          <p className="truncate text-xs font-medium text-slate-900 dark:text-slate-100">
                            {v.deviceName}
                          </p>
                          <p className="font-mono text-[11px] text-slate-500 tabular-nums dark:text-slate-400">
                            {formatPin(v.pin)} · {v.joinedAt}
                          </p>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => onKickViewer(v.clientId)}
                        title={`Remove ${v.deviceName}`}
                        aria-label={`Remove ${v.deviceName}`}
                        className="inline-flex h-7 items-center gap-1 rounded-md border border-slate-200 px-2 text-[11px] font-medium text-slate-600 hover:border-red-200 hover:bg-red-50 hover:text-red-600 dark:border-slate-700 dark:text-slate-300 dark:hover:border-red-900 dark:hover:bg-red-950/40 dark:hover:text-red-400 shrink-0"
                      >
                        <X className="h-3 w-3" aria-hidden="true" />
                        <span>Remove</span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <div className="mt-4 space-y-2.5 border-t border-slate-100 pt-3 dark:border-slate-800">
              {viewerLink && (
                <button
                  type="button"
                  onClick={handleCopyViewerLink}
                  className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                >
                  {copiedLink ? (
                    <Check className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
                  ) : (
                    <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                  )}
                  <span>{copiedLink ? 'Viewer Link Copied' : 'Copy Viewer Link'}</span>
                </button>
              )}
              <p className="text-[11px] leading-relaxed text-slate-500 dark:text-slate-400">
                Additional viewers can join anytime without interrupting your current share.
              </p>
            </div>
          </aside>
        </div>
      )}
    </section>
  );
}
