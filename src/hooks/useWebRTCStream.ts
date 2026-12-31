import { useCallback, useEffect, useRef, useState } from 'react';
import type { CaptureSource, QualityPreset, StreamStats, TransportMode } from '../types/myview';

interface UseWebRTCStreamOptions {
  sendPayload: (payload: Record<string, unknown>) => void;
  onStreamEndedLocally?: () => void;
}

const DEFAULT_ICE_SERVERS: RTCIceServer[] = [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun1.l.google.com:19302' },
];

const QUALITY_MAP: Record<QualityPreset, { width: number; height: number; frameRate: number; maxBitrate: number }> = {
  '1080p60': { width: 1920, height: 1080, frameRate: 60, maxBitrate: 6_000_000 },
  '720p60': { width: 1280, height: 720, frameRate: 60, maxBitrate: 3_000_000 },
  saver30: { width: 960, height: 540, frameRate: 30, maxBitrate: 1_200_000 },
};

export function useWebRTCStream({ sendPayload, onStreamEndedLocally }: UseWebRTCStreamOptions) {
  const [localStream, setLocalStream] = useState<MediaStream | null>(null);
  const [remoteStream, setRemoteStream] = useState<MediaStream | null>(null);
  const [connectionState, setConnectionState] = useState<RTCPeerConnectionState | 'idle'>('idle');
  const [transportMode, setTransportMode] = useState<TransportMode>('idle');
  const [isRelaying, setIsRelaying] = useState(false);
  const [mediaError, setMediaError] = useState<string | null>(null);
  const [streamStats, setStreamStats] = useState<StreamStats | null>(null);

  // Map peerId -> RTCPeerConnection (1 for viewer->host, or N for host->viewers)
  const pcsRef = useRef<Map<string, RTCPeerConnection>>(new Map());
  const peerRoleRef = useRef<Map<string, 'sender' | 'receiver'>>(new Map());
  const pendingIceRef = useRef<Map<string, RTCIceCandidateInit[]>>(new Map());
  const localStreamRef = useRef<MediaStream | null>(null);
  const iceServersRef = useRef<RTCIceServer[]>(DEFAULT_ICE_SERVERS);
  const prevBytesRef = useRef<{ bytes: number; ts: number } | null>(null);
  const relayTimerRef = useRef<number | null>(null);
  const relayVideoRef = useRef<HTMLVideoElement | null>(null);
  const fallbackTimersRef = useRef<Map<string, number>>(new Map());
  const qualityRef = useRef<QualityPreset>('1080p60');

  useEffect(() => {
    fetch('/api/ice-servers')
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (data?.iceServers && Array.isArray(data.iceServers)) {
          iceServersRef.current = data.iceServers;
        }
      })
      .catch(() => {});
  }, []);

  const stopRelayLoop = useCallback(
    (notifyPeer = true) => {
      if (relayTimerRef.current !== null) {
        clearInterval(relayTimerRef.current);
        relayTimerRef.current = null;
      }
      if (relayVideoRef.current) {
        relayVideoRef.current.srcObject = null;
        relayVideoRef.current = null;
      }
      for (const t of fallbackTimersRef.current.values()) {
        clearTimeout(t);
      }
      fallbackTimersRef.current.clear();

      setIsRelaying((prev) => {
        if (prev && notifyPeer) {
          sendPayload({ type: 'relay:stop' });
        }
        return false;
      });
    },
    [sendPayload]
  );

  const startRelayLoop = useCallback(() => {
    const stream = localStreamRef.current;
    if (!stream || relayTimerRef.current !== null) return;

    const video = document.createElement('video');
    video.muted = true;
    video.playsInline = true;
    video.srcObject = stream;
    video.play().catch(() => {});
    relayVideoRef.current = video;

    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');

    setIsRelaying(true);
    setTransportMode('relay');

    relayTimerRef.current = window.setInterval(() => {
      if (!ctx || video.videoWidth === 0 || video.videoHeight === 0) return;

      // Only send relay frames to viewers whose P2P isn't currently connected
      const targetIds: string[] = [];
      pcsRef.current.forEach((pc, peerId) => {
        if (peerRoleRef.current.get(peerId) === 'sender' && pc.connectionState !== 'connected') {
          targetIds.push(peerId);
        }
      });

      // If no P2P connections exist yet or user manually forced relay, broadcast to room
      const maxW = 960;
      const scale = Math.min(1, maxW / video.videoWidth);
      const w = Math.max(2, Math.round(video.videoWidth * scale));
      const h = Math.max(2, Math.round(video.videoHeight * scale));
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
      }
      ctx.drawImage(video, 0, 0, w, h);
      const dataUrl = canvas.toDataURL('image/jpeg', 0.68);
      sendPayload({
        type: 'relay:frame',
        dataUrl,
        width: w,
        height: h,
        targetIds: targetIds.length > 0 ? targetIds : undefined,
      });
    }, 100);
  }, [sendPayload]);

  const syncAggregateConnectionState = useCallback(() => {
    if (pcsRef.current.size === 0) {
      setConnectionState('idle');
      return;
    }
    let anyConnected = false;
    let anyConnecting = false;
    pcsRef.current.forEach((pc) => {
      if (pc.connectionState === 'connected') anyConnected = true;
      if (pc.connectionState === 'connecting' || pc.connectionState === 'new') anyConnecting = true;
    });
    if (anyConnected) {
      setConnectionState('connected');
    } else if (anyConnecting) {
      setConnectionState('connecting');
    } else {
      setConnectionState('disconnected');
    }
  }, []);

  const removePeer = useCallback(
    (peerId: string) => {
      const timer = fallbackTimersRef.current.get(peerId);
      if (timer !== undefined) {
        clearTimeout(timer);
        fallbackTimersRef.current.delete(peerId);
      }
      const pc = pcsRef.current.get(peerId);
      if (pc) {
        pc.onicecandidate = null;
        pc.ontrack = null;
        pc.onconnectionstatechange = null;
        pc.close();
        pcsRef.current.delete(peerId);
      }
      peerRoleRef.current.delete(peerId);
      pendingIceRef.current.delete(peerId);
      syncAggregateConnectionState();
    },
    [syncAggregateConnectionState]
  );

  const closeAllPeerConnections = useCallback(() => {
    stopRelayLoop(false);
    for (const peerId of Array.from(pcsRef.current.keys())) {
      removePeer(peerId);
    }
    prevBytesRef.current = null;
    setRemoteStream(null);
    setConnectionState('idle');
    setTransportMode('idle');
    setStreamStats(null);
  }, [removePeer, stopRelayLoop]);

  const stopLocalCapture = useCallback(() => {
    stopRelayLoop(true);
    if (localStreamRef.current) {
      localStreamRef.current.getTracks().forEach((track) => track.stop());
      localStreamRef.current = null;
    }
    setLocalStream(null);
  }, [stopRelayLoop]);

  const stopAll = useCallback(() => {
    closeAllPeerConnections();
    stopLocalCapture();
  }, [closeAllPeerConnections, stopLocalCapture]);

  const acquireLocalMedia = useCallback(
    async (
      source: CaptureSource,
      quality: QualityPreset,
      includeAudio: boolean,
      facingMode: 'environment' | 'user' = 'environment'
    ): Promise<MediaStream | null> => {
      setMediaError(null);
      qualityRef.current = quality;
      const preset = QUALITY_MAP[quality];

      try {
        let stream: MediaStream;
        if (source === 'screen') {
          if (typeof navigator.mediaDevices?.getDisplayMedia !== 'function') {
            throw new Error(
              'Screen capture is not supported in this browser. Use Camera Feed mode on mobile phones.'
            );
          }
          try {
            stream = await navigator.mediaDevices.getDisplayMedia({
              video: {
                width: { ideal: preset.width },
                height: { ideal: preset.height },
                frameRate: { ideal: preset.frameRate },
              },
              audio: includeAudio,
            });
          } catch (screenErr) {
            if (
              includeAudio &&
              screenErr instanceof Error &&
              screenErr.name !== 'NotAllowedError'
            ) {
              stream = await navigator.mediaDevices.getDisplayMedia({
                video: {
                  width: { ideal: preset.width },
                  height: { ideal: preset.height },
                  frameRate: { ideal: preset.frameRate },
                },
                audio: false,
              });
            } else {
              throw screenErr;
            }
          }
        } else {
          stream = await navigator.mediaDevices.getUserMedia({
            video: {
              facingMode,
              width: { ideal: preset.width },
              height: { ideal: preset.height },
              frameRate: { ideal: preset.frameRate },
            },
            audio: includeAudio,
          });
        }

        if (localStreamRef.current) {
          localStreamRef.current.getTracks().forEach((t) => t.stop());
        }

        localStreamRef.current = stream;
        setLocalStream(stream);

        // If relay video element is active, swap its stream seamlessly
        if (relayVideoRef.current) {
          relayVideoRef.current.srcObject = stream;
          relayVideoRef.current.play().catch(() => {});
        }

        const videoTrack = stream.getVideoTracks()[0];
        if (videoTrack) {
          const settings = videoTrack.getSettings();
          setStreamStats({
            width: settings.width || preset.width,
            height: settings.height || preset.height,
            frameRate: Math.round(settings.frameRate || preset.frameRate),
          });
          videoTrack.onended = () => {
            stopAll();
            onStreamEndedLocally?.();
          };
        }

        return stream;
      } catch (err) {
        const msg =
          err instanceof Error
            ? err.name === 'NotAllowedError'
              ? 'Screen or camera permission was cancelled.'
              : err.message
            : 'Unable to access screen or camera.';
        setMediaError(msg);
        return null;
      }
    },
    [onStreamEndedLocally, stopAll]
  );

  // Switch source live across ALL connected viewers without dropping session!
  const switchLocalMedia = useCallback(
    async (
      source: CaptureSource,
      quality: QualityPreset,
      includeAudio: boolean,
      facingMode: 'environment' | 'user' = 'environment'
    ): Promise<MediaStream | null> => {
      const oldStream = localStreamRef.current;
      const preset = QUALITY_MAP[quality];
      setMediaError(null);
      qualityRef.current = quality;

      let newStream: MediaStream;
      try {
        if (source === 'screen') {
          if (typeof navigator.mediaDevices?.getDisplayMedia !== 'function') {
            throw new Error(
              'Screen capture is not supported in this browser. Use Camera Feed mode on mobile phones.'
            );
          }
          newStream = await navigator.mediaDevices.getDisplayMedia({
            video: {
              width: { ideal: preset.width },
              height: { ideal: preset.height },
              frameRate: { ideal: preset.frameRate },
            },
            audio: includeAudio,
          });
        } else {
          newStream = await navigator.mediaDevices.getUserMedia({
            video: {
              facingMode,
              width: { ideal: preset.width },
              height: { ideal: preset.height },
              frameRate: { ideal: preset.frameRate },
            },
            audio: includeAudio,
          });
        }
      } catch (err) {
        const msg =
          err instanceof Error
            ? err.name === 'NotAllowedError'
              ? 'Screen or camera switch was cancelled.'
              : err.message
            : 'Unable to switch screen or camera.';
        setMediaError(msg);
        return null;
      }

      const newVideoTrack = newStream.getVideoTracks()[0] || null;
      const newAudioTrack = newStream.getAudioTracks()[0] || null;

      // Replace tracks across every active viewer RTCPeerConnection
      for (const [peerId, pc] of pcsRef.current.entries()) {
        if (peerRoleRef.current.get(peerId) !== 'sender') continue;
        const senders = pc.getSenders();
        const videoSender = senders.find((s) => s.track?.kind === 'video');
        const audioSender = senders.find((s) => s.track?.kind === 'audio');

        if (videoSender && newVideoTrack) {
          await videoSender.replaceTrack(newVideoTrack).catch(() => {});
        }
        if (audioSender) {
          await audioSender.replaceTrack(newAudioTrack).catch(() => {});
        }
      }

      // Stop old tracks now that all senders point to the new stream
      if (oldStream) {
        oldStream.getTracks().forEach((t) => {
          t.onended = null;
          t.stop();
        });
      }

      localStreamRef.current = newStream;
      setLocalStream(newStream);

      if (relayVideoRef.current) {
        relayVideoRef.current.srcObject = newStream;
        relayVideoRef.current.play().catch(() => {});
      }

      if (newVideoTrack) {
        const settings = newVideoTrack.getSettings();
        setStreamStats({
          width: settings.width || preset.width,
          height: settings.height || preset.height,
          frameRate: Math.round(settings.frameRate || preset.frameRate),
        });
        newVideoTrack.onended = () => {
          stopAll();
          onStreamEndedLocally?.();
        };
      }

      return newStream;
    },
    [onStreamEndedLocally, stopAll]
  );

  const createPeerConnectionFor = useCallback(
    (peerId: string, role: 'sender' | 'receiver') => {
      removePeer(peerId);
      peerRoleRef.current.set(peerId, role);

      const pc = new RTCPeerConnection({
        iceServers: iceServersRef.current,
        iceCandidatePoolSize: 4,
      });
      pcsRef.current.set(peerId, pc);

      pc.onicecandidate = (event) => {
        if (event.candidate) {
          sendPayload({
            type: 'webrtc:ice',
            targetId: peerId,
            candidate: event.candidate.toJSON(),
          });
        }
      };

      pc.ontrack = (event) => {
        const [stream] = event.streams;
        if (stream) {
          setRemoteStream(stream);
        }
      };

      pc.onconnectionstatechange = () => {
        syncAggregateConnectionState();
        const state = pc.connectionState;
        if (state === 'connected') {
          const timer = fallbackTimersRef.current.get(peerId);
          if (timer !== undefined) {
            clearTimeout(timer);
            fallbackTimersRef.current.delete(peerId);
          }
          // Check if ALL sender PCs are now connected before stopping relay
          const allConnected = Array.from(pcsRef.current.values()).every(
            (p) => p.connectionState === 'connected'
          );
          if (allConnected && role === 'sender') {
            stopRelayLoop(true);
          }
        } else if (state === 'failed' || state === 'disconnected') {
          if (role === 'sender' && localStreamRef.current) {
            startRelayLoop();
          }
        }
      };

      return pc;
    },
    [removePeer, sendPayload, startRelayLoop, stopRelayLoop, syncAggregateConnectionState]
  );

  const startOfferToPeer = useCallback(
    async (targetId: string, stream?: MediaStream, quality?: QualityPreset) => {
      const activeStream = stream || localStreamRef.current;
      if (!activeStream) return;
      const q = quality || qualityRef.current;
      const pc = createPeerConnectionFor(targetId, 'sender');
      const preset = QUALITY_MAP[q];

      for (const track of activeStream.getTracks()) {
        const sender = pc.addTrack(track, activeStream);
        if (track.kind === 'video') {
          try {
            const params = sender.getParameters();
            if (!params.encodings || params.encodings.length === 0) {
              params.encodings = [{}];
            }
            params.encodings[0].maxBitrate = preset.maxBitrate;
            await sender.setParameters(params);
          } catch {}
        }
      }

      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);

      sendPayload({
        type: 'webrtc:offer',
        targetId,
        sdp: pc.localDescription,
      });

      const timer = window.setTimeout(() => {
        const currentPc = pcsRef.current.get(targetId);
        if (currentPc && currentPc.connectionState !== 'connected' && localStreamRef.current) {
          startRelayLoop();
        }
      }, 7000);
      fallbackTimersRef.current.set(targetId, timer);
    },
    [createPeerConnectionFor, sendPayload, startRelayLoop]
  );

  const handleIncomingOffer = useCallback(
    async (fromId: string, sdp: RTCSessionDescriptionInit) => {
      const pc = createPeerConnectionFor(fromId, 'receiver');
      await pc.setRemoteDescription(new RTCSessionDescription(sdp));

      const queued = pendingIceRef.current.get(fromId) || [];
      for (const candidate of queued) {
        await pc.addIceCandidate(new RTCIceCandidate(candidate)).catch(() => {});
      }
      pendingIceRef.current.delete(fromId);

      const answer = await pc.createAnswer();
      await pc.setLocalDescription(answer);

      sendPayload({
        type: 'webrtc:answer',
        targetId: fromId,
        sdp: pc.localDescription,
      });
    },
    [createPeerConnectionFor, sendPayload]
  );

  const handleIncomingAnswer = useCallback(async (fromId: string, sdp: RTCSessionDescriptionInit) => {
    const pc = pcsRef.current.get(fromId);
    if (!pc) return;
    await pc.setRemoteDescription(new RTCSessionDescription(sdp));
    const queued = pendingIceRef.current.get(fromId) || [];
    for (const candidate of queued) {
      await pc.addIceCandidate(new RTCIceCandidate(candidate)).catch(() => {});
    }
    pendingIceRef.current.delete(fromId);
  }, []);

  const handleIncomingIce = useCallback(async (fromId: string, candidate: RTCIceCandidateInit) => {
    const pc = pcsRef.current.get(fromId);
    if (pc && pc.remoteDescription) {
      await pc.addIceCandidate(new RTCIceCandidate(candidate)).catch(() => {});
    } else {
      const list = pendingIceRef.current.get(fromId) || [];
      list.push(candidate);
      pendingIceRef.current.set(fromId, list);
    }
  }, []);

  useEffect(() => {
    if (connectionState !== 'connected' || pcsRef.current.size === 0) return;

    const pollStats = async () => {
      const firstPc = Array.from(pcsRef.current.values()).find(
        (p) => p.connectionState === 'connected'
      );
      if (!firstPc) return;
      try {
        const stats = await firstPc.getStats();
        let width = 0;
        let height = 0;
        let frameRate = 0;
        let bytes = 0;
        let selectedPairId = '';
        const localCandidates = new Map<string, string>();
        const remoteCandidates = new Map<string, string>();

        stats.forEach((report) => {
          if (report.type === 'local-candidate' && report.id && report.candidateType) {
            localCandidates.set(report.id, report.candidateType);
          }
          if (report.type === 'remote-candidate' && report.id && report.candidateType) {
            remoteCandidates.set(report.id, report.candidateType);
          }
          if (report.type === 'transport' && report.selectedCandidatePairId) {
            selectedPairId = report.selectedCandidatePairId;
          }
          if (
            (report.type === 'inbound-rtp' || report.type === 'outbound-rtp') &&
            report.kind === 'video'
          ) {
            if (typeof report.frameWidth === 'number') width = report.frameWidth;
            if (typeof report.frameHeight === 'number') height = report.frameHeight;
            if (typeof report.framesPerSecond === 'number') frameRate = Math.round(report.framesPerSecond);
            const totalBytes =
              typeof report.bytesReceived === 'number'
                ? report.bytesReceived
                : typeof report.bytesSent === 'number'
                  ? report.bytesSent
                  : 0;
            if (totalBytes > 0) bytes = totalBytes;
          }
        });

        stats.forEach((report) => {
          if (
            report.type === 'candidate-pair' &&
            (report.id === selectedPairId || report.nominated)
          ) {
            const localType = localCandidates.get(report.localCandidateId) || '';
            const remoteType = remoteCandidates.get(report.remoteCandidateId) || '';
            if (localType === 'host' && remoteType === 'host') {
              setTransportMode('local-p2p');
            } else if (localType || remoteType) {
              setTransportMode('internet-p2p');
            }
          }
        });

        let bitrateKbps: number | undefined;
        const now = Date.now();
        if (bytes > 0 && prevBytesRef.current) {
          const dt = (now - prevBytesRef.current.ts) / 1000;
          if (dt > 0) {
            bitrateKbps = Math.round(((bytes - prevBytesRef.current.bytes) * 8) / dt / 1000);
          }
        }
        if (bytes > 0) {
          prevBytesRef.current = { bytes, ts: now };
        }

        if (width > 0 && height > 0) {
          setStreamStats({ width, height, frameRate, bitrateKbps });
        }
      } catch {}
    };

    void pollStats();
    const timer = window.setInterval(pollStats, 2000);
    return () => clearInterval(timer);
  }, [connectionState]);

  useEffect(() => {
    return () => {
      stopAll();
    };
  }, [stopAll]);

  return {
    localStream,
    remoteStream,
    connectionState,
    transportMode,
    isRelaying,
    mediaError,
    streamStats,
    clearMediaError: () => setMediaError(null),
    acquireLocalMedia,
    switchLocalMedia,
    startOfferToPeer,
    removePeer,
    handleIncomingOffer,
    handleIncomingAnswer,
    handleIncomingIce,
    startRelayLoop,
    stopRelayLoop,
    stopAll,
    stopLocalCapture,
    closePeerConnection: closeAllPeerConnections,
  };
}
