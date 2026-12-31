import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AlertCircle, Mic, X } from 'lucide-react';
import { CapturesGallery } from './components/CapturesGallery';
import { CastController } from './components/CastController';
import { DeviceSidebar } from './components/DeviceSidebar';
import { MirrorStage } from './components/MirrorStage';
import { OfflineIndicator } from './components/OfflineIndicator';
import { TopBar } from './components/TopBar';
import { ViewerFullscreenStage } from './components/ViewerFullscreenStage';
import { ViewersGridView } from './components/ViewersGridView';
import { WhiteboardView } from './components/WhiteboardView';
import { useMyViewSocket } from './hooks/useMyViewSocket';
import { useViewerCameras } from './hooks/useViewerCameras';
import { useWebRTCStream } from './hooks/useWebRTCStream';
import type {
  CaptureItem,
  CaptureSource,
  DeviceType,
  QualityPreset,
  StudioTab,
} from './types/myview';

function detectDeviceType(): DeviceType {
  if (typeof navigator === 'undefined') return 'desktop';
  const ua = navigator.userAgent.toLowerCase();
  if (/ipad|tablet/.test(ua)) return 'tablet';
  if (/iphone|android|mobile/.test(ua)) return 'mobile';
  return 'desktop';
}

function getDefaultDeviceName(type: DeviceType): string {
  if (type === 'mobile') return 'Phone Sender';
  if (type === 'tablet') return 'Tablet Display';
  return 'Desktop Studio';
}

function ViewerAudioSink({
  stream,
  muted,
}: {
  stream: MediaStream;
  muted: boolean;
}) {
  const audioRef = useRef<HTMLAudioElement | null>(null);

  useEffect(() => {
    const el = audioRef.current;
    if (!el) return;
    el.srcObject = stream;
    el.muted = muted;
    el.volume = muted ? 0 : 1;
    if (!muted) {
      el.play().catch(() => {});
    }
  }, [stream, muted]);

  return <audio ref={audioRef} autoPlay playsInline muted={muted} className="hidden" />;
}

