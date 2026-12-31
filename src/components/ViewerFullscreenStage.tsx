import { useEffect, useRef, useState } from 'react';
import {
  Maximize2,
  Mic,
  MicOff,
  Minimize2,
  Monitor,
  RefreshCw,
  RotateCw,
  VideoOff,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type {
  AnnotationStroke,
  RelayFrame,
  StrokePoint,
} from '../types/myview';
import { AnnotationCanvas } from './AnnotationCanvas';

interface ViewerFullscreenStageProps {
  connected: boolean;
  joined: boolean;
  left: boolean;
  offlineReason: string | null;
  requestingCam: boolean;
  hostName: string | null;
  hostLive: boolean;
  viewerName: string;
  onChangeViewerName: (name: string) => void;
  onJoinWithCamera: (name: string) => void;
  onLeave: () => void;
  stream: MediaStream | null;
  relayFrame: RelayFrame | null;
  clientId: string;
  strokes: AnnotationStroke[];
  remoteLaser: StrokePoint | null;
  localCamStream: MediaStream | null;
  camFacingMode: 'user' | 'environment';
  micMuted: boolean;
  micRequestPending: boolean;
  micDeniedNotice?: boolean;
  onRequestMic: (cancel?: boolean) => void;
  onDismissMicDenied?: () => void;
  onSwitchMyCamera: (facing: 'user' | 'environment') => void;
  errorMessage?: string | null;
  onClearError?: () => void;
}

type WebkitVideoElement = HTMLVideoElement & {
  webkitEnterFullscreen?: () => void;
};

export function ViewerFullscreenStage({
  connected,
  joined,
  left,
  offlineReason,
  requestingCam,
  hostName,
  hostLive,
  viewerName,
  onChangeViewerName,
  onJoinWithCamera,
  onLeave,
  stream,
  relayFrame,
  clientId,
  strokes,
  remoteLaser,
  localCamStream,
  camFacingMode,
  micMuted,
  micRequestPending,
  micDeniedNotice,
  onRequestMic,
  onDismissMicDenied,
  onSwitchMyCamera,
  errorMessage,
  onClearError,
}: ViewerFullscreenStageProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const selfCamRef = useRef<HTMLVideoElement | null>(null);

  const [muted, setMuted] = useState(true);
  const [objectFit, setObjectFit] = useState<'contain' | 'cover'>('contain');
  const [rotation, setRotation] = useState<0 | 90 | 180 | 270>(0);
  const [showControls, setShowControls] = useState(true);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [nameError, setNameError] = useState<string | null>(null);

  const hasVisual = Boolean(stream || relayFrame);
  const isSideways = rotation === 90 || rotation === 270;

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

  useEffect(() => {
    const camVideo = selfCamRef.current;
    if (!camVideo) return;
    if (localCamStream) {
      camVideo.srcObject = localCamStream;
      camVideo.play().catch(() => {});
    } else {
      camVideo.srcObject = null;
    }
  }, [localCamStream]);

  useEffect(() => {
    const onFsChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  const handleToggleFullscreen = async () => {
    const el = containerRef.current;
    const video = videoRef.current as WebkitVideoElement | null;
    try {
      if (document.fullscreenElement) {
        await document.exitFullscreen();
      } else if (el && typeof el.requestFullscreen === 'function') {
        await el.requestFullscreen();
      } else if (video && typeof video.webkitEnterFullscreen === 'function') {
        video.webkitEnterFullscreen();
      }
    } catch {
      if (video && typeof video.webkitEnterFullscreen === 'function') {
        try {
          video.webkitEnterFullscreen();
        } catch {
          // Ignore fullscreen error
        }
      }
    }
  };

  const handleSubmitEntry = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = viewerName.trim();
    if (!cleaned) {
      setNameError('Please enter your name before watching.');
      return;
    }
    setNameError(null);
    onJoinWithCamera(cleaned);
  };

  // Left state: immediately locked out with zero studio chrome
  if (left) {
    return (
      <div className="fixed inset-0 flex h-[100svh] w-full flex-col items-center justify-center bg-slate-950 px-6 text-center text-slate-100 sm:h-[100dvh]">
        <Monitor className="h-9 w-9 text-slate-500" aria-hidden="true" />
        <p className="mt-4 text-base font-semibold">You left the stream</p>
        <p className="mt-1.5 max-w-xs text-xs leading-relaxed text-slate-400">
          Disconnected. You can close this tab or browser now.
        </p>
      </div>
    );
  }

  // Offline state when camera permission is denied/revoked or camera is turned off
  if (offlineReason && !joined) {
    return (
      <div className="fixed inset-0 flex h-[100svh] w-full flex-col items-center justify-center bg-slate-950 px-6 text-center text-slate-100 sm:h-[100dvh]">
        <VideoOff className="h-10 w-10 text-red-400" aria-hidden="true" />
        <p className="mt-4 text-base font-semibold text-white">Offline</p>
        <p className="mt-1.5 max-w-xs text-xs leading-relaxed text-slate-300">
          {offlineReason}
        </p>
        <p className="mt-2 max-w-xs text-[11px] leading-relaxed text-slate-400">
          Allow camera permission in your browser settings, then try again to watch the live video.
        </p>
        <form onSubmit={handleSubmitEntry} className="mt-6 flex w-full max-w-xs flex-col gap-3">
          <input
            type="text"
            maxLength={36}
            value={viewerName}
            onChange={(e) => {
              onChangeViewerName(e.target.value);
              if (nameError) setNameError(null);
            }}
            placeholder="Your name (required)"
            aria-label="Your name"
            className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3.5 py-2.5 text-sm text-slate-100 placeholder:text-slate-500 focus:border-blue-500 focus:outline-none"
          />
          {nameError && <p className="text-left text-xs text-red-400">{nameError}</p>}
          <button
            type="submit"
            disabled={!connected || requestingCam}
            className="w-full rounded-lg bg-blue-600 px-6 py-2.5 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
          >
            {requestingCam ? 'Requesting camera...' : 'Allow Camera & Try Again'}
          </button>
        </form>
      </div>
    );
  }

  // Mandatory Name + Camera Permission Entry Gate / Connecting screen
  if (!hasVisual) {
    return (
      <div className="fixed inset-0 flex h-[100svh] w-full flex-col items-center justify-center bg-slate-950 px-6 text-center text-slate-100 sm:h-[100dvh]">
        <Monitor className="h-10 w-10 text-slate-500" aria-hidden="true" />
        {joined ? (
          <>
            <p className="mt-4 text-base font-semibold">
              Loading {hostName || 'Host'}&apos;s video...
            </p>
            <p className="mt-1.5 max-w-xs text-xs leading-relaxed text-slate-400">
              Connected. Full-screen video will appear here in a moment.
            </p>
            <button
              type="button"
              onClick={onLeave}
              className="mt-6 rounded-lg bg-red-600 px-5 py-2.5 text-xs font-semibold text-white hover:bg-red-700"
            >
              Leave
            </button>
          </>
        ) : (
          <form onSubmit={handleSubmitEntry} className="mt-4 flex w-full max-w-xs flex-col items-center">
            <p className="text-base font-semibold">
              {!connected
                ? 'Connecting...'
                : hostLive
                  ? `${hostName || 'Host'} is live now`
                  : hostName
                    ? `Waiting for ${hostName} to share`
                    : 'Join Live View'}
            </p>
            <p className="mt-1.5 text-xs leading-relaxed text-slate-400">
              Enter your name to watch. Your camera opens automatically on entry and your microphone stays OFF until the host approves your request.
            </p>

            {errorMessage && (
              <button
                type="button"
                onClick={onClearError}
                className="mt-4 w-full rounded-lg border border-red-800/80 bg-red-950/60 px-3 py-2 text-xs text-red-200"
              >
                {errorMessage}
              </button>
            )}

            <div className="mt-5 flex w-full flex-col gap-1.5 text-left">
              <label htmlFor="viewer-name-input" className="text-[11px] font-medium text-slate-300">
                Your name (required)
              </label>
              <input
                id="viewer-name-input"
                type="text"
                required
                maxLength={36}
                autoFocus
                value={viewerName}
                onChange={(e) => {
                  onChangeViewerName(e.target.value);
                  if (nameError) setNameError(null);
                }}
                placeholder="Enter your full name or nickname"
                className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3.5 py-2.5 text-sm text-slate-100 placeholder:text-slate-500 focus:border-blue-500 focus:outline-none"
              />
              {nameError && <p className="text-xs text-red-400">{nameError}</p>}
            </div>

            <button
              type="submit"
              disabled={!connected || requestingCam}
              className="mt-4 w-full rounded-lg bg-blue-600 px-6 py-2.5 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
            >
              {requestingCam ? 'Allow camera to enter...' : 'Enter & Watch'}
            </button>
            <p className="mt-2.5 text-[11px] text-slate-500">
              Tap Request Mic anytime while watching if you want to speak.
            </p>
          </form>
        )}
      </div>
    );
  }

  // Live full-screen fit-to-screen viewer player
  return (
    <div
      ref={containerRef}
      className="fixed inset-0 h-[100svh] w-full overflow-hidden bg-black text-white select-none sm:h-[100dvh]"
    >
      {/* Safe-area padded fit-to-screen stage so notches/home bars never clip video */}
      <div
        role="button"
        tabIndex={0}
        aria-label="Toggle video controls"
        onClick={() => setShowControls((v) => !v)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            setShowControls((v) => !v);
          }
        }}
        className="relative flex h-full w-full items-center justify-center overflow-hidden pt-[env(safe-area-inset-top)] pr-[env(safe-area-inset-right)] pb-[env(safe-area-inset-bottom)] pl-[env(safe-area-inset-left)]"
      >
        <div
          className={`relative flex items-center justify-center ${
            isSideways ? 'h-[100vw] w-[100svh] shrink-0 sm:w-[100dvh]' : 'h-full w-full'
          }`}
          style={{
            transform: rotation !== 0 ? `rotate(${rotation}deg)` : undefined,
          }}
        >
          {stream ? (
            <video
              ref={videoRef}
              autoPlay
              playsInline
              muted={muted}
              className={`h-full w-full max-h-full max-w-full ${
                objectFit === 'contain' ? 'object-contain' : 'object-cover'
              }`}
            />
          ) : relayFrame ? (
            <img
              src={relayFrame.dataUrl}
              alt="Live shared video"
              referrerPolicy="no-referrer"
              className={`h-full w-full max-h-full max-w-full ${
                objectFit === 'contain' ? 'object-contain' : 'object-cover'
              }`}
            />
          ) : null}

          <AnnotationCanvas
            strokes={strokes}
            remoteLaser={remoteLaser}
            activeTool="cursor"
            color="#EF4444"
            strokeWidth={4}
            authorId={clientId || 'viewer'}
            interactive={false}
            onCommitStroke={() => {}}
            onLaserMove={() => {}}
          />
        </div>
      </div>

      {/* Minimal Top Overlay */}
      <div
        className={`pointer-events-none absolute inset-x-0 top-0 flex items-center justify-between gap-3 bg-gradient-to-b from-black/75 to-transparent px-4 pt-[max(0.75rem,env(safe-area-inset-top))] pb-6 transition-opacity duration-200 ${
          showControls ? 'opacity-100' : 'opacity-0'
        }`}
      >
        <span className="truncate text-xs font-semibold tracking-tight text-white/95">
          {hostName ? `Watching ${hostName}` : 'Live View'}
        </span>
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onLeave();
          }}
          className="pointer-events-auto rounded-lg bg-red-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-red-700 whitespace-nowrap shrink-0"
        >
          Leave
        </button>
      </div>

      {/* Subtle notice if Host declined mic request */}
      {micDeniedNotice && (
        <div
          onClick={(e) => e.stopPropagation()}
          className="absolute top-[max(3.5rem,calc(env(safe-area-inset-top)+3rem))] left-1/2 z-10 flex -translate-x-1/2 items-center gap-3 rounded-lg border border-red-800/80 bg-red-950/90 px-3.5 py-2 text-xs text-red-100 shadow-lg"
        >
          <span className="whitespace-nowrap">Host declined your mic request.</span>
          {onDismissMicDenied && (
            <button
              type="button"
              onClick={onDismissMicDenied}
              className="font-semibold text-red-200 underline-offset-2 hover:underline"
            >
              OK
            </button>
          )}
        </div>
      )}

      {/* Corner Self-Camera Preview */}
      {localCamStream && (
        <div className="pointer-events-none absolute right-3 bottom-[max(4.5rem,calc(env(safe-area-inset-bottom)+3.75rem))] w-20 overflow-hidden rounded-lg border border-white/25 bg-slate-900 shadow-lg sm:w-32">
          <video
            ref={selfCamRef}
            autoPlay
            playsInline
            muted
            className={`aspect-video w-full object-cover ${camFacingMode === 'user' ? '-scale-x-100' : ''}`}
          />
        </div>
      )}

      {/* Minimal Bottom Floating Controls (Mic is strictly Host-controlled) */}
      <div
        onClick={(e) => e.stopPropagation()}
        className={`absolute inset-x-0 bottom-0 flex flex-wrap items-center justify-between gap-2 bg-gradient-to-t from-black/80 to-transparent px-3 pt-6 pb-[max(0.75rem,env(safe-area-inset-bottom))] transition-opacity duration-200 sm:px-4 ${
          showControls ? 'opacity-100' : 'pointer-events-none opacity-0'
        }`}
      >
        <div className="flex items-center gap-1.5">
          {!micMuted ? (
            <span className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-emerald-600/90 px-2.5 text-[11px] font-semibold text-white whitespace-nowrap">
              <Mic className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Mic Live</span>
            </span>
          ) : (
            <button
              type="button"
              onClick={() => onRequestMic(micRequestPending)}
              aria-label={micRequestPending ? 'Cancel microphone request' : 'Request microphone access'}
              className={`inline-flex h-9 items-center gap-1.5 rounded-lg px-2.5 text-xs font-medium whitespace-nowrap transition-colors ${
                micRequestPending
                  ? 'bg-amber-500 text-slate-950 hover:bg-amber-400'
                  : 'bg-white/15 text-white hover:bg-white/25'
              }`}
            >
              <MicOff className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{micRequestPending ? 'Requested...' : 'Request Mic'}</span>
            </button>
          )}

          {localCamStream && (
            <button
              type="button"
              onClick={() => onSwitchMyCamera(camFacingMode === 'user' ? 'environment' : 'user')}
              aria-label="Switch front or rear camera"
              title="Switch camera"
              className="inline-flex h-9 items-center gap-1 rounded-lg bg-white/15 px-2.5 text-xs font-medium text-white hover:bg-white/25 whitespace-nowrap"
            >
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
              <span className="hidden sm:inline">
                {camFacingMode === 'user' ? 'Rear' : 'Front'}
              </span>
            </button>
          )}
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setMuted((m) => !m)}
            aria-label={muted ? 'Unmute stream audio' : 'Mute stream audio'}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-white/15 px-2.5 text-xs font-medium text-white hover:bg-white/25 whitespace-nowrap"
          >
            {muted ? (
              <VolumeX className="h-3.5 w-3.5" aria-hidden="true" />
            ) : (
              <Volume2 className="h-3.5 w-3.5" aria-hidden="true" />
            )}
            <span className="hidden sm:inline">{muted ? 'Muted' : 'Audio'}</span>
          </button>

          <button
            type="button"
            onClick={() => setRotation((r) => (((r + 90) % 360) as 0 | 90 | 180 | 270))}
            aria-label="Rotate video 90 degrees"
            title="Rotate video"
            className="inline-flex h-9 w-9 items-center justify-center rounded-lg bg-white/15 text-white hover:bg-white/25"
          >
            <RotateCw className="h-3.5 w-3.5" aria-hidden="true" />
          </button>

          <button
            type="button"
            onClick={() => setObjectFit((o) => (o === 'contain' ? 'cover' : 'contain'))}
            className="inline-flex h-9 items-center rounded-lg bg-white/15 px-2.5 text-xs font-medium text-white hover:bg-white/25 whitespace-nowrap"
          >
            {objectFit === 'contain' ? 'Fit' : 'Fill'}
          </button>

          <button
            type="button"
            onClick={handleToggleFullscreen}
            aria-label={isFullscreen ? 'Exit fullscreen' : 'Enter fullscreen'}
            className="inline-flex h-9 w-9 items-center justify-center rounded-lg bg-white/15 text-white hover:bg-white/25"
          >
            {isFullscreen ? (
              <Minimize2 className="h-3.5 w-3.5" aria-hidden="true" />
            ) : (
              <Maximize2 className="h-3.5 w-3.5" aria-hidden="true" />
            )}
          </button>
        </div>
      </div>
    </div>
  );
}
