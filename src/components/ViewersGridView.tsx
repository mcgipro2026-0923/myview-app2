import { useEffect, useRef, useState } from 'react';
import {
  Camera,
  Laptop,
  Maximize2,
  Mic,
  MicOff,
  Minimize2,
  Radio,
  RefreshCw,
  Smartphone,
  Tablet,
  Users,
  Video,
  VideoOff,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import type { RelayFrame, RoomViewer } from '../types/myview';

interface ViewersGridViewProps {
  role: 'sender' | 'receiver' | 'idle';
  clientId: string;
  hostPin: string;
  peerName: string | null;
  viewers: RoomViewer[];
  viewerCamStreams: Record<string, MediaStream>;
  viewerCamFrames: Record<string, RelayFrame>;
  mutedViewers: Record<string, boolean>;
  onToggleMuteViewer: (viewerId: string) => void;
  onToggleMuteAllViewers: () => void;
  onSetViewerMic: (viewerId: string, enabled: boolean) => void;
  onDenyViewerMic: (viewerId: string) => void;
  onSetAllViewerMics: (enabled: boolean) => void;
  localCamStream: MediaStream | null;
  camFacingMode: 'user' | 'environment';
  micMuted: boolean;
  onStartMyCamera: (facing?: 'user' | 'environment') => void;
  onSwitchMyCamera: (facing: 'user' | 'environment') => void;
  onStopMyCamera: () => void;
  onRequestViewerCam: (viewerId: string) => void;
  onKickViewer: (viewerId: string) => void;
  onGoToCast: () => void;
  onGoToMirror: () => void;
}

function formatPin(pin: string): string {
  if (pin.length !== 6) return pin || '------';
  return `${pin.slice(0, 3)} ${pin.slice(3, 6)}`;
}

function DeviceIcon({
  type,
  className = 'h-5 w-5 text-slate-400',
}: {
  type: RoomViewer['deviceType'];
  className?: string;
}) {
  if (type === 'mobile') return <Smartphone className={className} />;
  if (type === 'tablet') return <Tablet className={className} />;
  return <Laptop className={className} />;
}

function LiveVideoTile({
  stream,
  relayFrame,
  deviceName,
  deviceType,
  mirrored,
}: {
  stream?: MediaStream | null;
  relayFrame?: RelayFrame | null;
  deviceName: string;
  deviceType: RoomViewer['deviceType'];
  mirrored?: boolean;
}) {
  const videoRef = useRef<HTMLVideoElement | null>(null);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    if (stream) {
      video.srcObject = stream;
      video.play().catch(() => {});
    } else {
      video.srcObject = null;
    }
  }, [stream]);

  if (stream) {
    return (
      <video
        ref={videoRef}
        autoPlay
        playsInline
        muted
        className={`h-full w-full object-cover ${mirrored ? '-scale-x-100' : ''}`}
      />
    );
  }

  if (relayFrame) {
    return (
      <img
        src={relayFrame.dataUrl}
        alt={`${deviceName} camera feed`}
        referrerPolicy="no-referrer"
        className={`h-full w-full object-cover ${mirrored ? '-scale-x-100' : ''}`}
      />
    );
  }

  return (
    <div className="flex h-full w-full flex-col items-center justify-center gap-2 bg-slate-900 text-slate-400">
      <div className="flex h-12 w-12 items-center justify-center rounded-full border border-slate-700 bg-slate-800/80">
        <DeviceIcon type={deviceType} className="h-5 w-5 text-slate-300" />
      </div>
      <span className="text-xs font-medium text-slate-400">Camera off</span>
    </div>
  );
}

