import express from 'express';
import fs from 'fs';
import http from 'http';
import os from 'os';
import path from 'path';
import { fileURLToPath } from 'url';
import JSZip from 'jszip';
import { WebSocketServer, WebSocket } from 'ws';
import { createServer as createViteServer } from 'vite';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

interface DeviceRecord {
  clientId: string;
  pin: string;
  deviceName: string;
  deviceType: 'desktop' | 'mobile' | 'tablet';
  role: 'idle' | 'host' | 'viewer';
  roomId: string | null;
  joinedAt: string;
  camActive: boolean;
  micActive: boolean;
  hostMicAllowed: boolean;
  micRequested: boolean;
  ws: WebSocket;
}

interface StrokePoint {
  x: number;
  y: number;
}

interface AnnotationStroke {
  id: string;
  tool: 'pen' | 'highlighter' | 'arrow' | 'rect';
  color: string;
  width: number;
  points: StrokePoint[];
  authorId: string;
}

interface RoomRecord {
  roomId: string;
  hostId: string;
  viewerIds: Set<string>;
  strokes: AnnotationStroke[];
}

const devices = new Map<string, DeviceRecord>();
const pinToClientId = new Map<string, string>();
const rooms = new Map<string, RoomRecord>();

function generateUniquePin(): string {
  for (let attempt = 0; attempt < 50; attempt++) {
    const code = Math.floor(100000 + Math.random() * 900000).toString();
    if (!pinToClientId.has(code)) {
      return code;
    }
  }
  return Date.now().toString().slice(-6);
}

function generateClientId(): string {
  return `mv_${Math.random().toString(36).slice(2, 10)}`;
}

function sendJson(ws: WebSocket, payload: Record<string, unknown>) {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(payload));
  }
}

function getRoomViewersList(room: RoomRecord) {
  const result: Array<{
    clientId: string;
    pin: string;
    deviceName: string;
    deviceType: 'desktop' | 'mobile' | 'tablet';
    joinedAt: string;
    camActive: boolean;
    micActive: boolean;
    hostMicAllowed: boolean;
    micRequested: boolean;
  }> = [];

  for (const vid of room.viewerIds) {
    const v = devices.get(vid);
    if (v) {
      result.push({
        clientId: v.clientId,
        pin: v.pin,
        deviceName: v.deviceName,
        deviceType: v.deviceType,
        joinedAt: v.joinedAt,
        camActive: v.camActive,
        micActive: v.micActive,
        hostMicAllowed: v.hostMicAllowed,
        micRequested: v.micRequested,
      });
    }
  }
  return result;
}

function broadcastRoomViewers(room: RoomRecord) {
  const viewers = getRoomViewersList(room);
  const host = devices.get(room.hostId);
  if (host) {
    sendJson(host.ws, { type: 'room:viewers', viewers });
  }
  for (const vid of room.viewerIds) {
    const viewer = devices.get(vid);
    if (viewer) {
      sendJson(viewer.ws, { type: 'room:viewers', viewers });
    }
  }
}

function broadcastToRoomPeers(
  room: RoomRecord,
  senderId: string,
  payload: Record<string, unknown>
) {
  if (room.hostId !== senderId) {
    const host = devices.get(room.hostId);
    if (host) sendJson(host.ws, payload);
  }
  for (const vid of room.viewerIds) {
    if (vid !== senderId) {
      const viewer = devices.get(vid);
      if (viewer) sendJson(viewer.ws, payload);
    }
  }
}

function broadcastDeviceList() {
  const list = Array.from(devices.values()).map((d) => {
    const room = d.roomId ? rooms.get(d.roomId) : undefined;
    return {
      clientId: d.clientId,
      pin: d.pin,
      deviceName: d.deviceName,
      deviceType: d.deviceType,
      busy: d.role !== 'idle',
      isHosting: d.role === 'host',
      viewerCount: d.role === 'host' && room ? room.viewerIds.size : 0,
    };
  });

  for (const device of devices.values()) {
    sendJson(device.ws, {
      type: 'devices:update',
      devices: list.filter((item) => item.clientId !== device.clientId),
    });
  }
}

