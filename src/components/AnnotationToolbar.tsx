import {
  ArrowUpRight,
  Highlighter,
  MousePointer,
  Pen,
  Radio,
  Square,
  Trash2,
  Undo2,
} from 'lucide-react';
import type { AnnotationTool } from '../types/myview';

interface AnnotationToolbarProps {
  activeTool: AnnotationTool;
  onSelectTool: (tool: AnnotationTool) => void;
  color: string;
  onSelectColor: (color: string) => void;
  strokeWidth: number;
  onSelectWidth: (width: number) => void;
  canUndo: boolean;
  onUndo: () => void;
  onClear: () => void;
  showCursorTool?: boolean;
}

const COLORS = ['#EF4444', '#2563EB', '#16A34A', '#D97706', '#0F172A', '#FFFFFF'];

const TOOLS: { id: AnnotationTool; label: string; icon: typeof Pen }[] = [
  { id: 'cursor', label: 'Pointer', icon: MousePointer },
  { id: 'pen', label: 'Pen', icon: Pen },
  { id: 'highlighter', label: 'Highlight', icon: Highlighter },
  { id: 'arrow', label: 'Arrow', icon: ArrowUpRight },
  { id: 'rect', label: 'Box', icon: Square },
  { id: 'laser', label: 'Laser', icon: Radio },
];

export function AnnotationToolbar({
  activeTool,
  onSelectTool,
  color,
  onSelectColor,
  strokeWidth,
  onSelectWidth,
  canUndo,
  onUndo,
  onClear,
  showCursorTool = true,
}: AnnotationToolbarProps) {
  const visibleTools = showCursorTool ? TOOLS : TOOLS.filter((t) => t.id !== 'cursor');

  return (
    <div className="flex flex-wrap items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2 dark:border-slate-800 dark:bg-slate-900">
      <div className="flex items-center gap-1">
        {visibleTools.map((tool) => {
          const Icon = tool.icon;
          const active = activeTool === tool.id;
          return (
            <button
              key={tool.id}
              type="button"
              onClick={() => onSelectTool(tool.id)}
              title={tool.label}
              className={`inline-flex h-9 items-center gap-1.5 rounded-lg px-2.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                active
                  ? 'bg-blue-600 text-white'
                  : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-white'
              }`}
            >
              <Icon className="h-3.5 w-3.5" aria-hidden="true" />
              <span className="hidden sm:inline">{tool.label}</span>
            </button>
          );
        })}
      </div>

      <div className="h-5 w-px bg-slate-200 dark:bg-slate-700" aria-hidden="true" />

      {/* Color Swatches */}
      <div className="flex items-center gap-1.5" role="group" aria-label="Stroke color">
        {COLORS.map((swatch) => {
          const selected = color === swatch;
          return (
            <button
              key={swatch}
              type="button"
              onClick={() => onSelectColor(swatch)}
              aria-label={`Color ${swatch}`}
              className={`h-5 w-5 rounded-full border transition-transform ${
                selected
                  ? 'scale-110 ring-2 ring-blue-600 ring-offset-2 dark:ring-offset-slate-900'
                  : 'border-slate-300 dark:border-slate-600'
              }`}
              style={{ backgroundColor: swatch }}
            />
          );
        })}
      </div>

      <div className="h-5 w-px bg-slate-200 dark:bg-slate-700" aria-hidden="true" />

      {/* Width Selector */}
      <div className="flex items-center gap-1" role="group" aria-label="Stroke width">
        {[
          { label: 'S', value: 3 },
          { label: 'M', value: 6 },
          { label: 'L', value: 11 },
        ].map((opt) => (
          <button
            key={opt.label}
            type="button"
            onClick={() => onSelectWidth(opt.value)}
            className={`h-7 w-7 rounded-md text-xs font-semibold transition-colors ${
              strokeWidth === opt.value
                ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900'
                : 'text-slate-600 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800'
            }`}
          >
            {opt.label}
          </button>
        ))}
      </div>

      <div className="h-5 w-px bg-slate-200 dark:bg-slate-700" aria-hidden="true" />

      {/* Undo & Clear */}
      <div className="flex items-center gap-1">
        <button
          type="button"
          onClick={onUndo}
          disabled={!canUndo}
          title="Undo last stroke"
          className="inline-flex h-9 items-center gap-1.5 rounded-lg px-2.5 text-xs font-medium text-slate-600 hover:bg-slate-100 hover:text-slate-900 disabled:opacity-40 dark:text-slate-300 dark:hover:bg-slate-800 whitespace-nowrap"
        >
          <Undo2 className="h-3.5 w-3.5" aria-hidden="true" />
          <span className="hidden md:inline">Undo</span>
        </button>
        <button
          type="button"
          onClick={onClear}
          disabled={!canUndo}
          title="Clear annotations"
          className="inline-flex h-9 items-center gap-1.5 rounded-lg px-2.5 text-xs font-medium text-slate-600 hover:bg-red-50 hover:text-red-700 disabled:opacity-40 dark:text-slate-300 dark:hover:bg-red-950/50 dark:hover:text-red-300 whitespace-nowrap"
        >
          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
          <span className="hidden md:inline">Clear</span>
        </button>
      </div>
    </div>
  );
}