export function ViewersGridView({
  role,
  clientId,
  hostPin,
  peerName,
  viewers,
  viewerCamStreams,
  viewerCamFrames,
  mutedViewers,
  onToggleMuteViewer,
  onToggleMuteAllViewers,
  onSetViewerMic,
  onDenyViewerMic,
  onSetAllViewerMics,
  localCamStream,
  camFacingMode,
  micMuted,
  onStartMyCamera,
  onSwitchMyCamera,
  onStopMyCamera,
  onRequestViewerCam,
  onKickViewer,
  onGoToCast,
  onGoToMirror,
}: ViewersGridViewProps) {
  const [spotlightId, setSpotlightId] = useState<string | null>(null);
  const [requestedIds, setRequestedIds] = useState<Record<string, boolean>>({});

  const activeCamCount = viewers.filter((v) =>
    Boolean(viewerCamStreams[v.clientId] || viewerCamFrames[v.clientId] || v.camActive)
  ).length;

  const allMuted = viewers.length > 0 && viewers.every((v) => Boolean(mutedViewers[v.clientId]));
  const allMicsMutedByHost =
    viewers.length > 0 && viewers.every((v) => v.hostMicAllowed !== true);
  const pendingMicViewers = viewers.filter((v) => Boolean(v.micRequested));

  const spotlightViewer = spotlightId
    ? viewers.find((v) => v.clientId === spotlightId) || null
    : null;

  const handleRequestCam = (viewerId: string) => {
    onRequestViewerCam(viewerId);
    setRequestedIds((prev) => ({ ...prev, [viewerId]: true }));
    window.setTimeout(() => {
      setRequestedIds((prev) => {
        const next = { ...prev };
        delete next[viewerId];
        return next;
      });
    }, 3000);
  };

  const handleRequestAllCams = () => {
    const missing = viewers.filter(
      (v) => !viewerCamStreams[v.clientId] && !viewerCamFrames[v.clientId] && !v.camActive
    );
    for (const v of missing) {
      handleRequestCam(v.clientId);
    }
  };

  const hasMissingCams = viewers.some(
    (v) => !viewerCamStreams[v.clientId] && !viewerCamFrames[v.clientId] && !v.camActive
  );

  if (role === 'idle') {
    return (
      <section className="flex flex-1 flex-col justify-between rounded-xl border border-slate-200 bg-white p-6 sm:p-8 dark:border-slate-800 dark:bg-slate-900">
        <div className="border-b border-slate-100 pb-5 dark:border-slate-800">
          <h1 className="text-xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
            Joined Viewers &amp; Cameras
          </h1>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            See every joined participant with their live camera and microphone audio in one dedicated gallery.
          </p>
        </div>

        <div className="my-10 flex flex-col items-center text-center">
          <div className="flex h-14 w-14 items-center justify-center rounded-xl border border-slate-200 bg-slate-50 dark:border-slate-800 dark:bg-slate-800/70">
            <Users className="h-6 w-6 text-slate-600 dark:text-slate-300" aria-hidden="true" />
          </div>
          <h2 className="mt-4 text-base font-semibold text-slate-900 dark:text-slate-100">
            No active session yet
          </h2>
          <p className="mt-1.5 max-w-md text-xs leading-relaxed text-slate-500 dark:text-slate-400">
            Start a Multi-Viewer Broadcast to monitor everyone who joins with their live cameras and audio, or join an existing broadcast from the Mirror tab.
          </p>
          <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
            <button
              type="button"
              onClick={onGoToCast}
              className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-4 py-2.5 text-xs font-semibold text-white transition-colors hover:bg-blue-700 whitespace-nowrap"
            >
              <Radio className="h-4 w-4" aria-hidden="true" />
              <span>Start Broadcast</span>
            </button>
            <button
              type="button"
              onClick={onGoToMirror}
              className="inline-flex items-center gap-2 rounded-lg border border-slate-200 px-4 py-2.5 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800 whitespace-nowrap"
            >
              <span>Back to Mirror</span>
            </button>
          </div>
        </div>

        <div className="border-t border-slate-100 pt-4 text-xs text-slate-500 dark:border-slate-800 dark:text-slate-400">
          Host can mute or unmute any viewer individually at any time.
        </div>
      </section>
    );
  }

  // Viewer view: Share my camera + mic + see room roster
  if (role === 'receiver') {
    return (
      <section className="flex flex-1 flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
          <div>
            <h1 className="text-lg font-bold tracking-tight text-slate-900 dark:text-slate-100">
              Watching {peerName || 'Host Broadcast'}
            </h1>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              {viewers.length} {viewers.length === 1 ? 'viewer' : 'viewers'} joined · Share your camera and mic so the host can see and hear you
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {localCamStream ? (
              <>
                <span className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-2 text-xs font-medium text-slate-600 dark:border-slate-700 dark:text-slate-300 whitespace-nowrap">
                  {micMuted ? (
                    <MicOff className="h-3.5 w-3.5 text-red-500" aria-hidden="true" />
                  ) : (
                    <Mic className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
                  )}
                  <span>{micMuted ? 'Mic muted by Host' : 'Mic controlled by Host'}</span>
                </span>
                <button
                  type="button"
                  onClick={() =>
                    onSwitchMyCamera(camFacingMode === 'user' ? 'environment' : 'user')
                  }
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800 whitespace-nowrap"
                >
                  <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{camFacingMode === 'user' ? 'Rear Cam' : 'Front Cam'}</span>
                </button>
                <button
                  type="button"
                  onClick={onStopMyCamera}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-red-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-red-700 whitespace-nowrap"
                >
                  <VideoOff className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Turn Off</span>
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={() => onStartMyCamera('user')}
                className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700 whitespace-nowrap"
              >
                <Video className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Open Camera (Mic Off)</span>
              </button>
            )}
          </div>
        </div>

        <div className="grid grid-cols-1 gap-4 lg:grid-cols-[360px_1fr]">
          {/* Own Camera Preview Card */}
          <div className="overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
            <div className="aspect-video w-full bg-slate-950">
              <LiveVideoTile
                stream={localCamStream}
                deviceName="Your Camera"
                deviceType="desktop"
                mirrored={camFacingMode === 'user'}
              />
            </div>
            <div className="flex items-center justify-between gap-2 px-4 py-3">
              <div>
                <p className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                  Your Camera Preview
                </p>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  {localCamStream
                    ? `Live to ${peerName || 'Host'} · ${micMuted ? 'Mic muted' : 'Mic active'}`
                    : 'Your camera and mic are currently off'}
                </p>
              </div>
            </div>
          </div>

          {/* Room Participants List */}
          <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
            <h2 className="border-b border-slate-100 pb-3 text-xs font-semibold text-slate-900 dark:border-slate-800 dark:text-slate-100">
              Participants in Room ({viewers.length})
            </h2>
            <ul className="mt-3 divide-y divide-slate-100 dark:divide-slate-800">
              {viewers.map((v) => {
                const isMe = v.clientId === clientId;
                const camOn = Boolean(v.camActive || (isMe && localCamStream));
                const micOn = isMe ? Boolean(localCamStream && !micMuted) : Boolean(v.micActive);
                return (
                  <li
                    key={v.clientId}
                    className="flex items-center justify-between gap-3 py-2.5 first:pt-0 last:pb-0"
                  >
                    <div className="flex min-w-0 items-center gap-2.5">
                      <DeviceIcon type={v.deviceType} className="h-4 w-4 text-slate-500 shrink-0" />
                      <div className="min-w-0">
                        <p className="truncate text-xs font-medium text-slate-900 dark:text-slate-100">
                          {v.deviceName}
                          {isMe ? ' (You)' : ''}
                        </p>
                        <p className="font-mono text-[11px] text-slate-500 tabular-nums dark:text-slate-400">
                          {formatPin(v.pin)} · {v.joinedAt} · {camOn ? 'Camera live' : 'Camera off'}
                          {camOn ? (micOn ? ' · Mic on' : ' · Mic muted') : ''}
                        </p>
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>
          </div>
        </div>
      </section>
    );
  }

  // Host view: Full Viewer Cameras + Audio Grid
  return (
    <section className="flex flex-1 flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
        <div>
          <h1 className="text-lg font-bold tracking-tight text-slate-900 dark:text-slate-100">
            Meeting Gallery ({viewers.length})
          </h1>
          <p className="mt-0.5 font-mono text-xs text-slate-500 tabular-nums dark:text-slate-400">
            PIN {formatPin(hostPin)} · {activeCamCount}{' '}
            {activeCamCount === 1 ? 'camera' : 'cameras'} live · All viewers muted by default
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {viewers.length > 0 && (
            <>
              {hasMissingCams && (
                <button
                  type="button"
                  onClick={handleRequestAllCams}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3 py-2 text-xs font-semibold text-white hover:bg-blue-700 whitespace-nowrap"
                >
                  <Video className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Request All Cams</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => onSetAllViewerMics(allMicsMutedByHost)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800 whitespace-nowrap"
              >
                {allMicsMutedByHost ? (
                  <MicOff className="h-3.5 w-3.5 text-red-500" aria-hidden="true" />
                ) : (
                  <Mic className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
                )}
                <span>{allMicsMutedByHost ? 'Unmute All Mics' : 'Mute All Mics'}</span>
              </button>
              <button
                type="button"
                onClick={onToggleMuteAllViewers}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800 whitespace-nowrap"
              >
                {allMuted ? (
                  <VolumeX className="h-3.5 w-3.5 text-red-500" aria-hidden="true" />
                ) : (
                  <Volume2 className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
                )}
                <span>{allMuted ? 'Unmute Speakers' : 'Mute Speakers'}</span>
              </button>
            </>
          )}
          <button
            type="button"
            onClick={onGoToCast}
            className="inline-flex items-center gap-2 rounded-lg border border-slate-200 px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800 whitespace-nowrap"
          >
            <Camera className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Share Screen</span>
          </button>
        </div>
      </div>

      {/* Pending Mic Requests Queue */}
      {pendingMicViewers.length > 0 && (
        <div className="flex flex-col gap-2.5 rounded-xl border border-amber-300 bg-amber-50 p-4 dark:border-amber-800/70 dark:bg-amber-950/35">
          <p className="text-xs font-semibold text-amber-900 dark:text-amber-200">
            Mic Requests ({pendingMicViewers.length})
          </p>
          <div className="flex flex-col gap-2">
            {pendingMicViewers.map((v) => (
              <div
                key={v.clientId}
                className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-200 bg-white px-3 py-2 dark:border-amber-900/60 dark:bg-slate-900"
              >
                <div className="flex min-w-0 items-center gap-2">
                  <Mic className="h-3.5 w-3.5 shrink-0 text-amber-600 dark:text-amber-400" aria-hidden="true" />
                  <span className="truncate text-xs font-medium text-slate-900 dark:text-slate-100">
                    {v.deviceName} is requesting to open their mic
                  </span>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => onSetViewerMic(v.clientId, true)}
                    className="rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700"
                  >
                    Approve
                  </button>
                  <button
                    type="button"
                    onClick={() => onDenyViewerMic(v.clientId)}
                    className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                  >
                    Deny
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Optional Spotlight Card when Host zooms in on one viewer's camera */}
      {spotlightViewer && (
        <div className="overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between border-b border-slate-100 px-4 py-2.5 dark:border-slate-800">
            <div className="flex items-center gap-2 text-xs">
              <span className="font-semibold text-slate-900 dark:text-slate-100">
                {spotlightViewer.deviceName}
              </span>
              <span className="text-slate-300 dark:text-slate-700" aria-hidden="true">
                ·
              </span>
              <span className="font-mono text-slate-500 tabular-nums dark:text-slate-400">
                PIN {formatPin(spotlightViewer.pin)}
              </span>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() =>
                  onSetViewerMic(spotlightViewer.clientId, spotlightViewer.hostMicAllowed !== true)
                }
                className="inline-flex items-center gap-1 rounded-md border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
              >
                {spotlightViewer.hostMicAllowed !== true ? (
                  <MicOff className="h-3.5 w-3.5 text-red-500" aria-hidden="true" />
                ) : (
                  <Mic className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
                )}
                <span>{spotlightViewer.hostMicAllowed !== true ? 'Approve Mic' : 'Mute Mic'}</span>
              </button>
              <button
                type="button"
                onClick={() => onToggleMuteViewer(spotlightViewer.clientId)}
                className="inline-flex items-center gap-1 rounded-md border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
              >
                {mutedViewers[spotlightViewer.clientId] ? (
                  <VolumeX className="h-3.5 w-3.5 text-red-500" aria-hidden="true" />
                ) : (
                  <Volume2 className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
                )}
                <span>{mutedViewers[spotlightViewer.clientId] ? 'Speaker Off' : 'Speaker On'}</span>
              </button>
              <button
                type="button"
                onClick={() => setSpotlightId(null)}
                className="inline-flex items-center gap-1 rounded-md border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
              >
                <Minimize2 className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Close Spotlight</span>
              </button>
            </div>
          </div>
          <div className="aspect-video max-h-[55vh] w-full bg-slate-950">
            <LiveVideoTile
              stream={viewerCamStreams[spotlightViewer.clientId] || null}
              relayFrame={viewerCamFrames[spotlightViewer.clientId] || null}
              deviceName={spotlightViewer.deviceName}
              deviceType={spotlightViewer.deviceType}
            />
          </div>
        </div>
      )}

      {viewers.length === 0 ? (
        <div className="flex flex-1 flex-col items-center justify-center rounded-xl border border-slate-200 bg-white p-10 text-center dark:border-slate-800 dark:bg-slate-900">
          <Users className="h-8 w-8 text-slate-400" aria-hidden="true" />
          <h2 className="mt-3 text-sm font-semibold text-slate-900 dark:text-slate-100">
            Waiting for viewers to join
          </h2>
          <p className="mt-1 max-w-md text-xs leading-relaxed text-slate-500 dark:text-slate-400">
            Ask participants to scan your QR code or enter PIN{' '}
            <span className="font-mono font-semibold text-slate-800 dark:text-slate-200">
              {formatPin(hostPin)}
            </span>{' '}
            and tap Watch. Their camera and audio feeds will appear right here.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {viewers.map((v) => {
            const camStream = viewerCamStreams[v.clientId] || null;
            const camFrame = viewerCamFrames[v.clientId] || null;
            const hasLiveVideo = Boolean(camStream || camFrame);
            const hasAudioTrack = Boolean(camStream && camStream.getAudioTracks().length > 0);
            const isSpeakerMuted = Boolean(mutedViewers[v.clientId]);
            const wasRequested = Boolean(requestedIds[v.clientId]);

            return (
              <article
                key={v.clientId}
                className={`overflow-hidden rounded-xl border bg-white dark:bg-slate-900 ${
                  v.micRequested
                    ? 'border-amber-400 dark:border-amber-600'
                    : 'border-slate-200 dark:border-slate-800'
                }`}
              >
                <div className="relative aspect-video w-full bg-slate-950">
                  <LiveVideoTile
                    stream={camStream}
                    relayFrame={camFrame}
                    deviceName={v.deviceName}
                    deviceType={v.deviceType}
                  />

                  {hasLiveVideo && (
                    <button
                      type="button"
                      onClick={() =>
                        setSpotlightId((cur) => (cur === v.clientId ? null : v.clientId))
                      }
                      aria-label={`Spotlight ${v.deviceName}`}
                      title="Expand camera"
                      className="absolute top-2.5 right-2.5 inline-flex h-8 w-8 items-center justify-center rounded-lg bg-slate-950/70 text-white backdrop-blur-sm hover:bg-slate-900"
                    >
                      <Maximize2 className="h-3.5 w-3.5" />
                    </button>
                  )}

                  {!hasLiveVideo && (
                    <div className="absolute inset-x-0 bottom-10 flex justify-center">
                      <button
                        type="button"
                        disabled={wasRequested}
                        onClick={() => handleRequestCam(v.clientId)}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900/90 px-3 py-1.5 text-xs font-medium text-slate-200 transition-colors hover:bg-slate-800 disabled:opacity-60"
                      >
                        <Video className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>{wasRequested ? 'Request Sent' : 'Request Camera'}</span>
                      </button>
                    </div>
                  )}

                  {/* Zoom-style bottom-left name & mic indicator overlay */}
                  <div className="pointer-events-none absolute bottom-2 left-2 flex max-w-[calc(100%-1rem)] items-center gap-1.5 rounded bg-black/70 px-2 py-1 text-[11px] font-medium text-white backdrop-blur-sm">
                    {v.micRequested ? (
                      <Mic className="h-3 w-3 shrink-0 text-amber-400" aria-hidden="true" />
                    ) : v.hostMicAllowed === true ? (
                      <Mic className="h-3 w-3 shrink-0 text-emerald-400" aria-hidden="true" />
                    ) : (
                      <MicOff className="h-3 w-3 shrink-0 text-red-400" aria-hidden="true" />
                    )}
                    <span className="truncate">{v.deviceName}</span>
                    {v.micRequested && (
                      <span className="shrink-0 text-[10px] font-semibold text-amber-300">
                        · Ask Mic
                      </span>
                    )}
                  </div>
                </div>

                <div className="flex items-center justify-between gap-2 px-4 py-3">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold text-slate-900 dark:text-slate-100">
                      {v.deviceName}
                    </p>
                    <p className="mt-0.5 font-mono text-[11px] text-slate-500 tabular-nums dark:text-slate-400">
                      {formatPin(v.pin)} · {v.joinedAt} ·{' '}
                      {hasLiveVideo
                        ? v.micActive
                          ? 'Cam & Mic live'
                          : hasAudioTrack
                            ? 'Mic muted'
                            : 'Cam live'
                        : 'Camera off'}
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    {v.micRequested ? (
                      <>
                        <button
                          type="button"
                          onClick={() => onSetViewerMic(v.clientId, true)}
                          className="inline-flex h-8 items-center rounded-lg bg-emerald-600 px-2.5 text-xs font-semibold text-white hover:bg-emerald-700"
                        >
                          Approve
                        </button>
                        <button
                          type="button"
                          onClick={() => onDenyViewerMic(v.clientId)}
                          className="inline-flex h-8 items-center rounded-lg border border-slate-200 px-2 text-xs font-medium text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                        >
                          Deny
                        </button>
                      </>
                    ) : (
                      <button
                        type="button"
                        onClick={() => onSetViewerMic(v.clientId, v.hostMicAllowed !== true)}
                        title={
                          v.hostMicAllowed !== true
                            ? `Allow ${v.deviceName}'s mic`
                            : `Mute ${v.deviceName}'s mic`
                        }
                        aria-label={
                          v.hostMicAllowed !== true
                            ? `Unmute ${v.deviceName}'s microphone`
                            : `Mute ${v.deviceName}'s microphone`
                        }
                        className={`inline-flex h-8 w-8 items-center justify-center rounded-lg border ${
                          v.hostMicAllowed !== true
                            ? 'border-red-200 bg-red-50 text-red-600 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-400'
                            : 'border-slate-200 text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800'
                        }`}
                      >
                        {v.hostMicAllowed !== true ? (
                          <MicOff className="h-3.5 w-3.5" />
                        ) : (
                          <Mic className="h-3.5 w-3.5 text-emerald-600" />
                        )}
                      </button>
                    )}
                    {hasAudioTrack && (
                      <button
                        type="button"
                        onClick={() => onToggleMuteViewer(v.clientId)}
                        title={
                          isSpeakerMuted
                            ? `Unmute speaker for ${v.deviceName}`
                            : `Mute speaker for ${v.deviceName}`
                        }
                        aria-label={
                          isSpeakerMuted
                            ? `Unmute speaker for ${v.deviceName}`
                            : `Mute speaker for ${v.deviceName}`
                        }
                        className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                      >
                        {isSpeakerMuted ? (
                          <VolumeX className="h-3.5 w-3.5 text-red-500" />
                        ) : (
                          <Volume2 className="h-3.5 w-3.5 text-emerald-600" />
                        )}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => onKickViewer(v.clientId)}
                      aria-label={`Remove ${v.deviceName}`}
                      className="inline-flex h-8 items-center gap-1 rounded-lg border border-slate-200 px-2.5 text-xs font-medium text-slate-600 hover:border-red-200 hover:bg-red-50 hover:text-red-600 dark:border-slate-700 dark:text-slate-300 dark:hover:border-red-900 dark:hover:bg-red-950/40 dark:hover:text-red-400"
                    >
                      <X className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Remove</span>
                    </button>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}