function leaveCurrentSession(device: DeviceRecord, reason = 'Session ended') {
  device.camActive = false;
  device.micActive = false;
  device.micRequested = false;
  if (!device.roomId) {
    device.role = 'idle';
    return;
  }

  const room = rooms.get(device.roomId);
  if (!room) {
    device.roomId = null;
    device.role = 'idle';
    return;
  }

  if (room.hostId === device.clientId) {
    // Host ended broadcast: notify all viewers and dissolve room
    for (const vid of room.viewerIds) {
      const viewer = devices.get(vid);
      if (viewer) {
        viewer.roomId = null;
        viewer.role = 'idle';
        viewer.camActive = false;
        viewer.micActive = false;
        viewer.hostMicAllowed = false;
        viewer.micRequested = false;
        sendJson(viewer.ws, {
          type: 'cast:ended',
          byId: device.clientId,
          reason,
        });
      }
    }
    rooms.delete(room.roomId);
    device.roomId = null;
    device.role = 'idle';
  } else {
    // Viewer left room
    room.viewerIds.delete(device.clientId);
    device.roomId = null;
    device.role = 'idle';

    const host = devices.get(room.hostId);
    if (host) {
      sendJson(host.ws, {
        type: 'host:viewer_left',
        viewerId: device.clientId,
      });
    }
    broadcastRoomViewers(room);
  }
}

