import type { StudioTab } from '../types/myview';

interface TopBarProps {
  activeTab: StudioTab;
  onSelectTab: (tab: StudioTab) => void;
  isSessionActive: boolean;
  onPrimaryAction: () => void;
  captureCount: number;
  viewerCount: number;
  viewerOnly?: boolean;
  peerName?: string | null;
}

const NAV_ITEMS: { id: StudioTab; label: string }[] = [
  { id: 'mirror', label: 'Mirror' },
  { id: 'cast', label: 'Cast' },
  { id: 'viewers', label: 'Gallery' },
  { id: 'whiteboard', label: 'Whiteboard' },
  { id: 'captures', label: 'Captures' },
];

export function TopBar({
  activeTab,
  onSelectTab,
  isSessionActive,
  onPrimaryAction,
  captureCount,
  viewerCount,
  viewerOnly = false,
  peerName,
}: TopBarProps) {
  return (
    <header className="h-16 border-b border-slate-200 bg-white px-6 dark:border-slate-800 dark:bg-slate-900">
      <div className="mx-auto flex h-full max-w-[1440px] items-center justify-between gap-8">
        {/* Zone 1: Single text element wordmark */}
        <button
          type="button"
          onClick={() => {
            if (!viewerOnly) onSelectTab('mirror');
          }}
          className="text-left text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 dark:text-slate-100"
        >
          MyView
        </button>

        {/* Zone 2: Clean single-line navigation links */}
        {viewerOnly ? (
          <nav className="flex items-center gap-6 overflow-x-auto" aria-label="Viewer navigation">
            <span className="py-2 text-sm font-medium text-slate-900 whitespace-nowrap shrink-0 dark:text-slate-100">
              {isSessionActive
                ? peerName
                  ? `Watching ${peerName}`
                  : 'Live View'
                : 'Live View'}
            </span>
          </nav>
        ) : (
          <nav className="flex items-center gap-6 overflow-x-auto" aria-label="Primary navigation">
            {NAV_ITEMS.map((item) => {
              const isActive = activeTab === item.id;
              const label =
                item.id === 'captures' && captureCount > 0
                  ? `${item.label} (${captureCount})`
                  : item.id === 'viewers' && viewerCount > 0
                    ? `${item.label} (${viewerCount})`
                    : item.label;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onSelectTab(item.id)}
                  className={`relative py-2 text-sm font-medium transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 ${
                    isActive
                      ? 'text-slate-900 dark:text-slate-100'
                      : 'text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
                  }`}
                >
                  {label}
                  {isActive && (
                    <span
                      aria-hidden="true"
                      className="absolute inset-x-0 -bottom-[1px] h-0.5 bg-blue-600 dark:bg-blue-500"
                    />
                  )}
                </button>
              );
            })}
          </nav>
        )}

        {/* Zone 3: Single primary action button */}
        <div className="flex items-center shrink-0">
          {viewerOnly && !isSessionActive ? (
            <button
              type="button"
              onClick={onPrimaryAction}
              className="px-4 py-2 text-xs font-semibold rounded-lg bg-blue-600 text-white hover:bg-blue-700 transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600"
            >
              Watch Now
            </button>
          ) : (
            <button
              type="button"
              onClick={onPrimaryAction}
              className={`px-4 py-2 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 ${
                isSessionActive
                  ? 'bg-red-600 text-white hover:bg-red-700'
                  : 'bg-blue-600 text-white hover:bg-blue-700'
              }`}
            >
              {viewerOnly ? 'Leave' : isSessionActive ? 'End Session' : 'Cast Screen'}
            </button>
          )}
        </div>
      </div>
    </header>
  );
}
