import { useCallback, useEffect, useRef, useState } from 'react';

interface UseViewerCamerasOptions {
  sendPayload: (payload: Record<string, unknown>) => void;
  onLocalCamEnded?: () => void;
}

const DEFAULT_ICE_SERVERS: RTCIceServer[] = [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun1.l.google.com:19302' },
];

export function useViewerCameras({ sendPayload, onLocalCamEnded }: UseViewerCamerasOptions) {
  const onLocalCamEndedRef = useRef(onLocalCamEnded);
  onLocalCamEndedRef.current = onLocalCamEnded;

  // Viewer side: outgoing camera + mic stream to Host
  const [localCamStream, setLocalCamStream] = useState<MediaStream | null>(null);
  const [camFacingMode, setCamFacingMode] = useState<'user' | 'environment'>('user');
  const [micMuted, setMicMuted] = useState(true);
  const [camError, setCamError] = useState<string | null>(null);

  // Host side: incoming viewer camera + mic MediaStreams keyed by viewer clientId
  const [viewerCamStreams, setViewerCamStreams] = useState<Record<string, MediaStream>>({});

  const iceServersRef = useRef<RTCIceServer[]>(DEFAULT_ICE_SERVERS);
  const localCamStreamRef = useRef<MediaStream | null>(null);
  const viewerOutPcRef = useRef<RTCPeerConnection | null>(null);
  const hostIdRef = useRef<string | null>(null);
  const hostCamPcsRef = useRef<Map<string, RTCPeerConnection>>(new Map());
  const pendingIceRef = useRef<Map<string, RTCIceCandidateInit[]>>(new Map());

  // Relay fallback for viewer camera video
  const relayTimerRef = useRef<number | null>(null);
  const relayVideoRef = useRef<HTMLVideoElement | null>(null);
  const fallbackTimerRef = useRef<number | null>(null);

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

  const stopCamRelayLoop = useCallback(() => {
    if (fallbackTimerRef.current !== null) {
      clearTimeout(fallbackTimerRef.current);
      fallbackTimerRef.current = null;
    }
    if (relayTimerRef.current !== null) {
      clearInterval(relayTimerRef.current);
      relayTimerRef.current = null;
    }
    if (relayVideoRef.current) {
      relayVideoRef.current.srcObject = null;
      relayVideoRef.current = null;
    }
  }, []);

  const startCamRelayLoop = useCallback(() => {
    const stream = localCamStreamRef.current;
    if (!stream || relayTimerRef.current !== null) return;

    const video = document.createElement('video');
    video.muted = true;
    video.playsInline = true;
    video.srcObject = stream;
    video.play().catch(() => {});
    relayVideoRef.current = video;

    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');

    relayTimerRef.current = window.setInterval(() => {
      if (!ctx || video.videoWidth === 0 || video.videoHeight === 0) return;
      const maxW = 420;
      const scale = Math.min(1, maxW / video.videoWidth);
      const w = Math.max(2, Math.round(video.videoWidth * scale));
      const h = Math.max(2, Math.round(video.videoHeight * scale));
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
      }
      ctx.drawImage(video, 0, 0, w, h);
      const dataUrl = canvas.toDataURL('image/jpeg', 0.6);
      sendPayload({
        type: 'cam:frame',
        dataUrl,
        width: w,
        height: h,
      });
    }, 160);
  }, [sendPayload]);

  const stopMyCamera = useCallback(
    (notifyHost = true) => {
      stopCamRelayLoop();
      if (viewerOutPcRef.current) {
        viewerOutPcRef.current.onicecandidate = null;
        viewerOutPcRef.current.onconnectionstatechange = null;
        viewerOutPcRef.current.close();
        viewerOutPcRef.current = null;
      }
      if (localCamStreamRef.current) {
        localCamStreamRef.current.getTracks().forEach((t) => {
          t.onended = null;
          t.stop();
        });
        localCamStreamRef.current = null;
      }
      setLocalCamStream(null);
      setMicMuted(true);
      if (notifyHost && hostIdRef.current) {
        sendPayload({ type: 'cam:stop' });
        sendPayload({ type: 'cam:status', camActive: false, micActive: false });
      }
      hostIdRef.current = null;
    },
    [sendPayload, stopCamRelayLoop]
  );

  const acquireCameraStream = useCallback(
    async (
      facing: 'user' | 'environment' = 'user',
      includeAudio = true
    ): Promise<MediaStream | null> => {
      setCamError(null);
      if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
        setCamError('Camera is not supported in this browser.');
        return null;
      }

      try {
        return await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: facing,
            width: { ideal: 640 },
            height: { ideal: 480 },
            frameRate: { ideal: 24 },
          },
          audio: includeAudio
            ? {
                echoCancellation: true,
                noiseSuppression: true,
                autoGainControl: true,
              }
            : false,
        });
      } catch (err) {
        // Fallback to video-only if microphone hardware/permission fails while camera is allowed
        if (includeAudio) {
          try {
            return await navigator.mediaDevices.getUserMedia({
              video: {
                facingMode: facing,
                width: { ideal: 640 },
                height: { ideal: 480 },
                frameRate: { ideal: 24 },
              },
              audio: false,
            });
          } catch (videoErr) {
            const msg =
              videoErr instanceof Error
                ? videoErr.name === 'NotAllowedError'
                  ? 'Camera permission is required to watch this broadcast.'
                  : videoErr.message
                : 'Unable to access your camera.';
            setCamError(msg);
            return null;
          }
        }
        const msg =
          err instanceof Error
            ? err.name === 'NotAllowedError'
              ? 'Camera permission is required to watch this broadcast.'
              : err.message
            : 'Unable to access your camera.';
        setCamError(msg);
        return null;
      }
    },
    []
  );

  const sendCamOfferToHost = useCallback(
    async (stream: MediaStream, hostId: string) => {
      if (viewerOutPcRef.current) {
        viewerOutPcRef.current.onicecandidate = null;
        viewerOutPcRef.current.onconnectionstatechange = null;
        viewerOutPcRef.current.close();
        viewerOutPcRef.current = null;
      }
      pendingIceRef.current.delete(hostId);

      const pc = new RTCPeerConnection({
        iceServers: iceServersRef.current,
        iceCandidatePoolSize: 2,
      });
      viewerOutPcRef.current = pc;

      pc.onicecandidate = (event) => {
        if (event.candidate) {
          sendPayload({
            type: 'cam:ice',
            targetId: hostId,
            candidate: event.candidate.toJSON(),
          });
        }
      };

      pc.onconnectionstatechange = () => {
        const state = pc.connectionState;
        if (state === 'connected') {
          stopCamRelayLoop();
        } else if ((state === 'failed' || state === 'disconnected') && localCamStreamRef.current) {
          startCamRelayLoop();
        }
      };

      for (const track of stream.getTracks()) {
        const sender = pc.addTrack(track, stream);
        if (track.kind === 'video') {
          try {
            const params = sender.getParameters();
            if (!params.encodings || params.encodings.length === 0) {
              params.encodings = [{}];
            }
            params.encodings[0].maxBitrate = 600_000;
            await sender.setParameters(params);
          } catch {}
        }
      }

      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);
      sendPayload({
        type: 'cam:offer',
        targetId: hostId,
        sdp: pc.localDescription,
      });

      if (fallbackTimerRef.current !== null) {
        clearTimeout(fallbackTimerRef.current);
      }
      fallbackTimerRef.current = window.setTimeout(() => {
        if (
          viewerOutPcRef.current &&
          viewerOutPcRef.current.connectionState !== 'connected' &&
          localCamStreamRef.current
        ) {
          startCamRelayLoop();
        }
      }, 6000);
    },
    [sendPayload, startCamRelayLoop, stopCamRelayLoop]
  );

  const startMyCamera = useCallback(
    async (
      hostId: string,
      facing: 'user' | 'environment' = 'user',
      includeAudio = false,
      preacquiredStream?: MediaStream | null
    ): Promise<boolean> => {
      if (!hostId) return false;
      setCamError(null);
      setCamFacingMode(facing);
      hostIdRef.current = hostId;

      const stream = preacquiredStream ?? (await acquireCameraStream(facing, includeAudio));
      if (!stream) {
        hostIdRef.current = null;
        return false;
      }

      if (localCamStreamRef.current && localCamStreamRef.current !== stream) {
        localCamStreamRef.current.getTracks().forEach((t) => {
          t.onended = null;
          t.stop();
        });
      }

      // Strictly enforce ZERO audio tracks on initial camera share until Host approves mic
      stream.getAudioTracks().forEach((t) => {
        t.enabled = false;
        t.stop();
        stream.removeTrack(t);
      });

      localCamStreamRef.current = stream;
      setLocalCamStream(stream);
      setMicMuted(true);

      const videoTrack = stream.getVideoTracks()[0];
      if (videoTrack) {
        videoTrack.onended = () => {
          stopMyCamera(true);
          onLocalCamEndedRef.current?.();
        };
      }

      sendPayload({ type: 'cam:status', camActive: true, micActive: false });
      await sendCamOfferToHost(stream, hostId);
      return true;
    },
    [acquireCameraStream, sendCamOfferToHost, sendPayload, stopMyCamera]
  );

  const applyHostMicControl = useCallback(
    async (enabled: boolean) => {
      const stream = localCamStreamRef.current;
      const hostId = hostIdRef.current;
      if (!stream) return;

      if (!enabled) {
        // Stop and remove all audio tracks so OS mic indicator turns OFF and zero audio can leak
        const existingAudio = stream.getAudioTracks();
        const hadAudio = existingAudio.length > 0;
        existingAudio.forEach((t) => {
          t.enabled = false;
          t.stop();
          stream.removeTrack(t);
        });
        setMicMuted(true);
        sendPayload({ type: 'cam:status', camActive: true, micActive: false });
        if (hadAudio && hostId) {
          await sendCamOfferToHost(stream, hostId);
        }
        return;
      }

      // Host explicitly approved / unmuted mic — request audio track NOW
      let audioTracks = stream.getAudioTracks().filter((t) => t.readyState === 'live');
      if (audioTracks.length === 0 && navigator.mediaDevices?.getUserMedia) {
        try {
          const micStream = await navigator.mediaDevices.getUserMedia({
            audio: {
              echoCancellation: true,
              noiseSuppression: true,
              autoGainControl: true,
            },
            video: false,
          });
          const newAudioTrack = micStream.getAudioTracks()[0];
          if (newAudioTrack) {
            newAudioTrack.enabled = true;
            stream.addTrack(newAudioTrack);
            audioTracks = [newAudioTrack];
            if (hostId) {
              await sendCamOfferToHost(stream, hostId);
            }
          }
        } catch {
          setCamError('Host approved your mic, but microphone permission was denied.');
        }
      } else {
        audioTracks.forEach((t) => {
          t.enabled = true;
        });
      }

      const micActive = audioTracks.length > 0;
      setMicMuted(!micActive);
      sendPayload({
        type: 'cam:status',
        camActive: true,
        micActive,
      });
    },
    [sendCamOfferToHost, sendPayload]
  );

  const switchMyCamera = useCallback(
    async (nextFacing: 'user' | 'environment') => {
      if (!localCamStreamRef.current) return;
      setCamError(null);
      setCamFacingMode(nextFacing);

      let newVideoStream: MediaStream;
      try {
        newVideoStream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: nextFacing,
            width: { ideal: 640 },
            height: { ideal: 480 },
            frameRate: { ideal: 24 },
          },
          audio: false,
        });
      } catch (err) {
        const msg =
          err instanceof Error
            ? err.name === 'NotAllowedError'
              ? 'Camera switch permission was cancelled.'
              : err.message
            : 'Unable to switch camera.';
        setCamError(msg);
        return;
      }

      const newTrack = newVideoStream.getVideoTracks()[0];
      const pc = viewerOutPcRef.current;
      if (pc && newTrack) {
        const sender = pc.getSenders().find((s) => s.track?.kind === 'video');
        if (sender) {
          await sender.replaceTrack(newTrack).catch(() => {});
        }
      }

      const existingAudioTracks = localCamStreamRef.current.getAudioTracks();
      localCamStreamRef.current.getVideoTracks().forEach((t) => {
        t.onended = null;
        t.stop();
      });

      const combinedStream = new MediaStream([
        ...(newTrack ? [newTrack] : []),
        ...existingAudioTracks,
      ]);

      localCamStreamRef.current = combinedStream;
      setLocalCamStream(combinedStream);

      if (relayVideoRef.current) {
        relayVideoRef.current.srcObject = combinedStream;
        relayVideoRef.current.play().catch(() => {});
      }

      if (newTrack) {
        newTrack.onended = () => {
          stopMyCamera(true);
          onLocalCamEndedRef.current?.();
        };
      }
    },
    [stopMyCamera]
  );

  const removeViewerCam = useCallback((viewerId: string) => {
    const pc = hostCamPcsRef.current.get(viewerId);
    if (pc) {
      pc.onicecandidate = null;
      pc.ontrack = null;
      pc.onconnectionstatechange = null;
      pc.close();
      hostCamPcsRef.current.delete(viewerId);
    }
    pendingIceRef.current.delete(viewerId);
    setViewerCamStreams((prev) => {
      if (!(viewerId in prev)) return prev;
      const next = { ...prev };
      delete next[viewerId];
      return next;
    });
  }, []);

  const handleIncomingCamOffer = useCallback(
    async (fromId: string, sdp: RTCSessionDescriptionInit) => {
      const existing = hostCamPcsRef.current.get(fromId);
      if (existing) {
        existing.onicecandidate = null;
        existing.ontrack = null;
        existing.onconnectionstatechange = null;
        existing.close();
      }

      const pc = new RTCPeerConnection({
        iceServers: iceServersRef.current,
        iceCandidatePoolSize: 2,
      });
      hostCamPcsRef.current.set(fromId, pc);

      pc.onicecandidate = (event) => {
        if (event.candidate) {
          sendPayload({
            type: 'cam:ice',
            targetId: fromId,
            candidate: event.candidate.toJSON(),
          });
        }
      };

      pc.ontrack = (event) => {
        const [stream] = event.streams;
        if (stream) {
          setViewerCamStreams((prev) => ({ ...prev, [fromId]: stream }));
        }
      };

      pc.onconnectionstatechange = () => {
        if (pc.connectionState === 'closed' || pc.connectionState === 'failed') {
          setViewerCamStreams((prev) => {
            if (!(fromId in prev)) return prev;
            const next = { ...prev };
            delete next[fromId];
            return next;
          });
        }
      };

      await pc.setRemoteDescription(new RTCSessionDescription(sdp));
      const queued = pendingIceRef.current.get(fromId) || [];
      for (const c of queued) {
        await pc.addIceCandidate(new RTCIceCandidate(c)).catch(() => {});
      }
      pendingIceRef.current.delete(fromId);

      const answer = await pc.createAnswer();
      await pc.setLocalDescription(answer);

      sendPayload({
        type: 'cam:answer',
        targetId: fromId,
        sdp: pc.localDescription,
      });
    },
    [sendPayload]
  );

  const handleIncomingCamAnswer = useCallback(
    async (fromId: string, sdp: RTCSessionDescriptionInit) => {
      const pc = viewerOutPcRef.current;
      if (!pc || hostIdRef.current !== fromId) return;
      await pc.setRemoteDescription(new RTCSessionDescription(sdp));
      const queued = pendingIceRef.current.get(fromId) || [];
      for (const c of queued) {
        await pc.addIceCandidate(new RTCIceCandidate(c)).catch(() => {});
      }
      pendingIceRef.current.delete(fromId);
    },
    []
  );

  const handleIncomingCamIce = useCallback(
    async (fromId: string, candidate: RTCIceCandidateInit) => {
      const pc =
        hostIdRef.current === fromId
          ? viewerOutPcRef.current
          : hostCamPcsRef.current.get(fromId);
      if (pc && pc.remoteDescription) {
        await pc.addIceCandidate(new RTCIceCandidate(candidate)).catch(() => {});
      } else {
        const list = pendingIceRef.current.get(fromId) || [];
        list.push(candidate);
        pendingIceRef.current.set(fromId, list);
      }
    },
    []
  );

  const resetAllViewerCams = useCallback(() => {
    stopMyCamera(false);
    for (const vid of Array.from(hostCamPcsRef.current.keys())) {
      removeViewerCam(vid);
    }
    pendingIceRef.current.clear();
    setViewerCamStreams({});
    setCamError(null);
  }, [removeViewerCam, stopMyCamera]);

  useEffect(() => {
    return () => {
      resetAllViewerCams();
    };
  }, [resetAllViewerCams]);

  return {
    localCamStream,
    camFacingMode,
    micMuted,
    camError,
    clearCamError: () => setCamError(null),
    viewerCamStreams,
    acquireCameraStream,
    startMyCamera,
    applyHostMicControl,
    switchMyCamera,
    stopMyCamera,
    removeViewerCam,
    handleIncomingCamOffer,
    handleIncomingCamAnswer,
    handleIncomingCamIce,
    resetAllViewerCams,
  };
}
