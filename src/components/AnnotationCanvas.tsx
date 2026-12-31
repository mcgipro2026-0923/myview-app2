import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import type { AnnotationStroke, AnnotationTool, StrokePoint } from '../types/myview';

interface AnnotationCanvasProps {
  strokes: AnnotationStroke[];
  remoteLaser: StrokePoint | null;
  activeTool: AnnotationTool;
  color: string;
  strokeWidth: number;
  authorId: string;
  interactive: boolean;
  onCommitStroke: (stroke: AnnotationStroke) => void;
  onLaserMove: (point: StrokePoint | null) => void;
}

export interface AnnotationCanvasHandle {
  getCanvas: () => HTMLCanvasElement | null;
}

function drawSingleStroke(
  ctx: CanvasRenderingContext2D,
  stroke: AnnotationStroke,
  width: number,
  height: number
) {
  if (stroke.points.length === 0) return;

  ctx.save();
  ctx.strokeStyle = stroke.color;
  ctx.fillStyle = stroke.color;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  const scaledWidth = Math.max(2, (stroke.width / 1280) * width);

  if (stroke.tool === 'highlighter') {
    ctx.globalAlpha = 0.34;
    ctx.lineWidth = scaledWidth * 3.2;
  } else {
    ctx.globalAlpha = 1;
    ctx.lineWidth = scaledWidth;
  }

  if (stroke.tool === 'pen' || stroke.tool === 'highlighter') {
    ctx.beginPath();
    const first = stroke.points[0];
    ctx.moveTo(first.x * width, first.y * height);
    for (let i = 1; i < stroke.points.length; i++) {
      const p = stroke.points[i];
      ctx.lineTo(p.x * width, p.y * height);
    }
    if (stroke.points.length === 1) {
      ctx.lineTo(first.x * width + 0.5, first.y * height + 0.5);
    }
    ctx.stroke();
  } else if (stroke.tool === 'rect' && stroke.points.length >= 2) {
    const start = stroke.points[0];
    const end = stroke.points[stroke.points.length - 1];
    const x = start.x * width;
    const y = start.y * height;
    const w = (end.x - start.x) * width;
    const h = (end.y - start.y) * height;
    ctx.strokeRect(x, y, w, h);
  } else if (stroke.tool === 'arrow' && stroke.points.length >= 2) {
    const start = stroke.points[0];
    const end = stroke.points[stroke.points.length - 1];
    const x1 = start.x * width;
    const y1 = start.y * height;
    const x2 = end.x * width;
    const y2 = end.y * height;

    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();

    const angle = Math.atan2(y2 - y1, x2 - x1);
    const headLen = Math.max(12, scaledWidth * 3.5);
    ctx.beginPath();
    ctx.moveTo(x2, y2);
    ctx.lineTo(
      x2 - headLen * Math.cos(angle - Math.PI / 6),
      y2 - headLen * Math.sin(angle - Math.PI / 6)
    );
    ctx.moveTo(x2, y2);
    ctx.lineTo(
      x2 - headLen * Math.cos(angle + Math.PI / 6),
      y2 - headLen * Math.sin(angle + Math.PI / 6)
    );
    ctx.stroke();
  }

  ctx.restore();
}

