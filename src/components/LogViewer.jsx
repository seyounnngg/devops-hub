import { useLayoutEffect, useRef, useState } from 'react';
import { CopyButton, Icon, Spinner, cx } from './ui';

function lineTone(line) {
    const l = line.toLowerCase();
    if (line.includes('❌') || /\b(error|failed|fatal)\b/.test(l)) return 'text-red-400';
    if (/\b(warn|warning|deprecated)\b/.test(l)) return 'text-amber-300';
    if (line.includes('✅') || line.includes('🎉') || /\b(success|completed|ready)\b/.test(l)) return 'text-emerald-400';
    return 'text-neutral-300';
}

/**
 * Terminal-style log panel. Follows new output only while the reader is at the
 * bottom, so scrolling up to read an earlier line isn't yanked away by polling.
 */
export default function LogViewer({ logs, title = 'Build Logs', live, height = 'h-[460px]', emptyText = 'Waiting for logs...' }) {
    const scrollRef = useRef(null);
    const [followState, setFollow] = useState(true);
    // An emptied log (e.g. a fresh redeploy) always starts following again.
    const follow = followState || logs.length === 0;
    const [query, setQuery] = useState('');

    useLayoutEffect(() => {
        const el = scrollRef.current;
        if (el && follow) el.scrollTop = el.scrollHeight;
    }, [logs.length, follow]);

    const onScroll = () => {
        const el = scrollRef.current;
        if (!el) return;
        setFollow(el.scrollHeight - el.scrollTop - el.clientHeight < 24);
    };

    const q = query.trim().toLowerCase();
    const lines = logs.map((text, i) => ({ text: String(text), n: i + 1 }))
        .filter(l => !q || l.text.toLowerCase().includes(q));

    return (
        <div className="overflow-hidden rounded-lg border border-line bg-[#060606]">
            <div className="flex h-11 items-center justify-between gap-3 border-b border-line bg-bg-raised px-3 sm:px-4">
                <div className="flex min-w-0 items-center gap-2.5">
                    <Icon.Terminal size={14} className="text-neutral-500" />
                    <span className="truncate text-13 font-medium text-neutral-200">{title}</span>
                    {live && (
                        <span className="inline-flex items-center gap-1.5 text-2xs font-medium text-neutral-500">
                            <Spinner size={11} /> Live
                        </span>
                    )}
                </div>
                <div className="flex items-center gap-1">
                    <div className="relative hidden sm:block">
                        <Icon.Search size={12} className="pointer-events-none absolute left-2 top-1/2 -translate-y-1/2 text-neutral-600" />
                        <input
                            value={query}
                            onChange={(e) => setQuery(e.target.value)}
                            placeholder="Filter"
                            className="h-7 w-36 rounded border border-line bg-bg pl-6 pr-2 text-xs text-neutral-200 placeholder:text-neutral-600 focus:border-white/25 focus:outline-none"
                            aria-label="Filter log lines"
                        />
                    </div>
                    <span className="px-2 font-mono text-2xs tabular-nums text-neutral-500">{logs.length} lines</span>
                    <CopyButton value={logs.join('\n')} />
                </div>
            </div>

            <div className="relative">
                <div
                    ref={scrollRef}
                    onScroll={onScroll}
                    className={cx('overflow-y-auto py-3 font-mono text-[12.5px] leading-[1.7]', height)}
                >
                    {logs.length === 0 ? (
                        <div className="flex items-center gap-2 px-4 text-neutral-500">
                            {live && <Spinner size={12} />}
                            {emptyText}
                        </div>
                    ) : lines.length === 0 ? (
                        <div className="px-4 text-neutral-500">No lines match “{query}”.</div>
                    ) : (
                        lines.map(({ text, n }) => (
                            <div key={n} className="group flex hover:bg-white/[0.03]">
                                <span className="w-12 shrink-0 select-none pr-4 text-right tabular-nums text-neutral-700 group-hover:text-neutral-500">{n}</span>
                                <span className={cx('min-w-0 flex-1 whitespace-pre-wrap break-words pr-4', lineTone(text))}>{text}</span>
                            </div>
                        ))
                    )}
                </div>
                {!follow && logs.length > 0 && (
                    <button
                        onClick={() => setFollow(true)}
                        className="absolute bottom-3 right-4 inline-flex h-7 animate-fade-in items-center gap-1.5 rounded-full border border-line-strong bg-bg-raised px-3 text-xs text-neutral-300 shadow-menu transition hover:text-white"
                    >
                        <Icon.ChevronDown size={13} /> Follow output
                    </button>
                )}
            </div>
        </div>
    );
}
