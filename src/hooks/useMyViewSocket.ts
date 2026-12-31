import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  AnnotationStroke,
  DeviceType,
  DiscoveredDevice,
  RelayFrame,
  RoomViewer,
  StrokePoint,
} from '../types/myview';

interface SessionPeer {
  id: string;
  name: string;
  pin: string;
  role: 'sender' | 'receiver';
  roomId: string;
}

interface UseMyViewSocketOptions {
  deviceName: string;
  deviceType: DeviceType;
  onWebRTCOffer: (fromId: string, sdp: RTCSessionDescriptionInit) => void;
  onWebRTCAnswer: (fromId: string, sdp: RTCSessionDescriptionInit) => void;
  onWebRTCIce: (fromId: string, candidate: RTCIceCandidateInit) => void;
  onCamOffer: (fromId: string, sdp: RTCSessionDescriptionInit) => void;
  onCamAnswer: (fromId: string, sdp: RTCSessionDescriptionInit) => void;
  onCamIce: (fromId: string, candidate: RTCIceCandidateInit) => void;
  onCamStop: (fromId: string) => void;
  onHostMicControl: (enabled: boolean, denied?: boolean) => void;
  onCastReady: (peer: SessionPeer) => void;
  onBroadcastStarted: (roomId: string, viewers: RoomViewer[]) => void;
  onViewerJoined: (viewer: RoomViewer) => void;
  onViewerLeft: (viewerId: string) => void;
  onCastIncoming: (peer: SessionPeer) => void;
  onCastEnded: () => void;
}