export const AnnotationCanvas = forwardRef<AnnotationCanvasHandle, AnnotationCanvasProps>(
  function AnnotationCanvas(
    {
      strokes,
      remoteLaser,
      activeTool,
      color,
      strokeWidth,
      authorId,
      interactive,
      onCommitStroke,
      onLaserMove,
    },
    ref
  ) {
    const canvasRef = useRef<HTMLCanvasElement | null>(null);
    const [draftStroke, setDraftStroke] = useState<AnnotationStroke | null>(null);
    const [localLaser, setLocalLaser] = useState<StrokePoint | null>(null);
    const isDrawingRef = useRef(false);
    const lastLaserEmitRef = useRef(0);

    useImperativeHandle(ref, () => ({
      getCanvas: () => canvasRef.current,
    }));

    // Resize canvas cleanly to match display container DPR
    useEffect(() => {
      const canvas = canvasRef.current;
      if (!canvas) return;

      const resize = () => {
        const rect = canvas.getBoundingClientRect();
        if (rect.width === 0 || rect.height === 0) return;
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        const targetW = Math.round(rect.width * dpr);
        const targetH = Math.round(rect.height * dpr);
        if (canvas.width !== targetW || canvas.height !== targetH) {
          canvas.width = targetW;
          canvas.height = targetH;
        }
      };

      resize();
      const observer = new ResizeObserver(resize);
      observer.observe(canvas);
      return () => observer.disconnect();
    }, []);

    // Render strokes & laser pointers
    useEffect(() => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      ctx.clearRect(0, 0, canvas.width, canvas.height);

      for (const stroke of strokes) {
        drawSingleStroke(ctx, stroke, canvas.width, canvas.height);
      }

      if (draftStroke) {
        drawSingleStroke(ctx, draftStroke, canvas.width, canvas.height);
      }

      const laserPoint = localLaser || remoteLaser;
      if (laserPoint) {
        const lx = laserPoint.x * canvas.width;
        const ly = laserPoint.y * canvas.height;
        ctx.save();
        ctx.beginPath();
        ctx.arc(lx, ly, 12, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(239, 68, 68, 0.25)';
        ctx.fill();
        ctx.beginPath();
        ctx.arc(lx, ly, 5, 0, Math.PI * 2);
        ctx.fillStyle = '#EF4444';
        ctx.fill();
        ctx.restore();
      }
    }, [strokes, draftStroke, localLaser, remoteLaser]);

    const getNormalizedPoint = (e: React.PointerEvent<HTMLCanvasElement>): StrokePoint => {
      const rect = e.currentTarget.getBoundingClientRect();
      return {
        x: Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width)),
        y: Math.min(1, Math.max(0, (e.clientY - rect.top) / rect.height)),
      };
    };

    const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
      if (!interactive || activeTool === 'cursor') return;
      e.currentTarget.setPointerCapture(e.pointerId);
      const pt = getNormalizedPoint(e);

      if (activeTool === 'laser') {
        isDrawingRef.current = true;
        setLocalLaser(pt);
        onLaserMove(pt);
        return;
      }

      isDrawingRef.current = true;
      setDraftStroke({
        id: `stk_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        tool: activeTool,
        color,
        width: strokeWidth,
        points: [pt],
        authorId,
      });
    };

    const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
      if (!interactive || !isDrawingRef.current) return;
      const pt = getNormalizedPoint(e);

      if (activeTool === 'laser') {
        setLocalLaser(pt);
        const now = Date.now();
        if (now - lastLaserEmitRef.current > 35) {
          lastLaserEmitRef.current = now;
          onLaserMove(pt);
        }
        return;
      }

      setDraftStroke((prev) => {
        if (!prev) return prev;
        if (prev.tool === 'arrow' || prev.tool === 'rect') {
          return { ...prev, points: [prev.points[0], pt] };
        }
        return { ...prev, points: [...prev.points, pt] };
      });
    };

    const finishStroke = () => {
      if (!isDrawingRef.current) return;
      isDrawingRef.current = false;

      if (activeTool === 'laser') {
        setLocalLaser(null);
        onLaserMove(null);
        return;
      }

      if (draftStroke) {
        onCommitStroke(draftStroke);
        setDraftStroke(null);
      }
    };

    return (
      <canvas
        ref={canvasRef}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={finishStroke}
        onPointerCancel={finishStroke}
        className={`absolute inset-0 h-full w-full touch-none ${
          interactive && activeTool !== 'cursor'
            ? activeTool === 'laser'
              ? 'cursor-none pointer-events-auto'
              : 'cursor-crosshair pointer-events-auto'
            : 'pointer-events-none'
        }`}
      />
    );
  }
);
