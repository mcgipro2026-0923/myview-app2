import { useRef, useState } from 'react';
import { Download } from 'lucide-react';
import type { AnnotationStroke, AnnotationTool, CaptureItem, StrokePoint } from '../types/myview';
import { AnnotationCanvas, type AnnotationCanvasHandle } from './AnnotationCanvas';
import { AnnotationToolbar } from './AnnotationToolbar';

interface WhiteboardViewProps {
  clientId: string;
  peerName: string | null;
  strokes: AnnotationStroke[];
  remoteLaser: StrokePoint | null;
  onCommitStroke: (stroke: AnnotationStroke) => void;
  onUndoStroke: () => void;
  onClearStrokes: () => void;
  onLaserMove: (point: StrokePoint | null) => void;
  onSaveToCaptures: (item: CaptureItem) => void;
}

type BoardTheme = 'grid' | 'plain' | 'slate';

export function WhiteboardView({
  clientId,
  peerName,
  strokes,
  remoteLaser,
  onCommitStroke,
  onUndoStroke,
  onClearStrokes,
  onLaserMove,
  onSaveToCaptures,
}: WhiteboardViewProps) {
  const canvasRef = useRef<AnnotationCanvasHandle | null>(null);
  const [activeTool, setActiveTool] = useState<AnnotationTool>('pen');
  const [color, setColor] = useState('#2563EB');
  const [strokeWidth, setStrokeWidth] = useState(6);
  const [boardTheme, setBoardTheme] = useState<BoardTheme>('grid');
  const [savedNotice, setSavedNotice] = useState(false);

  const handleExportBoard = () => {
    const annCanvas = canvasRef.current?.getCanvas();
    if (!annCanvas || annCanvas.width === 0 || annCanvas.height === 0) return;

    const out = document.createElement('canvas');
    out.width = annCanvas.width;
    out.height = annCanvas.height;
    const ctx = out.getContext('2d');
    if (!ctx) return;

    ctx.fillStyle = boardTheme === 'slate' ? '#0F172A' : '#FFFFFF';
    ctx.fillRect(0, 0, out.width, out.height);

    if (boardTheme === 'grid') {
      ctx.strokeStyle = '#E2E8F0';
      ctx.lineWidth = 1;
      const step = 36;
      for (let x = 0; x < out.width; x += step) {
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x, out.height);
        ctx.stroke();
      }
      for (let y = 0; y < out.height; y += step) {
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(out.width, y);
        ctx.stroke();
      }
    }

    ctx.drawImage(annCanvas, 0, 0);
    out.toBlob((blob) => {
      if (!blob) return;
      const url = URL.createObjectURL(blob);
      const now = new Date();
      onSaveToCaptures({
        id: `wb_${Date.now()}`,
        kind: 'screenshot',
        title: `Whiteboard ${now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`,
        url,
        mimeType: 'image/png',
        dimensions: `${out.width}×${out.height}`,
        createdAt: now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }),
      });
      setSavedNotice(true);
      window.setTimeout(() => setSavedNotice(false), 1800);
    }, 'image/png');
  };

  const bgClasses =
    boardTheme === 'slate'
      ? 'bg-slate-900'
      : boardTheme === 'grid'
        ? 'bg-white [background-image:linear-gradient(to_right,#f1f5f9_1px,transparent_1px),linear-gradient(to_bottom,#f1f5f9_1px,transparent_1px)] [background-size:28px_28px]'
        : 'bg-white';

  return (
    <section className="flex flex-1 flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white px-4 py-3 dark:border-slate-800 dark:bg-slate-900">
        <div>
          <h1 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Interactive Whiteboard
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {peerName
              ? `Synced live with ${peerName}`
              : 'Sketch freely or pair a device to draw together in real time'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1 dark:bg-slate-800">
            {(
              [
                { id: 'grid', label: 'Grid' },
                { id: 'plain', label: 'Plain' },
                { id: 'slate', label: 'Dark' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => {
                  setBoardTheme(opt.id);
                  if (opt.id === 'slate' && color === '#0F172A') {
                    setColor('#FFFFFF');
                  } else if (opt.id !== 'slate' && color === '#FFFFFF') {
                    setColor('#0F172A');
                  }
                }}
                className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                  boardTheme === opt.id
                    ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-900 dark:text-slate-100'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={handleExportBoard}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 text-xs font-semibold text-white hover:bg-blue-700 whitespace-nowrap"
          >
            <Download className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{savedNotice ? 'Saved to Captures' : 'Save PNG'}</span>
          </button>
        </div>
      </div>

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
        showCursorTool={false}
      />

      <div
        className={`relative min-h-[520px] flex-1 overflow-hidden rounded-xl border border-slate-200 dark:border-slate-800 ${bgClasses}`}
      >
        <AnnotationCanvas
          ref={canvasRef}
          strokes={strokes}
          remoteLaser={remoteLaser}
          activeTool={activeTool}
          color={color}
          strokeWidth={strokeWidth}
          authorId={clientId || 'whiteboard'}
          interactive={true}
          onCommitStroke={onCommitStroke}
          onLaserMove={onLaserMove}
        />
      </div>
    </section>
  );
}