async function startServer() {
  const app = express();
  const server = http.createServer(app);
  const wss = new WebSocketServer({ noServer: true });

  server.on('upgrade', (req, socket, head) => {
    const pathname = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`).pathname;
    if (pathname === '/ws') {
      wss.handleUpgrade(req, socket, head, (ws) => {
        wss.emit('connection', ws, req);
      });
    }
  });

  app.use(express.json());

  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      activeDevices: devices.size,
      activeRooms: rooms.size,
      timestamp: new Date().toISOString(),
    });
  });

  app.get('/api/ice-servers', (_req, res) => {
    const iceServers: Array<Record<string, unknown>> = [
      { urls: 'stun:stun.l.google.com:19302' },
      { urls: 'stun:stun1.l.google.com:19302' },
      { urls: 'stun:stun2.l.google.com:19302' },
    ];
    if (process.env.TURN_URL) {
      iceServers.push({
        urls: process.env.TURN_URL,
        username: process.env.TURN_USERNAME || undefined,
        credential: process.env.TURN_CREDENTIAL || undefined,
      });
    }
    res.json({ iceServers });
  });

  app.get('/api/network-info', (_req, res) => {
    const interfaces = os.networkInterfaces();
    const lanIps: string[] = [];
    for (const entries of Object.values(interfaces)) {
      if (!entries) continue;
      for (const entry of entries) {
        if (entry.family === 'IPv4' && !entry.internal) {
          lanIps.push(entry.address);
        }
      }
    }
    res.json({
      lanIps,
      port: Number(process.env.PORT) || 3000,
    });
  });

  app.get('/api/download-zip', async (_req, res) => {
    try {
      const zip = new JSZip();
      const rootDir = __dirname;

      const rootFiles = [
        'package.json',
        'tsconfig.json',
        'vite.config.ts',
        'index.html',
        'server.ts',
        'metadata.json',
        '.env.example',
        '.gitignore',
        '.node-version',
        'render.yaml',
        'README.md',
      ];

      for (const fileName of rootFiles) {
        const fullPath = path.join(rootDir, fileName);
        if (fs.existsSync(fullPath) && fs.statSync(fullPath).isFile()) {
          zip.file(`myview/${fileName}`, fs.readFileSync(fullPath), { createFolders: false });
        }
      }

      const addDirRecursive = (dirPath: string, zipPrefix: string) => {
        if (!fs.existsSync(dirPath)) return;
        const entries = fs.readdirSync(dirPath, { withFileTypes: true });
        for (const entry of entries) {
          const fullEntry = path.join(dirPath, entry.name);
          const zipEntryPath = `${zipPrefix}/${entry.name}`;
          if (entry.isDirectory()) {
            addDirRecursive(fullEntry, zipEntryPath);
          } else if (entry.isFile()) {
            zip.file(zipEntryPath, fs.readFileSync(fullEntry), { createFolders: false });
          }
        }
      };

      addDirRecursive(path.join(rootDir, 'src'), 'myview/src');
      addDirRecursive(path.join(rootDir, 'public'), 'myview/public');
      addDirRecursive(path.join(rootDir, 'dist'), 'myview/dist');

      const buffer = await zip.generateAsync({
        type: 'nodebuffer',
        platform: 'DOS',
        compression: 'DEFLATE',
        compressionOptions: { level: 6 },
      });

      res.setHeader('Content-Type', 'application/zip');
      res.setHeader('Content-Disposition', 'attachment; filename="myview-compiled.zip"');
      res.setHeader('Content-Length', String(buffer.length));
      res.setHeader('Cache-Control', 'no-store');
      res.end(buffer);
    } catch (err) {
      console.error('Failed to build zip:', err);
      res.status(500).json({ error: 'Unable to package project zip.' });
    }
  });

  wss.on('connection', (ws) => {
    const clientId = generateClientId();
    const pin = generateUniquePin();

    const record: DeviceRecord = {
      clientId,
      pin,
      deviceName: `MyView Device ${pin.slice(0, 3)}`,
      deviceType: 'desktop',
      role: 'idle',
      roomId: null,
      joinedAt: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      camActive: false,
      micActive: false,
      hostMicAllowed: false,
      micRequested: false,
      ws,
    };

    devices.set(clientId, record);
    pinToClientId.set(pin, clientId);

    sendJson(ws, {
      type: 'session:init',
      clientId,
      pin,
      deviceName: record.deviceName,
    });

    broadcastDeviceList();

    ws.on('message', (raw) => {
      let data: Record<string, unknown>;
      try {
        data = JSON.parse(raw.toString()) as Record<string, unknown>;
      } catch {
        return;
      }

      const msgType = typeof data.type === 'string' ? data.type : '';

      switch (msgType) {
        case 'device:register': {
          if (typeof data.deviceName === 'string' && data.deviceName.trim()) {
            record.deviceName = data.deviceName.trim().slice(0, 40);
          }
          if (
            data.deviceType === 'desktop' ||
            data.deviceType === 'mobile' ||
            data.deviceType === 'tablet'
          ) {
            record.deviceType = data.deviceType;
          }
          if (typeof data.preferredPin === 'string' && /^\d{6}$/.test(data.preferredPin)) {
            const owner = pinToClientId.get(data.preferredPin);
            if ((!owner || owner === clientId) && data.preferredPin !== record.pin) {
              pinToClientId.delete(record.pin);
              record.pin = data.preferredPin;
              pinToClientId.set(record.pin, clientId);
              sendJson(ws, {
                type: 'session:init',
                clientId,
                pin: record.pin,
                deviceName: record.deviceName,
              });
            }
          }
          if (record.roomId) {
            const room = rooms.get(record.roomId);
            if (room) broadcastRoomViewers(room);
          }
          broadcastDeviceList();
          break;
        }

        case 'broadcast:start': {
          // Host starts a multi-viewer broadcast room using their own PIN
          if (record.roomId && record.role === 'viewer') {
            leaveCurrentSession(record);
          }
          const roomId = `room_${clientId}`;
          let room = rooms.get(roomId);
          if (!room) {
            room = {
              roomId,
              hostId: clientId,
              viewerIds: new Set(),
              strokes: [],
            };
            rooms.set(roomId, room);
          }
          record.role = 'host';
          record.roomId = roomId;

          sendJson(ws, {
            type: 'broadcast:started',
            roomId,
            pin: record.pin,
            viewers: getRoomViewersList(room),
            strokes: room.strokes,
          });
          broadcastDeviceList();
          break;
        }

        case 'broadcast:join': {
          const targetPin =
            typeof data.targetPin === 'string'
              ? data.targetPin.replace(/\D/g, '')
              : '';
          const targetIdInput =
            typeof data.targetId === 'string' ? data.targetId : '';
          const hostId =
            targetIdInput || (targetPin ? pinToClientId.get(targetPin) || '' : '');

          if (!hostId || hostId === clientId) {
            sendJson(ws, {
              type: 'cast:error',
              message: 'No active MyView broadcast found for that PIN.',
            });
            return;
          }

          const host = devices.get(hostId);
          if (!host || host.role !== 'host' || !host.roomId) {
            sendJson(ws, {
              type: 'cast:error',
              message: `${host ? host.deviceName : 'That device'} is not broadcasting right now. Start Broadcast on the host first.`,
            });
            return;
          }

          const room = rooms.get(host.roomId);
          if (!room) {
            sendJson(ws, {
              type: 'cast:error',
              message: 'Broadcast room is no longer active.',
            });
            return;
          }

          if (record.roomId && record.roomId !== room.roomId) {
            leaveCurrentSession(record);
          }

          if (typeof data.viewerName === 'string' && data.viewerName.trim()) {
            record.deviceName = data.viewerName.trim().slice(0, 36);
          }

          record.role = 'viewer';
          record.roomId = room.roomId;
          record.hostMicAllowed = false;
          record.micActive = false;
          record.micRequested = false;
          record.joinedAt = new Date().toLocaleTimeString([], {
            hour: '2-digit',
            minute: '2-digit',
          });
          room.viewerIds.add(clientId);

          const viewersList = getRoomViewersList(room);

          sendJson(ws, {
            type: 'cast:incoming',
            fromId: host.clientId,
            fromName: host.deviceName,
            fromPin: host.pin,
            roomId: room.roomId,
            strokes: room.strokes,
            viewers: viewersList,
          });

          sendJson(host.ws, {
            type: 'host:viewer_joined',
            viewer: {
              clientId: record.clientId,
              pin: record.pin,
              deviceName: record.deviceName,
              deviceType: record.deviceType,
              joinedAt: record.joinedAt,
              camActive: record.camActive,
              micActive: record.micActive,
              hostMicAllowed: record.hostMicAllowed,
              micRequested: record.micRequested,
            },
            viewers: viewersList,
          });

          broadcastRoomViewers(room);
          broadcastDeviceList();
          break;
        }

        case 'cast:request': {
          // Push-cast directly to a target receiver PIN, while also supporting additional viewers joining
          const targetPin =
            typeof data.targetPin === 'string'
              ? data.targetPin.replace(/\D/g, '')
              : '';
          const targetIdInput =
            typeof data.targetId === 'string' ? data.targetId : '';
          const resolvedTargetId =
            targetIdInput || (targetPin ? pinToClientId.get(targetPin) || '' : '');

          if (!resolvedTargetId || resolvedTargetId === clientId) {
            sendJson(ws, {
              type: 'cast:error',
              message: 'No active MyView receiver found for that PIN.',
            });
            return;
          }

          const target = devices.get(resolvedTargetId);
          if (!target) {
            sendJson(ws, {
              type: 'cast:error',
              message: 'Target device is offline or unavailable.',
            });
            return;
          }

          if (target.role !== 'idle' && target.roomId !== `room_${clientId}`) {
            sendJson(ws, {
              type: 'cast:error',
              message: `${target.deviceName} is already in another mirroring session.`,
            });
            return;
          }

          if (record.roomId && record.role === 'viewer') {
            leaveCurrentSession(record);
          }

          const roomId = `room_${clientId}`;
          let room = rooms.get(roomId);
          if (!room) {
            room = {
              roomId,
              hostId: clientId,
              viewerIds: new Set(),
              strokes: [],
            };
            rooms.set(roomId, room);
          }

          record.role = 'host';
          record.roomId = roomId;

          target.role = 'viewer';
          target.roomId = roomId;
          target.joinedAt = new Date().toLocaleTimeString([], {
            hour: '2-digit',
            minute: '2-digit',
          });
          room.viewerIds.add(target.clientId);

          const viewersList = getRoomViewersList(room);

          sendJson(target.ws, {
            type: 'cast:incoming',
            fromId: clientId,
            fromName: record.deviceName,
            fromPin: record.pin,
            roomId,
            strokes: room.strokes,
            viewers: viewersList,
          });

          sendJson(ws, {
            type: 'cast:ready',
            targetId: target.clientId,
            targetName: target.deviceName,
            targetPin: target.pin,
            roomId,
            strokes: room.strokes,
            viewers: viewersList,
          });

          broadcastRoomViewers(room);
          broadcastDeviceList();
          break;
        }

        case 'room:kick': {
          const viewerId = typeof data.viewerId === 'string' ? data.viewerId : '';
          if (!record.roomId || record.role !== 'host' || !viewerId) return;
          const room = rooms.get(record.roomId);
          if (!room || !room.viewerIds.has(viewerId)) return;

          const targetViewer = devices.get(viewerId);
          room.viewerIds.delete(viewerId);
          if (targetViewer) {
            targetViewer.roomId = null;
            targetViewer.role = 'idle';
            targetViewer.camActive = false;
            targetViewer.micActive = false;
            sendJson(targetViewer.ws, {
              type: 'cast:ended',
              byId: clientId,
              reason: 'Removed by host',
            });
          }

          sendJson(ws, {
            type: 'host:viewer_left',
            viewerId,
          });
          broadcastRoomViewers(room);
          broadcastDeviceList();
          break;
        }

        case 'cast:stop': {
          leaveCurrentSession(record, 'Host stopped sharing');
          broadcastDeviceList();
          break;
        }

        case 'webrtc:offer':
        case 'webrtc:answer':
        case 'webrtc:ice': {
          const targetId = typeof data.targetId === 'string' ? data.targetId : '';
          if (!targetId) return;
          const target = devices.get(targetId);
          if (!target) return;
          sendJson(target.ws, {
            ...data,
            fromId: clientId,
          });
          break;
        }

        case 'draw:stroke': {
          const room = record.roomId ? rooms.get(record.roomId) : undefined;
          const stroke = data.stroke as AnnotationStroke | undefined;
          if (!room || !stroke || typeof stroke.id !== 'string') return;
          if (!room.strokes.some((s) => s.id === stroke.id)) {
            room.strokes.push(stroke);
          }
          broadcastToRoomPeers(room, clientId, {
            type: 'draw:stroke',
            stroke,
          });
          break;
        }

        case 'draw:undo': {
          const room = record.roomId ? rooms.get(record.roomId) : undefined;
          const strokeId = typeof data.strokeId === 'string' ? data.strokeId : '';
          if (!room) return;
          room.strokes = strokeId
            ? room.strokes.filter((s) => s.id !== strokeId)
            : room.strokes.slice(0, -1);
          broadcastToRoomPeers(room, clientId, {
            type: 'draw:undo',
            strokeId,
          });
          break;
        }

        case 'draw:clear': {
          const room = record.roomId ? rooms.get(record.roomId) : undefined;
          if (!room) return;
          room.strokes = [];
          broadcastToRoomPeers(room, clientId, { type: 'draw:clear' });
          break;
        }

        case 'draw:laser': {
          const room = record.roomId ? rooms.get(record.roomId) : undefined;
          if (!room) return;
          broadcastToRoomPeers(room, clientId, {
            type: 'draw:laser',
            point: data.point ?? null,
          });
          break;
        }

        case 'relay:frame': {
          const room = record.roomId ? rooms.get(record.roomId) : undefined;
          if (!room || room.hostId !== clientId || typeof data.dataUrl !== 'string') return;
          const targetIds = Array.isArray(data.targetIds)
            ? (data.targetIds as string[])
            : Array.from(room.viewerIds);
          for (const vid of targetIds) {
            if (!room.viewerIds.has(vid)) continue;
            const viewer = devices.get(vid);
            if (viewer) {
              sendJson(viewer.ws, {
                type: 'relay:frame',
                dataUrl: data.dataUrl,
                width: typeof data.width === 'number' ? data.width : 0,
                height: typeof data.height === 'number' ? data.height : 0,
              });
            }
          }
          break;
        }

        case 'relay:stop': {
          const room = record.roomId ? rooms.get(record.roomId) : undefined;
          if (!room || room.hostId !== clientId) return;
          const targetIds = Array.isArray(data.targetIds)
            ? (data.targetIds as string[])
            : Array.from(room.viewerIds);
          for (const vid of targetIds) {
            const viewer = devices.get(vid);
            if (viewer) {
              sendJson(viewer.ws, { type: 'relay:stop' });
            }
          }
          break;
        }

        case 'cam:offer':
        case 'cam:answer':
        case 'cam:ice': {
          const targetId = typeof data.targetId === 'string' ? data.targetId : '';
          if (!targetId || !record.roomId) return;
          const target = devices.get(targetId);
          if (!target || target.roomId !== record.roomId) return;
          sendJson(target.ws, {
            ...data,
            fromId: clientId,
          });
          break;
        }

        case 'cam:status': {
          record.camActive = Boolean(data.camActive);
          record.micActive = record.hostMicAllowed && record.camActive && Boolean(data.micActive);
          const room = record.roomId ? rooms.get(record.roomId) : undefined;
          if (room) {
            broadcastRoomViewers(room);
          }
          break;
        }

        case 'cam:frame': {
          const room = record.roomId ? rooms.get(record.roomId) : undefined;
          if (!room || record.role !== 'viewer' || typeof data.dataUrl !== 'string') return;
          const host = devices.get(room.hostId);
          if (host) {
            sendJson(host.ws, {
              type: 'cam:frame',
              fromId: clientId,
              dataUrl: data.dataUrl,
              width: typeof data.width === 'number' ? data.width : 0,
              height: typeof data.height === 'number' ? data.height : 0,
            });
          }
          break;
        }

        case 'cam:stop': {
          record.camActive = false;
          record.micActive = false;
          const room = record.roomId ? rooms.get(record.roomId) : undefined;
          if (room) {
            const host = devices.get(room.hostId);
            if (host) {
              sendJson(host.ws, {
                type: 'cam:stop',
                fromId: clientId,
              });
            }
            broadcastRoomViewers(room);
          }
          break;
        }

        case 'cam:request': {
          const targetId = typeof data.targetId === 'string' ? data.targetId : '';
          if (!record.roomId || record.role !== 'host' || !targetId) return;
          const room = rooms.get(record.roomId);
          if (!room || !room.viewerIds.has(targetId)) return;
          const targetViewer = devices.get(targetId);
          if (targetViewer) {
            sendJson(targetViewer.ws, {
              type: 'cam:requested',
              fromId: clientId,
              fromName: record.deviceName,
            });
          }
          break;
        }

        case 'cam:mic_request': {
          if (!record.roomId || record.role !== 'viewer') return;
          const room = rooms.get(record.roomId);
          if (!room || !room.viewerIds.has(clientId)) return;
          if (record.hostMicAllowed) return;
          const pending = !data.cancel;
          record.micRequested = pending;
          const host = devices.get(room.hostId);
          if (host) {
            sendJson(host.ws, {
              type: 'cam:mic_request',
              fromId: clientId,
              fromName: record.deviceName,
              pending,
            });
          }
          broadcastRoomViewers(room);
          break;
        }

        case 'cam:mic_control': {
          if (!record.roomId || record.role !== 'host') return;
          const room = rooms.get(record.roomId);
          if (!room || room.hostId !== clientId) return;
          const enabled = Boolean(data.enabled);
          const denied = Boolean(data.denied);
          const targetId = typeof data.targetId === 'string' ? data.targetId : '';
          const targets =
            targetId === 'all'
              ? Array.from(room.viewerIds)
              : targetId && room.viewerIds.has(targetId)
                ? [targetId]
                : [];
          for (const vid of targets) {
            const targetViewer = devices.get(vid);
            if (targetViewer) {
              targetViewer.hostMicAllowed = enabled;
              targetViewer.micActive = enabled && targetViewer.camActive;
              targetViewer.micRequested = false;
              sendJson(targetViewer.ws, {
                type: 'cam:mic_control',
                enabled,
                denied: !enabled && denied,
              });
            }
          }
          broadcastRoomViewers(room);
          break;
        }

        case 'ping': {
          sendJson(ws, { type: 'pong', ts: Date.now() });
          break;
        }
      }
    });

    ws.on('close', () => {
      leaveCurrentSession(record, 'Disconnected');
      pinToClientId.delete(record.pin);
      devices.delete(clientId);
      broadcastDeviceList();
    });
  });

  const distPath = path.resolve(__dirname, 'dist');
  const hasBuiltDist = fs.existsSync(path.join(distPath, 'index.html'));
  const isProdRuntime =
    process.env.NODE_ENV === 'production' || (process.env.RENDER === 'true' && hasBuiltDist);

  if (!isProdRuntime) {
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
        ws: {
          server,
          path: '/__vite_hmr',
        },
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    server.on('upgrade', (req, socket) => {
      const pathname = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`).pathname;
      if (pathname !== '/ws') {
        socket.destroy();
      }
    });
    app.use(
      express.static(distPath, {
        setHeaders(res, filePath) {
          if (
            filePath.endsWith('index.html') ||
            filePath.endsWith('sw.js') ||
            filePath.endsWith('manifest.webmanifest')
          ) {
            res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
          }
        },
      })
    );
    app.get('*', (_req, res) => {
      res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  const PORT = Number(process.env.PORT) || 3000;
  server.listen(PORT, '0.0.0.0', () => {
    console.log(`MyView server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start MyView server:', err);
  process.exit(1);
});