export function useMyViewSocket({
  deviceName,
  deviceType,
  onWebRTCOffer,
  onWebRTCAnswer,
  onWebRTCIce,
  onCamOffer,
  onCamAnswer,
  onCamIce,
  onCamStop,
  onHostMicControl,
  onCastReady,
  onBroadcastStarted,
  onViewerJoined,
  onViewerLeft,
  onCastIncoming,
  onCastEnded,
}: UseMyViewSocketOptions) {
  const [connected, setConnected] = useState(false);
  const [clientId, setClientId] = useState('');
  const [pin, setPin] = useState('');
  const [devices, setDevices] = useState<DiscoveredDevice[]>([]);
  const [activePeer, setActivePeer] = useState<SessionPeer | null>(null);
  const [viewers, setViewers] = useState<RoomViewer[]>([]);
  const [viewerCamFrames, setViewerCamFrames] = useState<Record<string, RelayFrame>>({});
  const [camRequestedBy, setCamRequestedBy] = useState<string | null>(null);
  const [micRequestPending, setMicRequestPending] = useState(false);
  const [micDeniedNotice, setMicDeniedNotice] = useState(false);
  const [strokes, setStrokes] = useState<AnnotationStroke[]>([]);
  const [remoteLaser, setRemoteLaser] = useState<StrokePoint | null>(null);
  const [relayFrame, setRelayFrame] = useState<RelayFrame | null>(null);
  const [socketError, setSocketError] = useState<string | null>(null);

  const wsRef = useRef<WebSocket | null>(null);
  const reconnectTimerRef = useRef<number | null>(null);
  const callbacksRef = useRef({
    onWebRTCOffer,
    onWebRTCAnswer,
    onWebRTCIce,
    onCamOffer,
    onCamAnswer,
    onCamIce,
    onCamStop,
    onHostMicControl,
    onCastReady,
    onBroadcastStarted,
    onViewerJoined,
    onViewerLeft,
    onCastIncoming,
    onCastEnded,
  });
  callbacksRef.current = {
    onWebRTCOffer,
    onWebRTCAnswer,
    onWebRTCIce,
    onCamOffer,
    onCamAnswer,
    onCamIce,
    onCamStop,
    onHostMicControl,
    onCastReady,
    onBroadcastStarted,
    onViewerJoined,
    onViewerLeft,
    onCastIncoming,
    onCastEnded,
  };

  const deviceMetaRef = useRef({ deviceName, deviceType });
  deviceMetaRef.current = { deviceName, deviceType };

  const sendPayload = useCallback((payload: Record<string, unknown>) => {
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(payload));
    }
  }, []);

  useEffect(() => {
    let disposed = false;

    function connect() {
      if (disposed) return;
      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const ws = new WebSocket(`${protocol}//${window.location.host}/ws`);
      wsRef.current = ws;

      ws.onopen = () => {
        if (disposed) return;
        setConnected(true);
        setSocketError(null);
        let preferredPin: string | undefined;
        try {
          const saved = window.sessionStorage.getItem('myview_preferred_pin');
          if (saved && /^\d{6}$/.test(saved)) preferredPin = saved;
        } catch {
          // Storage blocked
        }
        ws.send(
          JSON.stringify({
            type: 'device:register',
            deviceName: deviceMetaRef.current.deviceName,
            deviceType: deviceMetaRef.current.deviceType,
            ...(preferredPin ? { preferredPin } : {}),
          })
        );
      };

      ws.onmessage = (event) => {
        let msg: Record<string, unknown>;
        try {
          msg = JSON.parse(event.data as string) as Record<string, unknown>;
        } catch {
          return;
        }

        switch (msg.type) {
          case 'session:init': {
            if (typeof msg.clientId === 'string') setClientId(msg.clientId);
            if (typeof msg.pin === 'string') {
              setPin(msg.pin);
              if (/^\d{6}$/.test(msg.pin)) {
                try {
                  window.sessionStorage.setItem('myview_preferred_pin', msg.pin);
                } catch {
                  // Storage blocked
                }
              }
            }
            break;
          }
          case 'devices:update': {
            if (Array.isArray(msg.devices)) {
              setDevices(msg.devices as DiscoveredDevice[]);
            }
            break;
          }
          case 'broadcast:started': {
            const roomId = String(msg.roomId || '');
            const roomViewers = Array.isArray(msg.viewers) ? (msg.viewers as RoomViewer[]) : [];
            setViewers(roomViewers);
            setActivePeer({
              id: '',
              name: 'Broadcast Room',
              pin: String(msg.pin || ''),
              role: 'sender',
              roomId,
            });
            setSocketError(null);
            if (Array.isArray(msg.strokes)) {
              setStrokes(msg.strokes as AnnotationStroke[]);
            }
            callbacksRef.current.onBroadcastStarted(roomId, roomViewers);
            break;
          }
          case 'host:viewer_joined': {
            const viewer = msg.viewer as RoomViewer | undefined;
            if (Array.isArray(msg.viewers)) {
              setViewers(msg.viewers as RoomViewer[]);
            }
            if (viewer) {
              callbacksRef.current.onViewerJoined(viewer);
            }
            break;
          }
          case 'host:viewer_left': {
            const viewerId = typeof msg.viewerId === 'string' ? msg.viewerId : '';
            if (viewerId) {
              setViewers((prev) => prev.filter((v) => v.clientId !== viewerId));
              setViewerCamFrames((prev) => {
                if (!(viewerId in prev)) return prev;
                const next = { ...prev };
                delete next[viewerId];
                return next;
              });
              callbacksRef.current.onViewerLeft(viewerId);
            }
            break;
          }
          case 'room:viewers': {
            if (Array.isArray(msg.viewers)) {
              setViewers(msg.viewers as RoomViewer[]);
            }
            break;
          }
          case 'cast:ready': {
            const peer: SessionPeer = {
              id: String(msg.targetId || ''),
              name: String(msg.targetName || 'Receiver'),
              pin: String(msg.targetPin || ''),
              role: 'sender',
              roomId: String(msg.roomId || ''),
            };
            setActivePeer(peer);
            setSocketError(null);
            if (Array.isArray(msg.viewers)) {
              setViewers(msg.viewers as RoomViewer[]);
            }
            if (Array.isArray(msg.strokes)) {
              setStrokes(msg.strokes as AnnotationStroke[]);
            }
            callbacksRef.current.onCastReady(peer);
            break;
          }
          case 'cast:incoming': {
            const peer: SessionPeer = {
              id: String(msg.fromId || ''),
              name: String(msg.fromName || 'Host'),
              pin: String(msg.fromPin || ''),
              role: 'receiver',
              roomId: String(msg.roomId || ''),
            };
            setActivePeer(peer);
            setSocketError(null);
            if (Array.isArray(msg.viewers)) {
              setViewers(msg.viewers as RoomViewer[]);
            }
            if (Array.isArray(msg.strokes)) {
              setStrokes(msg.strokes as AnnotationStroke[]);
            }
            callbacksRef.current.onCastIncoming(peer);
            break;
          }
          case 'cast:ended': {
            setActivePeer(null);
            setViewers([]);
            setViewerCamFrames({});
            setCamRequestedBy(null);
            setMicRequestPending(false);
            setMicDeniedNotice(false);
            setRemoteLaser(null);
            setRelayFrame(null);
            callbacksRef.current.onCastEnded();
            break;
          }
          case 'cast:error': {
            setSocketError(typeof msg.message === 'string' ? msg.message : 'Unable to connect.');
            break;
          }
          case 'webrtc:offer': {
            if (typeof msg.fromId === 'string' && msg.sdp) {
              callbacksRef.current.onWebRTCOffer(msg.fromId, msg.sdp as RTCSessionDescriptionInit);
            }
            break;
          }
          case 'webrtc:answer': {
            if (typeof msg.fromId === 'string' && msg.sdp) {
              callbacksRef.current.onWebRTCAnswer(msg.fromId, msg.sdp as RTCSessionDescriptionInit);
            }
            break;
          }
          case 'webrtc:ice': {
            if (typeof msg.fromId === 'string' && msg.candidate) {
              callbacksRef.current.onWebRTCIce(msg.fromId, msg.candidate as RTCIceCandidateInit);
            }
            break;
          }
          case 'draw:stroke': {
            const incoming = msg.stroke as AnnotationStroke | undefined;
            if (incoming && typeof incoming.id === 'string') {
              setStrokes((prev) =>
                prev.some((s) => s.id === incoming.id) ? prev : [...prev, incoming]
              );
            }
            break;
          }
          case 'draw:undo': {
            const strokeId = typeof msg.strokeId === 'string' ? msg.strokeId : '';
            setStrokes((prev) =>
              strokeId ? prev.filter((s) => s.id !== strokeId) : prev.slice(0, -1)
            );
            break;
          }
          case 'draw:clear': {
            setStrokes([]);
            break;
          }
          case 'draw:laser': {
            setRemoteLaser((msg.point as StrokePoint | null) ?? null);
            break;
          }
          case 'relay:frame': {
            if (typeof msg.dataUrl === 'string') {
              setRelayFrame({
                dataUrl: msg.dataUrl,
                width: typeof msg.width === 'number' ? msg.width : 0,
                height: typeof msg.height === 'number' ? msg.height : 0,
              });
            }
            break;
          }
          case 'relay:stop': {
            setRelayFrame(null);
            break;
          }
          case 'cam:offer': {
            if (typeof msg.fromId === 'string' && msg.sdp) {
              callbacksRef.current.onCamOffer(msg.fromId, msg.sdp as RTCSessionDescriptionInit);
            }
            break;
          }
          case 'cam:answer': {
            if (typeof msg.fromId === 'string' && msg.sdp) {
              callbacksRef.current.onCamAnswer(msg.fromId, msg.sdp as RTCSessionDescriptionInit);
            }
            break;
          }
          case 'cam:ice': {
            if (typeof msg.fromId === 'string' && msg.candidate) {
              callbacksRef.current.onCamIce(msg.fromId, msg.candidate as RTCIceCandidateInit);
            }
            break;
          }
          case 'cam:frame': {
            if (typeof msg.fromId === 'string' && typeof msg.dataUrl === 'string') {
              const fromId = msg.fromId;
              setViewerCamFrames((prev) => ({
                ...prev,
                [fromId]: {
                  dataUrl: msg.dataUrl as string,
                  width: typeof msg.width === 'number' ? msg.width : 0,
                  height: typeof msg.height === 'number' ? msg.height : 0,
                },
              }));
            }
            break;
          }
          case 'cam:stop': {
            if (typeof msg.fromId === 'string') {
              const fromId = msg.fromId;
              setViewerCamFrames((prev) => {
                if (!(fromId in prev)) return prev;
                const next = { ...prev };
                delete next[fromId];
                return next;
              });
              callbacksRef.current.onCamStop(fromId);
            }
            break;
          }
          case 'cam:requested': {
            setCamRequestedBy(typeof msg.fromName === 'string' ? msg.fromName : 'Host');
            break;
          }
          case 'cam:mic_control': {
            const enabled = Boolean(msg.enabled);
            const denied = Boolean(msg.denied);
            setMicRequestPending(false);
            if (!enabled && denied) {
              setMicDeniedNotice(true);
            } else if (enabled) {
              setMicDeniedNotice(false);
            }
            callbacksRef.current.onHostMicControl(enabled, denied);
            break;
          }
        }
      };

      ws.onclose = () => {
        if (disposed) return;
        setConnected(false);
        reconnectTimerRef.current = window.setTimeout(connect, 1800);
      };

      ws.onerror = () => {
        ws.close();
      };
    }

    connect();

    return () => {
      disposed = true;
      if (reconnectTimerRef.current !== null) {
        clearTimeout(reconnectTimerRef.current);
      }
      wsRef.current?.close();
    };
  }, []);

  useEffect(() => {
    if (connected) {
      let preferredPin: string | undefined;
      try {
        const saved = window.sessionStorage.getItem('myview_preferred_pin');
        if (saved && /^\d{6}$/.test(saved)) preferredPin = saved;
      } catch {
        // Storage blocked
      }
      sendPayload({
        type: 'device:register',
        deviceName,
        deviceType,
        ...(preferredPin ? { preferredPin } : {}),
      });
    }
  }, [connected, deviceName, deviceType, sendPayload]);

  const startBroadcast = useCallback(() => {
    setSocketError(null);
    sendPayload({ type: 'broadcast:start' });
  }, [sendPayload]);

  const joinBroadcastByPin = useCallback(
    (targetPin: string, viewerName?: string) => {
      setSocketError(null);
      sendPayload({
        type: 'broadcast:join',
        targetPin,
        ...(viewerName ? { viewerName } : {}),
      });
    },
    [sendPayload]
  );

  const joinBroadcastByDeviceId = useCallback(
    (targetId: string, viewerName?: string) => {
      setSocketError(null);
      sendPayload({
        type: 'broadcast:join',
        targetId,
        ...(viewerName ? { viewerName } : {}),
      });
    },
    [sendPayload]
  );

  const requestCastByPin = useCallback(
    (targetPin: string) => {
      setSocketError(null);
      sendPayload({ type: 'cast:request', targetPin });
    },
    [sendPayload]
  );

  const requestCastByDeviceId = useCallback(
    (targetId: string) => {
      setSocketError(null);
      sendPayload({ type: 'cast:request', targetId });
    },
    [sendPayload]
  );

  const kickViewer = useCallback(
    (viewerId: string) => {
      sendPayload({ type: 'room:kick', viewerId });
    },
    [sendPayload]
  );

  const requestViewerCam = useCallback(
    (viewerId: string) => {
      sendPayload({ type: 'cam:request', targetId: viewerId });
    },
    [sendPayload]
  );

  const setViewerMicAllowed = useCallback(
    (viewerId: string | 'all', enabled: boolean, denied = false) => {
      sendPayload({
        type: 'cam:mic_control',
        targetId: viewerId,
        enabled,
        ...(denied ? { denied: true } : {}),
      });
    },
    [sendPayload]
  );

  const requestMic = useCallback(
    (cancel = false) => {
      setMicDeniedNotice(false);
      setMicRequestPending(!cancel);
      sendPayload({ type: 'cam:mic_request', cancel });
    },
    [sendPayload]
  );

  const dismissCamRequest = useCallback(() => {
    setCamRequestedBy(null);
  }, []);

  const clearMicDeniedNotice = useCallback(() => {
    setMicDeniedNotice(false);
  }, []);

  const stopCastSession = useCallback(() => {
    setActivePeer(null);
    setViewers([]);
    setViewerCamFrames({});
    setCamRequestedBy(null);
    setMicRequestPending(false);
    setMicDeniedNotice(false);
    setRemoteLaser(null);
    setRelayFrame(null);
    sendPayload({ type: 'cast:stop' });
  }, [sendPayload]);

  const addStroke = useCallback(
    (stroke: AnnotationStroke) => {
      setStrokes((prev) => (prev.some((s) => s.id === stroke.id) ? prev : [...prev, stroke]));
      sendPayload({ type: 'draw:stroke', stroke });
    },
    [sendPayload]
  );

  const undoStroke = useCallback(() => {
    setStrokes((prev) => {
      if (prev.length === 0) return prev;
      const last = prev[prev.length - 1];
      sendPayload({ type: 'draw:undo', strokeId: last.id });
      return prev.slice(0, -1);
    });
  }, [sendPayload]);

  const clearStrokes = useCallback(() => {
    setStrokes([]);
    sendPayload({ type: 'draw:clear' });
  }, [sendPayload]);

  const sendLaserPoint = useCallback(
    (point: StrokePoint | null) => {
      sendPayload({ type: 'draw:laser', point });
    },
    [sendPayload]
  );

  return {
    connected,
    clientId,
    pin,
    devices,
    activePeer,
    viewers,
    viewerCamFrames,
    camRequestedBy,
    dismissCamRequest,
    micRequestPending,
    micDeniedNotice,
    clearMicDeniedNotice,
    requestMic,
    requestViewerCam,
    setViewerMicAllowed,
    strokes,
    remoteLaser,
    relayFrame,
    socketError,
    clearSocketError: () => setSocketError(null),
    sendPayload,
    startBroadcast,
    joinBroadcastByPin,
    joinBroadcastByDeviceId,
    requestCastByPin,
    requestCastByDeviceId,
    kickViewer,
    stopCastSession,
    addStroke,
    undoStroke,
    clearStrokes,
    sendLaserPoint,
  };
}
