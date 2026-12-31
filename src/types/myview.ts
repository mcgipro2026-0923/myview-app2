export type StudioTab = 'mirror' | 'cast' | 'viewers' | 'whiteboard' | 'captures';

export type DeviceType = 'desktop' | 'mobile' | 'tablet';

export interface DiscoveredDevice {
  clientId: string;
  pin: string;
  deviceName: string;
  deviceType: DeviceType;
  busy: boolean;
  isHosting?: boolean;
  viewerCount?: number;
}

export interface RoomViewer {
  clientId: string;
  pin: string;
  deviceName: string;
  deviceType: DeviceType;
  joinedAt: string;
  camActive?: boolean;
  micActive?: boolean;
  hostMicAllowed?: boolean;
  micRequested?: boolean;
}

export type AnnotationTool = 'cursor' | 'pen' | 'highlighter' | 'arrow' | 'rect' | 'laser';

export interface StrokePoint {
  x: number;
  y: number;
}

export interface AnnotationStroke {
  id: string;
  tool: 'pen' | 'highlighter' | 'arrow' | 'rect';
  color: string;
  width: number;
  points: StrokePoint[];
  authorId: string;
}

export type QualityPreset = '1080p60' | '720p60' | 'saver30';

export type CaptureSource = 'screen' | 'camera';

export interface CaptureItem {
  id: string;
  kind: 'screenshot' | 'recording';
  title: string;
  url: string;
  mimeType: string;
  dimensions: string;
  durationSec?: number;
  createdAt: string;
}

export interface StreamStats {
  width: number;
  height: number;
  frameRate: number;
  bitrateKbps?: number;
}

export interface RelayFrame {
  dataUrl: string;
  width: number;
  height: number;
}

export type TransportMode = 'idle' | 'local-p2p' | 'internet-p2p' | 'relay';