export default function App() {
  const deviceType = useMemo(() => detectDeviceType(), []);

  const [deviceName, setDeviceName] = useState<string>(() => {
    const saved = localStorage.getItem('myview_device_name');
    return saved || getDefaultDeviceName(deviceType);
  });

  const [darkMode, setDarkMode] = useState<boolean>(() => {
    return localStorage.getItem('myview_dark_mode') === 'true';
  });

  const [activeTab, setActiveTab] = useState<StudioTab>('mirror');
  const [invitePin] = useState<string>(() => {
    if (typeof window === 'undefined') return '';
    const pathMatch = window.location.pathname.match(/^\/watch\/(\d{6})\/?$/i);
    const queryJoin = new URLSearchParams(window.location.search).get('join');
    const rawPin = pathMatch?.[1] || queryJoin || '';
    if (rawPin) {
      const cleaned = rawPin.replace(/\D/g, '').slice(0, 6);
      if (cleaned.length === 6) {
        if (!pathMatch) {
          try {
            window.history.replaceState(null, '', `/watch/${cleaned}`);
          } catch {
            // History API restricted
          }
        }
        try {
          window.sessionStorage.setItem('myview_viewer_lock_pin', cleaned);
        } catch {
          // Storage blocked
        }
        return cleaned;
      }
    }
    try {
      const locked = window.sessionStorage.getItem('myview_viewer_lock_pin') || '';
      if (/^\d{6}$/.test(locked)) return locked;
    } catch {
      // Storage blocked
    }
    return '';
  });
  const [viewerLockPin, setViewerLockPin] = useState<string>(invitePin);
  const [joinPinParam, setJoinPinParam] = useState<string>(invitePin);
  const [viewerName, setViewerName] = useState<string>(() => {
    try {
      return localStorage.getItem('myview_viewer_name') || '';
    } catch {
      return '';
    }
  });
  const [viewerLeft, setViewerLeft] = useState<boolean>(false);
  const [viewerOfflineReason, setViewerOfflineReason] = useState<string | null>(null);
  const [requestingViewerCam, setRequestingViewerCam] = useState<boolean>(false);
  const [inviteOrigin, setInviteOrigin] = useState<string>(() =>
    typeof window !== 'undefined' ? window.location.origin : ''
  );
  const [captures, setCaptures] = useState<CaptureItem[]>([]);
  const [mutedViewers, setMutedViewers] = useState<Record<string, boolean>>({});
  const pendingViewerCamRef = useRef<MediaStream | null>(null);
  const isJoinedAsViewerRef = useRef<boolean>(false);
  const handleForceOfflineRef = useRef<(reason: string) => void>(() => {});

  // Pending cast configuration awaiting server `cast:ready` or `broadcast:started`
  const pendingCastRef = useRef<{
    stream: MediaStream;
    quality: QualityPreset;
  } | null>(null);

  // Sync dark mode class on <html>
  useEffect(() => {
    document.documentElement.classList.toggle('dark', darkMode);
    localStorage.setItem('myview_dark_mode', String(darkMode));
  }, [darkMode]);

  useEffect(() => {
    localStorage.setItem('myview_device_name', deviceName);
  }, [deviceName]);

  // Forward declare socket payload sender via ref so WebRTC hooks can use it cleanly
  const socketSendRef = useRef<(payload: Record<string, unknown>) => void>(() => {});
  const stopSocketCastRef = useRef<() => void>(() => {});

  const webrtc = useWebRTCStream({
    sendPayload: useCallback((payload: Record<string, unknown>) => {
      socketSendRef.current(payload);
    }, []),
    onStreamEndedLocally: useCallback(() => {
      stopSocketCastRef.current();
    }, []),
  });

  const viewerCams = useViewerCameras({
    sendPayload: useCallback((payload: Record<string, unknown>) => {
      socketSendRef.current(payload);
    }, []),
    onLocalCamEnded: useCallback(() => {
      if (isJoinedAsViewerRef.current) {
        handleForceOfflineRef.current(
          'Your camera was turned off or revoked. Allow camera access to continue watching.'
        );
      }
    }, []),
  });

  const stopPendingViewerCam = useCallback(() => {
    const stream = pendingViewerCamRef.current;
    if (stream) {
      stream.getTracks().forEach((track) => track.stop());
      pendingViewerCamRef.current = null;
    }
  }, []);

  const socket = useMyViewSocket({
    deviceName,
    deviceType,
    onWebRTCOffer: useCallback(
      (fromId, sdp) => {
        webrtc.handleIncomingOffer(fromId, sdp);
      },
      [webrtc]
    ),
    onWebRTCAnswer: useCallback(
      (fromId, sdp) => {
        webrtc.handleIncomingAnswer(fromId, sdp);
      },
      [webrtc]
    ),
    onWebRTCIce: useCallback(
      (fromId, candidate) => {
        webrtc.handleIncomingIce(fromId, candidate);
      },
      [webrtc]
    ),
    onCamOffer: useCallback(
      (fromId, sdp) => {
        viewerCams.handleIncomingCamOffer(fromId, sdp);
      },
      [viewerCams]
    ),
    onCamAnswer: useCallback(
      (fromId, sdp) => {
        viewerCams.handleIncomingCamAnswer(fromId, sdp);
      },
      [viewerCams]
    ),
    onCamIce: useCallback(
      (fromId, candidate) => {
        viewerCams.handleIncomingCamIce(fromId, candidate);
      },
      [viewerCams]
    ),
    onCamStop: useCallback(
      (fromId) => {
        viewerCams.removeViewerCam(fromId);
      },
      [viewerCams]
    ),
    onHostMicControl: useCallback(
      (enabled) => {
        void viewerCams.applyHostMicControl(enabled);
      },
      [viewerCams]
    ),
    onCastReady: useCallback(
      (peer) => {
        const pending = pendingCastRef.current;
        if (pending) {
          webrtc.startOfferToPeer(peer.id, pending.stream, pending.quality);
          pendingCastRef.current = null;
        }
      },
      [webrtc]
    ),
    onBroadcastStarted: useCallback(
      (_roomId, roomViewers) => {
        const pending = pendingCastRef.current;
        if (pending && roomViewers.length > 0) {
          for (const viewer of roomViewers) {
            webrtc.startOfferToPeer(viewer.clientId, pending.stream, pending.quality);
          }
        }
        pendingCastRef.current = null;
      },
      [webrtc]
    ),
    onViewerJoined: useCallback(
      (viewer) => {
        webrtc.startOfferToPeer(viewer.clientId);
      },
      [webrtc]
    ),
    onViewerLeft: useCallback(
      (viewerId) => {
        webrtc.removePeer(viewerId);
        viewerCams.removeViewerCam(viewerId);
      },
      [viewerCams, webrtc]
    ),
    onCastIncoming: useCallback(
      (peer) => {
        if (/^\d{6}$/.test(peer.pin)) {
          setViewerLockPin(peer.pin);
        } else {
          setViewerLockPin((prev) => prev || 'active');
        }
        setViewerLeft(false);
        setViewerOfflineReason(null);
        setActiveTab('mirror');

        const preacquired = pendingViewerCamRef.current;
        if (preacquired) {
          pendingViewerCamRef.current = null;
          void viewerCams.startMyCamera(peer.id, 'user', false, preacquired);
        } else {
          void viewerCams.startMyCamera(peer.id, 'user', false);
        }
      },
      [viewerCams]
    ),
    onCastEnded: useCallback(() => {
      pendingCastRef.current = null;
      stopPendingViewerCam();
      webrtc.stopAll();
      viewerCams.resetAllViewerCams();
    }, [stopPendingViewerCam, viewerCams, webrtc]),
  });

  socketSendRef.current = socket.sendPayload;
  stopSocketCastRef.current = socket.stopCastSession;

  const isJoinedAsViewerNow = socket.activePeer?.role === 'receiver';
  isJoinedAsViewerRef.current = isJoinedAsViewerNow;

  // Release pre-acquired camera if join failed with a server error (e.g., invalid PIN / host offline)
  useEffect(() => {
    if (socket.socketError && !isJoinedAsViewerNow && pendingViewerCamRef.current) {
      stopPendingViewerCam();
    }
  }, [socket.socketError, isJoinedAsViewerNow, stopPendingViewerCam]);

  const isSessionActive = Boolean(
    socket.activePeer || webrtc.localStream || webrtc.remoteStream
  );

  const handleForceOffline = useCallback(
    (reason: string) => {
      setViewerLeft(false);
      setViewerOfflineReason(reason);
      pendingCastRef.current = null;
      stopPendingViewerCam();
      webrtc.stopAll();
      viewerCams.resetAllViewerCams();
      socket.stopCastSession();
    },
    [socket, stopPendingViewerCam, viewerCams, webrtc]
  );

  handleForceOfflineRef.current = handleForceOffline;

  const handleEndSession = useCallback(() => {
    const leavingViewer = Boolean(viewerLockPin || socket.activePeer?.role === 'receiver');
    if (leavingViewer) {
      setViewerLeft(true);
      setViewerOfflineReason(null);
    }
    pendingCastRef.current = null;
    stopPendingViewerCam();
    webrtc.stopAll();
    viewerCams.resetAllViewerCams();
    socket.stopCastSession();
    if (leavingViewer) {
      try {
        window.close();
      } catch {
        // Browser may block closing non-script-opened tabs; locked left screen remains shown
      }
    }
  }, [socket, stopPendingViewerCam, viewerCams, viewerLockPin, webrtc]);

  const handleExitViewerMode = useCallback(() => {
    if (invitePin) return;
    stopPendingViewerCam();
    setViewerLockPin('');
    setViewerLeft(false);
    setViewerOfflineReason(null);
  }, [invitePin, stopPendingViewerCam]);

  const handleStartBroadcast = useCallback(
    async ({
      source,
      quality,
      includeAudio,
      facingMode,
    }: {
      source: CaptureSource;
      quality: QualityPreset;
      includeAudio: boolean;
      facingMode?: 'environment' | 'user';
    }) => {
      const stream = await webrtc.acquireLocalMedia(source, quality, includeAudio, facingMode);
      if (!stream) return;

      pendingCastRef.current = { stream, quality };
      socket.startBroadcast();
    },
    [socket, webrtc]
  );

  const handleStartCast = useCallback(
    async ({
      targetPin,
      targetDeviceId,
      source,
      quality,
      includeAudio,
      facingMode,
    }: {
      targetPin?: string;
      targetDeviceId?: string;
      source: CaptureSource;
      quality: QualityPreset;
      includeAudio: boolean;
      facingMode?: 'environment' | 'user';
    }) => {
      const stream = await webrtc.acquireLocalMedia(source, quality, includeAudio, facingMode);
      if (!stream) return;

      pendingCastRef.current = { stream, quality };
      if (targetDeviceId) {
        socket.requestCastByDeviceId(targetDeviceId);
      } else if (targetPin) {
        socket.requestCastByPin(targetPin);
      }
    },
    [socket, webrtc]
  );

  const handleSwitchSource = useCallback(
    async ({
      source,
      quality,
      includeAudio,
      facingMode,
    }: {
      source: CaptureSource;
      quality: QualityPreset;
      includeAudio: boolean;
      facingMode?: 'environment' | 'user';
    }) => {
      await webrtc.switchLocalMedia(source, quality, includeAudio, facingMode);
    },
    [webrtc]
  );

  const handleWatchByPin = useCallback((pinValue: string) => {
    const cleaned = pinValue.replace(/\D/g, '').slice(0, 6);
    if (cleaned.length < 6) return;
    setViewerLockPin(cleaned);
    setViewerLeft(false);
    setViewerOfflineReason(null);
  }, []);

  const handleWatchDevice = useCallback(
    (deviceId: string) => {
      const target = socket.devices.find((d) => d.clientId === deviceId);
      if (target && /^\d{6}$/.test(target.pin)) {
        setViewerLockPin(target.pin);
        setViewerLeft(false);
        setViewerOfflineReason(null);
      }
    },
    [socket.devices]
  );

  const handleViewerJoinWithCamera = useCallback(
    async (rawName: string) => {
      const trimmed = rawName.trim().slice(0, 36);
      if (!trimmed) return;

      const targetPin = invitePin || (/^\d{6}$/.test(viewerLockPin) ? viewerLockPin : '');
      if (!targetPin) return;

      setViewerName(trimmed);
      setDeviceName(trimmed);
      try {
        localStorage.setItem('myview_viewer_name', trimmed);
      } catch {
        // Storage blocked
      }

      const targetHost = socket.devices.find((d) => d.pin === targetPin) || null;
      if (targetHost && !targetHost.isHosting) {
        socket.clearSocketError();
        setViewerOfflineReason(null);
        // Let server return clear status message if host isn't broadcasting yet
        socket.joinBroadcastByPin(targetPin, trimmed);
        return;
      }

      socket.clearSocketError();
      viewerCams.clearCamError();
      setViewerOfflineReason(null);
      setViewerLeft(false);
      setRequestingViewerCam(true);

      const stream = await viewerCams.acquireCameraStream('user', false);
      setRequestingViewerCam(false);

      if (!stream) {
        stopPendingViewerCam();
        setViewerOfflineReason(
          'Camera permission was denied or unavailable. You are offline until camera access is allowed.'
        );
        return;
      }

      stopPendingViewerCam();
      pendingViewerCamRef.current = stream;

      if (targetHost) {
        socket.joinBroadcastByDeviceId(targetHost.clientId, trimmed);
      } else {
        socket.joinBroadcastByPin(targetPin, trimmed);
      }
    },
    [invitePin, socket, stopPendingViewerCam, viewerCams, viewerLockPin]
  );

  const handleStartMyCamera = useCallback(
    (facing: 'user' | 'environment' = 'user') => {
      if (socket.activePeer?.role === 'receiver' && socket.activePeer.id) {
        void viewerCams.startMyCamera(socket.activePeer.id, facing, false);
        socket.dismissCamRequest();
      }
    },
    [socket, viewerCams]
  );

  const handleToggleMuteViewer = useCallback((viewerId: string) => {
    setMutedViewers((prev) => ({
      ...prev,
      [viewerId]: !prev[viewerId],
    }));
  }, []);

  const handleToggleMuteAllViewers = useCallback(() => {
    const allMuted =
      socket.viewers.length > 0 && socket.viewers.every((v) => Boolean(mutedViewers[v.clientId]));
    const next: Record<string, boolean> = {};
    for (const v of socket.viewers) {
      next[v.clientId] = !allMuted;
    }
    setMutedViewers(next);
  }, [mutedViewers, socket.viewers]);

  const handleStartLocalPreview = useCallback(async () => {
    const canShareScreen =
      typeof navigator !== 'undefined' &&
      typeof navigator.mediaDevices?.getDisplayMedia === 'function';
    const fallbackSource: CaptureSource = canShareScreen ? 'screen' : 'camera';
    await webrtc.acquireLocalMedia(fallbackSource, '1080p60', true);
    setActiveTab('mirror');
  }, [webrtc]);

  const handleSidebarConnectPin = useCallback((pinValue: string) => {
    setJoinPinParam(pinValue);
    setActiveTab('cast');
  }, []);

  const handleSidebarSelectDevice = useCallback(
    (deviceId: string) => {
      const found = socket.devices.find((d) => d.clientId === deviceId);
      if (found) {
        setJoinPinParam(found.pin);
      }
      setActiveTab('cast');
    },
    [socket.devices]
  );

  const handleAddCapture = useCallback((item: CaptureItem) => {
    setCaptures((prev) => [item, ...prev]);
  }, []);

  const handleDeleteCapture = useCallback((id: string) => {
    setCaptures((prev) => {
      const target = prev.find((c) => c.id === id);
      if (target) URL.revokeObjectURL(target.url);
      return prev.filter((c) => c.id !== id);
    });
  }, []);

  const activeError = socket.socketError || webrtc.mediaError || viewerCams.camError;
  const clearError = () => {
    socket.clearSocketError();
    webrtc.clearMediaError();
    viewerCams.clearCamError();
  };

  // On Mirror stage, show incoming remote stream if paired as receiver, or local preview stream if testing solo
  const mirrorDisplayStream =
    socket.activePeer?.role === 'receiver'
      ? webrtc.remoteStream
      : !socket.activePeer
        ? webrtc.localStream
        : null;

  const mirrorRelayFrame =
    socket.activePeer?.role === 'receiver' && !webrtc.remoteStream ? socket.relayFrame : null;

  const hasActiveMirrorContent = Boolean(mirrorDisplayStream || mirrorRelayFrame);
  const activeViewerPin = invitePin || (/^\d{6}$/.test(viewerLockPin) ? viewerLockPin : '');
  const isJoinedAsViewer = socket.activePeer?.role === 'receiver';
  const isViewerSession = Boolean(viewerLockPin) || isJoinedAsViewer;

  const invitedDevice = activeViewerPin
    ? socket.devices.find((d) => d.pin === activeViewerPin) || null
    : null;

  if (isViewerSession) {
    return (
      <ViewerFullscreenStage
        connected={socket.connected}
        joined={isJoinedAsViewer}
        left={viewerLeft}
        offlineReason={viewerOfflineReason}
        requestingCam={requestingViewerCam}
        hostName={socket.activePeer?.name ?? invitedDevice?.deviceName ?? null}
        hostLive={Boolean(invitedDevice?.isHosting)}
        viewerName={viewerName}
        onChangeViewerName={setViewerName}
        onJoinWithCamera={(name) => void handleViewerJoinWithCamera(name)}
        onLeave={handleEndSession}
        stream={mirrorDisplayStream}
        relayFrame={mirrorRelayFrame}
        clientId={socket.clientId}
        strokes={socket.strokes}
        remoteLaser={socket.remoteLaser}
        localCamStream={viewerCams.localCamStream}
        camFacingMode={viewerCams.camFacingMode}
        micMuted={viewerCams.micMuted}
        micRequestPending={socket.micRequestPending}
        micDeniedNotice={socket.micDeniedNotice}
        onRequestMic={socket.requestMic}
        onDismissMicDenied={socket.clearMicDeniedNotice}
        onSwitchMyCamera={(facing) => void viewerCams.switchMyCamera(facing)}
        errorMessage={activeError}
        onClearError={clearError}
      />
    );
  }

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
      {/* Persistent audio playback strictly gated by Host mic approval (hostMicAllowed === true) */}
      {Object.entries(viewerCams.viewerCamStreams).map(([viewerId, stream]) => {
        const viewerRecord = socket.viewers.find((v) => v.clientId === viewerId);
        const hostAllowed = viewerRecord?.hostMicAllowed === true;
        return (
          <ViewerAudioSink
            key={viewerId}
            stream={stream}
            muted={!hostAllowed || Boolean(mutedViewers[viewerId])}
          />
        );
      })}

      <TopBar
        activeTab={isViewerSession ? 'mirror' : activeTab}
        onSelectTab={setActiveTab}
        isSessionActive={isSessionActive}
        onPrimaryAction={() => {
          if (isSessionActive) {
            handleEndSession();
          } else if (isViewerSession && activeViewerPin) {
            handleWatchByPin(activeViewerPin);
          } else {
            setActiveTab('cast');
          }
        }}
        captureCount={captures.length}
        viewerCount={socket.viewers.length}
        viewerOnly={isViewerSession}
        peerName={socket.activePeer?.name ?? invitedDevice?.deviceName ?? null}
      />

      <main className="mx-auto flex max-w-[1440px] flex-col gap-6 px-4 py-6 sm:px-6 lg:flex-row lg:items-start">
        {!isViewerSession && (
          <div
            className={
              activeTab !== 'mirror' || hasActiveMirrorContent
                ? 'order-2 lg:order-1'
                : 'order-1'
            }
          >
            <DeviceSidebar
              connected={socket.connected}
              pin={socket.pin}
              deviceName={deviceName}
              onChangeDeviceName={setDeviceName}
              devices={socket.devices}
              activePeerId={socket.activePeer?.id ?? null}
              inviteOrigin={inviteOrigin}
              onChangeInviteOrigin={setInviteOrigin}
              onConnectByPin={handleSidebarConnectPin}
              onWatchByPin={handleWatchByPin}
              onSelectDevice={handleSidebarSelectDevice}
              onWatchDevice={handleWatchDevice}
            />
          </div>
        )}

        <div
          className={`flex min-w-0 flex-1 flex-col gap-4 ${
            isViewerSession
              ? 'order-1 w-full'
              : activeTab !== 'mirror' || hasActiveMirrorContent
                ? 'order-1 lg:order-2'
                : 'order-2'
          }`}
        >
          {!isViewerSession &&
            activeTab !== 'viewers' &&
            socket.viewers.some((v) => v.micRequested) && (
              <div className="flex flex-col gap-2 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 dark:border-amber-800/70 dark:bg-amber-950/35">
                {socket.viewers
                  .filter((v) => v.micRequested)
                  .map((v) => (
                    <div
                      key={v.clientId}
                      className="flex flex-wrap items-center justify-between gap-2 text-xs"
                    >
                      <div className="flex min-w-0 items-center gap-2 font-medium text-amber-900 dark:text-amber-200">
                        <Mic className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                        <span className="truncate">
                          {v.deviceName} is requesting to open their mic
                        </span>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => socket.setViewerMicAllowed(v.clientId, true)}
                          className="rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700"
                        >
                          Approve
                        </button>
                        <button
                          type="button"
                          onClick={() => socket.setViewerMicAllowed(v.clientId, false, true)}
                          className="rounded-lg border border-amber-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-amber-800 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                        >
                          Deny
                        </button>
                      </div>
                    </div>
                  ))}
              </div>
            )}

          {activeError && (
            <div
              role="alert"
              className="flex items-center justify-between gap-3 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs font-medium text-red-800 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-200"
            >
              <div className="flex items-center gap-2">
                <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{activeError}</span>
              </div>
              <button
                type="button"
                onClick={clearError}
                aria-label="Dismiss error"
                className="rounded p-1 hover:bg-red-100 dark:hover:bg-red-900/50"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          )}

          {(isViewerSession || activeTab === 'mirror') && (
            <MirrorStage
              pin={socket.pin}
              inviteOrigin={inviteOrigin}
              deviceName={deviceName}
              peerName={socket.activePeer?.name ?? null}
              viewers={socket.viewers}
              isViewer={isViewerSession}
              viewerJoined={isJoinedAsViewer}
              viewerConnected={socket.connected}
              viewerInvitePin={activeViewerPin}
              viewerHostName={invitedDevice?.deviceName ?? null}
              viewerHostLive={Boolean(invitedDevice?.isHosting)}
              viewerLeft={viewerLeft}
              onViewerJoin={() => {
                if (activeViewerPin) handleWatchByPin(activeViewerPin);
              }}
              onExitViewerMode={!invitePin ? handleExitViewerMode : undefined}
              onChangeDeviceName={setDeviceName}
              localCamStream={viewerCams.localCamStream}
              camFacingMode={viewerCams.camFacingMode}
              micMuted={viewerCams.micMuted}
              camRequestedBy={socket.camRequestedBy}
              onStartMyCamera={handleStartMyCamera}
              onSwitchMyCamera={(facing) => void viewerCams.switchMyCamera(facing)}
              onStopMyCamera={() => viewerCams.stopMyCamera(true)}
              onDismissCamRequest={socket.dismissCamRequest}
              stream={mirrorDisplayStream}
              relayFrame={mirrorRelayFrame}
              transportMode={webrtc.transportMode}
              isLocalPreview={!socket.activePeer && Boolean(webrtc.localStream)}
              connectionState={webrtc.connectionState}
              streamStats={webrtc.streamStats}
              clientId={socket.clientId}
              strokes={socket.strokes}
              remoteLaser={socket.remoteLaser}
              onCommitStroke={socket.addStroke}
              onUndoStroke={socket.undoStroke}
              onClearStrokes={socket.clearStrokes}
              onLaserMove={socket.sendLaserPoint}
              onStartLocalPreview={handleStartLocalPreview}
              onGoToCast={() => setActiveTab('cast')}
              onEndSession={handleEndSession}
              onAddCapture={handleAddCapture}
              darkMode={darkMode}
              onToggleDarkMode={() => setDarkMode((d) => !d)}
            />
          )}

          {!isViewerSession && activeTab === 'cast' && (
            <CastController
              hostPin={socket.pin}
              inviteOrigin={inviteOrigin}
              devices={socket.devices}
              viewers={socket.viewers}
              initialTargetPin={joinPinParam}
              localStream={webrtc.localStream}
              isCastingToPeer={socket.activePeer?.role === 'sender'}
              peerName={socket.activePeer?.name ?? null}
              connectionState={webrtc.connectionState}
              transportMode={webrtc.transportMode}
              isRelaying={webrtc.isRelaying}
              onToggleRelay={() => {
                if (webrtc.isRelaying) {
                  webrtc.stopRelayLoop(true);
                } else {
                  webrtc.startRelayLoop();
                }
              }}
              streamStats={webrtc.streamStats}
              clientId={socket.clientId}
              strokes={socket.strokes}
              remoteLaser={socket.remoteLaser}
              onCommitStroke={socket.addStroke}
              onUndoStroke={socket.undoStroke}
              onClearStrokes={socket.clearStrokes}
              onLaserMove={socket.sendLaserPoint}
              onStartBroadcast={handleStartBroadcast}
              onStartCast={handleStartCast}
              onWatchPin={handleWatchByPin}
              onSwitchSource={handleSwitchSource}
              onKickViewer={socket.kickViewer}
              onStopCast={handleEndSession}
            />
          )}

          {!isViewerSession && activeTab === 'viewers' && (
            <ViewersGridView
              role={socket.activePeer ? socket.activePeer.role : 'idle'}
              clientId={socket.clientId}
              hostPin={socket.pin}
              peerName={socket.activePeer?.name ?? null}
              viewers={socket.viewers}
              viewerCamStreams={viewerCams.viewerCamStreams}
              viewerCamFrames={socket.viewerCamFrames}
              mutedViewers={mutedViewers}
              onToggleMuteViewer={handleToggleMuteViewer}
              onToggleMuteAllViewers={handleToggleMuteAllViewers}
              onSetViewerMic={(viewerId, enabled) => socket.setViewerMicAllowed(viewerId, enabled)}
              onDenyViewerMic={(viewerId) => socket.setViewerMicAllowed(viewerId, false, true)}
              onSetAllViewerMics={(enabled) => socket.setViewerMicAllowed('all', enabled)}
              localCamStream={viewerCams.localCamStream}
              camFacingMode={viewerCams.camFacingMode}
              micMuted={viewerCams.micMuted}
              onStartMyCamera={handleStartMyCamera}
              onSwitchMyCamera={(facing) => void viewerCams.switchMyCamera(facing)}
              onStopMyCamera={() => viewerCams.stopMyCamera(true)}
              onRequestViewerCam={socket.requestViewerCam}
              onKickViewer={socket.kickViewer}
              onGoToCast={() => setActiveTab('cast')}
              onGoToMirror={() => setActiveTab('mirror')}
            />
          )}

          {!isViewerSession && activeTab === 'whiteboard' && (
            <WhiteboardView
              clientId={socket.clientId}
              peerName={socket.activePeer?.name ?? null}
              strokes={socket.strokes}
              remoteLaser={socket.remoteLaser}
              onCommitStroke={socket.addStroke}
              onUndoStroke={socket.undoStroke}
              onClearStrokes={socket.clearStrokes}
              onLaserMove={socket.sendLaserPoint}
              onSaveToCaptures={handleAddCapture}
            />
          )}

          {!isViewerSession && activeTab === 'captures' && (
            <CapturesGallery
              captures={captures}
              onDeleteCapture={handleDeleteCapture}
              onGoToMirror={() => setActiveTab('mirror')}
            />
          )}
        </div>
      </main>
      <OfflineIndicator />
    </div>
  );
}
