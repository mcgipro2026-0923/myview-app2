import { useState } from 'react';
import { Camera, Download, Monitor, Trash2, Video } from 'lucide-react';
import type { CaptureItem } from '../types/myview';

interface CapturesGalleryProps {
  captures: CaptureItem[];
  onDeleteCapture: (id: string) => void;
  onGoToMirror: () => void;
}

export function CapturesGallery({
  captures,
  onDeleteCapture,
  onGoToMirror,
}: CapturesGalleryProps) {
  const [filter, setFilter] = useState<'all' | 'screenshot' | 'recording'>('all');

  const filtered = captures.filter((c) => (filter === 'all' ? true : c.kind === filter));

  return (
    <section className="flex flex-1 flex-col gap-5 rounded-xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-100 pb-4 dark:border-slate-800">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
            Session Captures
          </h1>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            Screenshots and screen recordings saved locally during this MyView session.
          </p>
        </div>

        <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1 dark:bg-slate-800">
          {(
            [
              { id: 'all', label: 'All' },
              { id: 'screenshot', label: 'Screenshots' },
              { id: 'recording', label: 'Recordings' },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setFilter(tab.id)}
              className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                filter === tab.id
                  ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-900 dark:text-slate-100'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {filtered.length === 0 ? (
        <div className="flex flex-1 flex-col items-center justify-center py-16 text-center">
          <div className="flex h-12 w-12 items-center justify-center rounded-xl border border-slate-200 bg-slate-50 text-slate-500 dark:border-slate-800 dark:bg-slate-800 dark:text-slate-400">
            {filter === 'recording' ? (
              <Video className="h-5 w-5" aria-hidden="true" />
            ) : (
              <Camera className="h-5 w-5" aria-hidden="true" />
            )}
          </div>
          <h2 className="mt-4 text-sm font-semibold text-slate-900 dark:text-slate-100">
            No captures recorded yet
          </h2>
          <p className="mt-1 max-w-sm text-xs leading-relaxed text-slate-500 dark:text-slate-400">
            Start mirroring a screen or previewing a local display, then use Screenshot or Record from the bottom toolbar.
          </p>
          <button
            type="button"
            onClick={onGoToMirror}
            className="mt-5 inline-flex items-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700"
          >
            <Monitor className="h-4 w-4" aria-hidden="true" />
            <span>Open Mirror Stage</span>
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-5 md:grid-cols-2 xl:grid-cols-3">
          {filtered.map((item) => {
            const extension = item.kind === 'screenshot' ? 'png' : 'webm';
            return (
              <article
                key={item.id}
                className="flex flex-col overflow-hidden rounded-xl border border-slate-200 bg-slate-50 dark:border-slate-800 dark:bg-slate-950"
              >
                <div className="aspect-video w-full bg-slate-950">
                  {item.kind === 'screenshot' ? (
                    <img
                      src={item.url}
                      alt={item.title}
                      referrerPolicy="no-referrer"
                      className="h-full w-full object-contain"
                    />
                  ) : (
                    <video
                      src={item.url}
                      controls
                      className="h-full w-full object-contain"
                    />
                  )}
                </div>

                <div className="flex items-center justify-between gap-3 border-t border-slate-200 bg-white px-4 py-3 dark:border-slate-800 dark:bg-slate-900">
                  <div className="min-w-0">
                    <h3 className="truncate text-xs font-semibold text-slate-900 dark:text-slate-100">
                      {item.title}
                    </h3>
                    <div className="mt-0.5 flex items-center gap-1.5 font-mono text-[11px] text-slate-500 tabular-nums dark:text-slate-400">
                      <span>{item.dimensions}</span>
                      <span aria-hidden="true">·</span>
                      <span>{item.kind === 'screenshot' ? 'PNG' : `${item.durationSec ?? 0}s WEBM`}</span>
                      <span aria-hidden="true">·</span>
                      <span>{item.createdAt}</span>
                    </div>
                  </div>

                  <div className="flex items-center gap-1 shrink-0">
                    <a
                      href={item.url}
                      download={`${item.title.toLowerCase().replace(/\s+/g, '-')}.${extension}`}
                      title="Download"
                      className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                    >
                      <Download className="h-3.5 w-3.5" />
                    </a>
                    <button
                      type="button"
                      onClick={() => onDeleteCapture(item.id)}
                      title="Delete capture"
                      className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 text-slate-500 hover:border-red-200 hover:bg-red-50 hover:text-red-600 dark:border-slate-700 dark:text-slate-400 dark:hover:bg-red-950/40 dark:hover:text-red-400"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}
