import { useEffect, useRef, useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import {
  Camera,
  FlipHorizontal,
  Maximize2,
  Mic,
  MicOff,
  Minimize2,
  Monitor,
  PenTool,
  PictureInPicture2,
  RefreshCw,
  RotateCw,
  Square,
  Video,
  VideoOff,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type {
  AnnotationStroke,
  AnnotationTool,
  CaptureItem,
  RelayFrame,
  RoomViewer,
  StreamStats,
  StrokePoint,
  TransportMode,
} from '../types/myview';
import { AnnotationCanvas, type AnnotationCanvasHandle } from './AnnotationCanvas';
import { AnnotationToolbar } from './AnnotationToolbar';

interface MirrorStageProps {
  pin: string;
  inviteOrigin?: string;
  deviceName: string;
  peerName: string | null;
  viewers?: RoomViewer[];
  isViewer?: boolean;
  viewerJoined?: boolean;
  viewerConnected?: boolean;
  viewerInvitePin?: string;
  viewerHostName?: string | null;
  viewerHostLive?: boolean;
  viewerLeft?: boolean;
  onViewerJoin?: () => void;
  onExitViewerMode?: () => void;
  onChangeDeviceName?: (name: string) => void;
  localCamStream?: MediaStream | null;
  camFacingMode?: 'user' | 'environment';
  micMuted?: boolean;
  camRequestedBy?: string | null;
  onStartMyCamera?: (facing?: 'user' | 'environment') => void;
  onSwitchMyCamera?: (facing: 'user' | 'environment') => void;
  onStopMyCamera?: () => void;
  onDismissCamRequest?: () => void;
  stream: MediaStream | null;
  relayFrame: RelayFrame | null;
  transportMode: TransportMode;
  isLocalPreview: boolean;
  connectionState: RTCPeerConnectionState | 'idle';
  streamStats: StreamStats | null;
  clientId: string;
  strokes: AnnotationStroke[];
  remoteLaser: StrokePoint | null;
  onCommitStroke: (stroke: AnnotationStroke) => void;
  onUndoStroke: () => void;
  onClearStrokes: () => void;
  onLaserMove: (point: StrokePoint | null) => void;
  onStartLocalPreview: () => void;
  onGoToCast: () => void;
  onEndSession: () => void;
  onAddCapture: (item: CaptureItem) => void;
  darkMode: boolean;
  onToggleDarkMode: () => void;
}

function formatPin(pin: string): string {
  if (pin.length !== 6) return pin || '------';
  return `${pin.slice(0, 3)} ${pin.slice(3, 6)}`;
}

function formatDuration(seconds: number): string {
  const m = Math.floor(seconds / 60)
    .toString()
    .padStart(2, '0');
  const s = (seconds % 60).toString().padStart(2, '0');
  return `${m}:${s}`;
}

export function MirrorStage({
  pin,
  inviteOrigin,
  deviceName,
  peerName,
  viewers,
  isViewer,
  viewerJoined = false,
  viewerConnected = true,
  viewerInvitePin = '',
  viewerHostName = null,
  viewerHostLive = false,
  viewerLeft = false,
  onViewerJoin,
  onExitViewerMode,
  onChangeDeviceName,
  localCamStream,
  camFacingMode = 'user',
  micMuted = true,
  camRequestedBy,
  onStartMyCamera,
  onSwitchMyCamera,
  onStopMyCamera,
  onDismissCamRequest,
  stream,
  relayFrame,
  transportMode,
  isLocalPreview,
  connectionState,
  streamStats,
  clientId,
  strokes,
  remoteLaser,
  onCommitStroke,
  onUndoStroke,
  onClearStrokes,
  onLaserMove,
  onStartLocalPreview,
  onGoToCast,
  onEndSession,
  onAddCapture,
  darkMode,
  onToggleDarkMode,
}: MirrorStageProps) {
  const stageContainerRef = useRef<HTMLDivElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const selfCamVideoRef = useRef<HTMLVideoElement | null>(null);
  const relayImgRef = useRef<HTMLImageElement | null>(null);
  const annotationRef = useRef<AnnotationCanvasHandle | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const recordedChunksRef = useRef<Blob[]>([]);
  const recordStartRef = useRef<number>(0);

  const [muted, setMuted] = useState(true);
  const [rotation, setRotation] = useState<0 | 90 | 180 | 270>(0);
  const [flipped, setFlipped] = useState(false);
  const [objectFit, setObjectFit] = useState<'contain' | 'cover'>('contain');
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [showAnnotate, setShowAnnotate] = useState(false);
  const [activeTool, setActiveTool] = useState<AnnotationTool>('pen');
  const [color, setColor] = useState('#EF4444');
  const [strokeWidth, setStrokeWidth] = useState(6);
  const [isRecording, setIsRecording] = useState(false);
  const [recordSeconds, setRecordSeconds] = useState(0);
  const [captureFlash, setCaptureFlash] = useState(false);

  const effectiveOrigin =
    inviteOrigin || (typeof window !== 'undefined' ? window.location.origin : '');
  const joinUrl =
    effectiveOrigin && pin ? `${effectiveOrigin.replace(/\/$/, '')}/watch/${pin}` : '';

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
    const camVideo = selfCamVideoRef.current;
    if (!camVideo) return;
    if (localCamStream) {
      camVideo.srcObject = localCamStream;
      camVideo.play().catch(() => {});
    } else {
      camVideo.srcObject = null;
    }
  }, [localCamStream]);

  useEffect(() => {
    const handleFsChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener('fullscreenchange', handleFsChange);
    return () => document.removeEventListener('fullscreenchange', handleFsChange);
  }, []);

  useEffect(() => {
    if (!isRecording) return;
    const timer = window.setInterval(() => {
      setRecordSeconds(Math.floor((Date.now() - recordStartRef.current) / 1000));
    }, 500);
    return () => clearInterval(timer);
  }, [isRecording]);

  // Stop active recording cleanly if stream ends
  useEffect(() => {
    if (!stream && isRecording && recorderRef.current) {
      recorderRef.current.stop();
    }
  }, [stream, isRecording]);

  const handleToggleFullscreen = async () => {
    const el = stageContainerRef.current;
    if (!el) return;
    try {
      if (!document.fullscreenElement) {
        await el.requestFullscreen();
      } else {
        await document.exitFullscreen();
      }
    } catch {
      // Fullscreen unavailable
    }
  };

  const handlePictureInPicture = async () => {
    const video = videoRef.current;
    if (!video || !document.pictureInPictureEnabled) return;
    try {
      if (document.pictureInPictureElement) {
        await document.exitPictureInPicture();
      } else {
        await video.requestPictureInPicture();
      }
    } catch {
      // PiP unavailable
    }
  };

  const handleScreenshot = () => {
    const video = videoRef.current;
    const relayImg = relayImgRef.current;
    let srcWidth = 0;
    let srcHeight = 0;
    let drawSource: CanvasImageSource | null = null;

    if (video && stream && video.videoWidth > 0 && video.videoHeight > 0) {
      srcWidth = video.videoWidth;
      srcHeight = video.videoHeight;
      drawSource = video;
    } else if (relayImg && relayFrame && relayImg.naturalWidth > 0 && relayImg.naturalHeight > 0) {
      srcWidth = relayImg.naturalWidth;
      srcHeight = relayImg.naturalHeight;
      drawSource = relayImg;
    }

    if (!drawSource || srcWidth === 0 || srcHeight === 0) return;

    const canvas = document.createElement('canvas');
    canvas.width = srcWidth;
    canvas.height = srcHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.drawImage(drawSource, 0, 0, canvas.width, canvas.height);
    const annCanvas = annotationRef.current?.getCanvas();
    if (annCanvas && annCanvas.width > 0 && annCanvas.height > 0) {
      ctx.drawImage(annCanvas, 0, 0, canvas.width, canvas.height);
    }

    canvas.toBlob((blob) => {
      if (!blob) return;
      const url = URL.createObjectURL(blob);
      const now = new Date();
      const id = `cap_${Date.now()}`;
      onAddCapture({
        id,
        kind: 'screenshot',
        title: `Mirror Capture ${now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`,
        url,
        mimeType: 'image/png',
        dimensions: `${canvas.width}×${canvas.height}`,
        createdAt: now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }),
      });

      setCaptureFlash(true);
      window.setTimeout(() => setCaptureFlash(false), 180);
    }, 'image/png');
  };

  const handleToggleRecording = () => {
    if (!stream) return;

    if (isRecording && recorderRef.current) {
      recorderRef.current.stop();
      setIsRecording(false);
      return;
    }

    try {
      const mimeType = MediaRecorder.isTypeSupported('video/webm;codecs=vp9')
        ? 'video/webm;codecs=vp9'
        : 'video/webm';
      const recorder = new MediaRecorder(stream, { mimeType });
      recordedChunksRef.current = [];
      recordStartRef.current = Date.now();
      setRecordSeconds(0);

      recorder.ondataavailable = (event) => {
        if (event.data.size > 0) {
          recordedChunksRef.current.push(event.data);
        }
      };

      recorder.onstop = () => {
        const blob = new Blob(recordedChunksRef.current, { type: mimeType });
        const url = URL.createObjectURL(blob);
        const durationSec = Math.max(1, Math.round((Date.now() - recordStartRef.current) / 1000));
        const video = videoRef.current;
        const dims =
          video && video.videoWidth > 0
            ? `${video.videoWidth}×${video.videoHeight}`
            : 'Stream';

        onAddCapture({
          id: `rec_${Date.now()}`,
          kind: 'recording',
          title: `Screen Recording ${new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`,
          url,
          mimeType,
          dimensions: dims,
          durationSec,
          createdAt: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }),
        });
        setIsRecording(false);
      };

      recorder.start(1000);
      recorderRef.current = recorder;
      setIsRecording(true);
    } catch {
      setIsRecording(false);
    }
  };

  const hasActiveVisual = Boolean(stream || relayFrame);

  if (!hasActiveVisual && isViewer) {
    const showConnectingVideo = viewerJoined;
    return (
      <section className="flex flex-1 flex-col gap-4">
        <div className="flex min-h-[72vh] flex-1 flex-col items-center justify-center rounded-xl border border-slate-200 bg-slate-950 px-6 py-12 text-center dark:border-slate-800">
          <Monitor className="h-10 w-10 text-slate-500" aria-hidden="true" />
          {showConnectingVideo ? (
            <>
              <p className="mt-4 text-base font-semibold text-slate-100">
                Loading {peerName || viewerHostName || 'Host'}&apos;s shared video...
              </p>
              <p className="mt-1.5 max-w-sm text-xs leading-relaxed text-slate-400">
                Connected. The live video stream will appear here automatically in a moment.
              </p>
              <button
                type="button"
                onClick={onEndSession}
                className="mt-6 rounded-lg bg-red-600 px-4 py-2 text-xs font-semibold text-white hover:bg-red-700 whitespace-nowrap"
              >
                Leave
              </button>
            </>
          ) : (
            <>
              <p className="mt-4 text-base font-semibold text-slate-100">
                {!viewerConnected
                  ? 'Connecting to broadcast...'
                  : viewerLeft
                    ? 'You left the broadcast'
                    : viewerHostLive
                      ? `${viewerHostName || 'Host'} is live now`
                      : viewerHostName
                        ? `Waiting for ${viewerHostName} to start sharing`
                        : 'Waiting for the host to start sharing'}
              </p>
              <p className="mt-1.5 max-w-sm text-xs leading-relaxed text-slate-400">
                {viewerLeft
                  ? 'Tap below if you want to watch the live video again.'
                  : "Only the host's shared video will appear here once live."}
              </p>
              {onChangeDeviceName && (
                <div className="mt-6 flex w-full max-w-xs flex-col gap-1.5 text-left">
                  <label
                    htmlFor="viewer-display-name"
                    className="text-[11px] font-medium text-slate-400"
                  >
                    Your name (shown to host)
                  </label>
                  <input
                    id="viewer-display-name"
                    type="text"
                    maxLength={36}
                    value={deviceName}
                    onChange={(e) => onChangeDeviceName(e.target.value)}
                    placeholder="Enter your name"
                    className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-slate-100 placeholder:text-slate-500 focus:border-blue-500 focus:outline-none"
                  />
                </div>
              )}
              <div className="mt-5 flex flex-wrap items-center justify-center gap-2.5">
                {viewerInvitePin && (
                  <button
                    type="button"
                    disabled={!viewerConnected}
                    onClick={() => onViewerJoin?.()}
                    className="rounded-lg bg-blue-600 px-5 py-2.5 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-50 whitespace-nowrap"
                  >
                    {viewerLeft ? 'Rejoin Broadcast' : 'Watch Broadcast'}
                  </button>
                )}
                {onExitViewerMode && (
                  <button
                    type="button"
                    onClick={onExitViewerMode}
                    className="rounded-lg border border-slate-700 px-4 py-2.5 text-xs font-medium text-slate-300 hover:bg-slate-800 whitespace-nowrap"
                  >
                    Back to Studio
                  </button>
                )}
              </div>
            </>
          )}
        </div>
      </section>
    );
  }

  if (!hasActiveVisual) {
    return (
      <section className="flex flex-1 flex-col justify-between rounded-xl border border-slate-200 bg-white p-6 sm:p-8 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-100 pb-5 dark:border-slate-800">
          <div>
            <h1 className="text-xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
              Wireless Receiver Stage
            </h1>
            <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
              Waiting for an incoming screen cast on {deviceName}.
            </p>
          </div>

          <button
            type="button"
            onClick={onToggleDarkMode}
            className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
          >
            {darkMode ? 'Light Studio' : 'Dark Theater'}
          </button>
        </div>

        {/* Centered Pairing Focal Anchor */}
        <div className="my-8 grid grid-cols-1 items-center gap-8 md:grid-cols-[1fr_auto]">
          <div className="max-w-lg">
            <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
              Receiver Pairing Code
            </div>
            <div className="mt-2 font-mono text-4xl font-bold tracking-wider text-slate-900 tabular-nums sm:text-5xl dark:text-slate-100">
              {formatPin(pin)}
            </div>

            <ol className="mt-6 space-y-2.5 text-sm text-slate-600 dark:text-slate-300">
              <li>
                <span className="font-mono text-xs font-semibold text-blue-600 dark:text-blue-400">
                  01.
                </span>{' '}
                Scan the QR code with your phone or open MyView on another computer.
              </li>
              <li>
                <span className="font-mono text-xs font-semibold text-blue-600 dark:text-blue-400">
                  02.
                </span>{' '}
                Enter this 6-digit PIN or select <span className="font-medium text-slate-900 dark:text-white">{deviceName}</span> from Online Devices.
              </li>
              <li>
                <span className="font-mono text-xs font-semibold text-blue-600 dark:text-blue-400">
                  03.
                </span>{' '}
                Annotate live, capture screenshots, or record the mirrored display.
              </li>
            </ol>

            <div className="mt-7 flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={onStartLocalPreview}
                className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-4 py-2.5 text-xs font-semibold text-white transition-colors hover:bg-blue-700 whitespace-nowrap"
              >
                <Monitor className="h-4 w-4" aria-hidden="true" />
                <span>Preview Local Screen</span>
              </button>
              <button
                type="button"
                onClick={onGoToCast}
                className="inline-flex items-center gap-2 rounded-lg border border-slate-200 px-4 py-2.5 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800 whitespace-nowrap"
              >
                <span>Cast to Another Device</span>
              </button>
            </div>
          </div>

          {joinUrl && (
            <div className="flex flex-col items-center rounded-xl border border-slate-200 bg-slate-50 p-6 dark:border-slate-800 dark:bg-slate-950/60">
              <div className="rounded-lg bg-white p-3">
                <QRCodeSVG value={joinUrl} size={168} level="M" />
              </div>
              <span className="mt-3 text-xs font-medium text-slate-600 dark:text-slate-400">
                Scan to connect instantly
              </span>
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-4 border-t border-slate-100 pt-4 text-xs text-slate-500 dark:border-slate-800 dark:text-slate-400">
          <span>WebRTC Peer-to-Peer Stream · Synchronized Canvas Annotations</span>
          <span>No driver install required</span>
        </div>
      </section>
    );
  }

  return (
    <section className="flex flex-1 flex-col gap-4">
      {/* Studio Toolbar Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white px-4 py-3 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="font-semibold text-slate-900 dark:text-slate-100">
            {isLocalPreview
              ? 'Local Screen Mirror Preview'
              : isViewer
                ? `Watching ${peerName || 'Host'}`
                : `Mirroring from ${peerName || 'Connected Device'}`}
          </span>
          {streamStats && (
            <>
              <span className="text-slate-300 dark:text-slate-700" aria-hidden="true">
                ·
              </span>
              <span className="font-mono text-slate-600 tabular-nums dark:text-slate-400">
                {streamStats.width}×{streamStats.height}
                {streamStats.frameRate > 0 ? ` · ${streamStats.frameRate} fps` : ''}
                {streamStats.bitrateKbps ? ` · ${streamStats.bitrateKbps} kbps` : ''}
              </span>
            </>
          )}
          {!isLocalPreview && (stream || relayFrame) && (
            <>
              <span className="text-slate-300 dark:text-slate-700" aria-hidden="true">
                ·
              </span>
              <span className="text-slate-600 dark:text-slate-400">
                {relayFrame && !stream
                  ? `Cloud Relay${relayFrame.width ? ` · ${relayFrame.width}×${relayFrame.height}` : ''}`
                  : transportMode === 'local-p2p'
                    ? 'WiFi / LAN Direct'
                    : transportMode === 'internet-p2p'
                      ? 'Internet P2P'
                      : `WebRTC ${connectionState}`}
              </span>
            </>
          )}
          {!isLocalPreview && !isViewer && viewers && viewers.length > 1 && (
            <>
              <span className="text-slate-300 dark:text-slate-700" aria-hidden="true">
                ·
              </span>
              <span className="text-slate-600 dark:text-slate-400">
                {viewers.length} watching
              </span>
            </>
          )}
        </div>

        <div className="flex items-center gap-2">
          {isRecording && (
            <span className="inline-flex items-center gap-1.5 font-mono text-xs font-semibold text-red-600 tabular-nums dark:text-red-400">
              <Square className="h-2.5 w-2.5 fill-current" aria-hidden="true" />
              <span>REC {formatDuration(recordSeconds)}</span>
            </span>
          )}
          {!isViewer && (
            <button
              type="button"
              onClick={onToggleDarkMode}
              className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800 whitespace-nowrap"
            >
              {darkMode ? 'Light Studio' : 'Dark Theater'}
            </button>
          )}
          <button
            type="button"
            onClick={onEndSession}
            className="rounded-lg bg-red-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-red-700 whitespace-nowrap"
          >
            {isViewer ? 'Leave' : 'Disconnect'}
          </button>
        </div>
      </div>

      {/* Host Camera Request Prompt for Viewers */}
      {isViewer && camRequestedBy && !localCamStream && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-blue-200 bg-blue-50 px-4 py-3 text-xs dark:border-blue-900/60 dark:bg-blue-950/40">
          <span className="font-medium text-blue-900 dark:text-blue-200">
            {camRequestedBy} is asking you to turn on your camera so they can see who joined.
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                onStartMyCamera?.('user');
                onDismissCamRequest?.();
              }}
              className="rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-700 whitespace-nowrap"
            >
              Turn On Camera
            </button>
            <button
              type="button"
              onClick={() => onDismissCamRequest?.()}
              className="rounded-lg border border-blue-200 px-3 py-1.5 text-xs font-medium text-blue-800 hover:bg-blue-100 dark:border-blue-800 dark:text-blue-200 dark:hover:bg-blue-900/50 whitespace-nowrap"
            >
              Dismiss
            </button>
          </div>
        </div>
      )}

      {/* Optional Synchronized Annotation Toolbar */}
      {showAnnotate && (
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
      )}

      {/* Video + Annotation Stage */}
      <div
        ref={stageContainerRef}
        className="relative flex min-h-[420px] flex-1 items-center justify-center overflow-hidden rounded-xl border border-slate-200 bg-slate-950 dark:border-slate-800"
      >
        <div
          className="relative flex h-full w-full items-center justify-center transition-transform duration-200"
          style={{
            transform: `rotate(${rotation}deg) scaleX(${flipped ? -1 : 1})`,
          }}
        >
          {stream ? (
            <video
              ref={videoRef}
              autoPlay
              playsInline
              muted={muted}
              className={`${
                isFullscreen ? 'h-full w-full max-h-full max-w-full' : 'max-h-[70vh] w-full'
              } ${objectFit === 'contain' ? 'object-contain' : 'object-cover'}`}
            />
          ) : relayFrame ? (
            <img
              ref={relayImgRef}
              src={relayFrame.dataUrl}
              alt="Relayed mirrored screen"
              referrerPolicy="no-referrer"
              className={`${
                isFullscreen ? 'h-full w-full max-h-full max-w-full' : 'max-h-[70vh] w-full'
              } ${objectFit === 'contain' ? 'object-contain' : 'object-cover'}`}
            />
          ) : null}

          <AnnotationCanvas
            ref={annotationRef}
            strokes={strokes}
            remoteLaser={remoteLaser}
            activeTool={showAnnotate ? activeTool : 'cursor'}
            color={color}
            strokeWidth={strokeWidth}
            authorId={clientId || 'local'}
            interactive={showAnnotate}
            onCommitStroke={onCommitStroke}
            onLaserMove={onLaserMove}
          />
        </div>

        {/* Corner Self-Camera Preview when Viewer shares their camera */}
        {isViewer && localCamStream && (
          <div className="pointer-events-none absolute right-3 bottom-3 w-32 overflow-hidden rounded-lg border border-slate-700 bg-slate-900 shadow-lg sm:w-40">
            <video
              ref={selfCamVideoRef}
              autoPlay
              playsInline
              muted
              className={`aspect-video w-full object-cover ${camFacingMode === 'user' ? '-scale-x-100' : ''}`}
            />
            <div className="bg-slate-950/85 px-2 py-1 text-[10px] font-medium text-slate-200">
              Your Camera · Live
            </div>
          </div>
        )}

        {/* Screenshot visual shutter feedback */}
        {captureFlash && (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 bg-white/40 transition-opacity duration-150"
          />
        )}
      </div>

      {/* Bottom Mirror Controls Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2.5 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-wrap items-center gap-1.5">
          {isViewer && (
            <>
              <button
                type="button"
                onClick={() => {
                  if (localCamStream) {
                    onStopMyCamera?.();
                  } else {
                    onStartMyCamera?.('user');
                  }
                }}
                className={`inline-flex h-9 items-center gap-1.5 rounded-lg px-3 text-xs font-semibold transition-colors whitespace-nowrap ${
                  localCamStream
                    ? 'bg-emerald-600 text-white hover:bg-emerald-700'
                    : 'bg-blue-600 text-white hover:bg-blue-700'
                }`}
              >
                {localCamStream ? (
                  <VideoOff className="h-3.5 w-3.5" aria-hidden="true" />
                ) : (
                  <Video className="h-3.5 w-3.5" aria-hidden="true" />
                )}
                <span>{localCamStream ? 'Cam On' : 'Open Camera'}</span>
              </button>
              {localCamStream && (
                <>
                  <span
                    title="Microphone is controlled by the host only"
                    className={`inline-flex h-9 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-medium whitespace-nowrap ${
                      micMuted
                        ? 'border-red-200 bg-red-50 text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300'
                        : 'border-slate-200 text-slate-700 dark:border-slate-700 dark:text-slate-200'
                    }`}
                  >
                    {micMuted ? (
                      <MicOff className="h-3.5 w-3.5" aria-hidden="true" />
                    ) : (
                      <Mic className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
                    )}
                    <span className="hidden sm:inline">{micMuted ? 'Mic Muted' : 'Mic On'}</span>
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      onSwitchMyCamera?.(camFacingMode === 'user' ? 'environment' : 'user')
                    }
                    title="Switch Front / Rear Camera"
                    className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-200 px-2.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800 whitespace-nowrap"
                  >
                    <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                    <span className="hidden sm:inline">
                      {camFacingMode === 'user' ? 'Rear' : 'Front'}
                    </span>
                  </button>
                </>
              )}
            </>
          )}

          {!isViewer && (
            <>
              <button
                type="button"
                onClick={() => setShowAnnotate((v) => !v)}
                className={`inline-flex h-9 items-center gap-1.5 rounded-lg px-3 text-xs font-medium transition-colors whitespace-nowrap ${
                  showAnnotate
                    ? 'bg-blue-600 text-white'
                    : 'border border-slate-200 text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800'
                }`}
              >
                <PenTool className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Annotate</span>
              </button>

              <button
                type="button"
                onClick={handleScreenshot}
                className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-200 px-3 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800 whitespace-nowrap"
              >
                <Camera className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Screenshot</span>
              </button>

              <button
                type="button"
                onClick={handleToggleRecording}
                className={`inline-flex h-9 items-center gap-1.5 rounded-lg px-3 text-xs font-medium transition-colors whitespace-nowrap ${
                  isRecording
                    ? 'bg-red-600 text-white hover:bg-red-700'
                    : 'border border-slate-200 text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800'
                }`}
              >
                <Video className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{isRecording ? 'Stop Recording' : 'Record'}</span>
              </button>
            </>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => setMuted((m) => !m)}
            title={muted ? 'Unmute audio' : 'Mute audio'}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-200 px-2.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800 whitespace-nowrap"
          >
            {muted ? <VolumeX className="h-3.5 w-3.5" /> : <Volume2 className="h-3.5 w-3.5" />}
            <span className="hidden sm:inline">{muted ? 'Muted' : 'Audio'}</span>
          </button>

          {!isViewer && (
            <>
              <button
                type="button"
                onClick={() => setRotation((r) => (((r + 90) % 360) as 0 | 90 | 180 | 270))}
                title="Rotate 90 degrees"
                className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-200 px-2.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800 whitespace-nowrap"
              >
                <RotateCw className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Rotate</span>
              </button>

              <button
                type="button"
                onClick={() => setFlipped((f) => !f)}
                title="Flip horizontally"
                className={`inline-flex h-9 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-medium whitespace-nowrap ${
                  flipped
                    ? 'border-blue-600 bg-blue-50 text-blue-700 dark:bg-blue-950/40 dark:text-blue-300'
                    : 'border-slate-200 text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800'
                }`}
              >
                <FlipHorizontal className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Flip</span>
              </button>
            </>
          )}

          <button
            type="button"
            onClick={() => setObjectFit((o) => (o === 'contain' ? 'cover' : 'contain'))}
            className="inline-flex h-9 items-center rounded-lg border border-slate-200 px-2.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800 whitespace-nowrap"
          >
            {objectFit === 'contain' ? 'Fit' : 'Fill'}
          </button>

          {!isViewer && (
            <button
              type="button"
              onClick={handlePictureInPicture}
              title="Picture-in-Picture"
              className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              <PictureInPicture2 className="h-3.5 w-3.5" />
            </button>
          )}

          <button
            type="button"
            onClick={handleToggleFullscreen}
            title={isFullscreen ? 'Exit Fullscreen' : 'Fullscreen'}
            className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            {isFullscreen ? <Minimize2 className="h-3.5 w-3.5" /> : <Maximize2 className="h-3.5 w-3.5" />}
          </button>
        </div>
      </div>
    </section>
  );
}
