import { Button, Icon } from './ui';

/** Converts editor rows into the { KEY: value } object the API expects. */
// eslint-disable-next-line react-refresh/only-export-components
export function rowsToEnvObject(rows) {
    return rows.reduce((acc, row) => {
        if (row.key.trim()) acc[row.key.trim()] = row.value;
        return acc;
    }, {});
}

/** Parses pasted .env text ("KEY=value" per line) into rows; returns null if it isn't .env-shaped. */
function parseDotEnv(text) {
    const lines = text.split(/\r?\n/).map(l => l.trim()).filter(l => l && !l.startsWith('#'));
    if (lines.length === 0 || !lines.every(l => /^(export\s+)?[A-Za-z_][A-Za-z0-9_.-]*\s*=/.test(l))) return null;
    return lines.map((l) => {
        const clean = l.replace(/^export\s+/, '');
        const i = clean.indexOf('=');
        let value = clean.slice(i + 1).trim();
        if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
            value = value.slice(1, -1);
        }
        return { key: clean.slice(0, i).trim(), value };
    });
}

export default function EnvVarEditor({ rows, onChange }) {
    const update = (i, patch) => onChange(rows.map((r, ri) => (ri === i ? { ...r, ...patch } : r)));
    const remove = (i) => onChange(rows.filter((_, ri) => ri !== i));
    const add = () => onChange([...rows, { key: '', value: '' }]);

    const onPaste = (i) => (e) => {
        const parsed = parseDotEnv(e.clipboardData.getData('text'));
        if (!parsed) return;
        e.preventDefault();
        const before = rows.slice(0, i);
        const after = rows.slice(i + 1).filter(r => r.key || r.value);
        onChange([...before, ...parsed, ...after]);
    };

    const display = rows.length === 0 ? [{ key: '', value: '' }] : rows;

    return (
        <div>
            <div className="mb-1.5 hidden grid-cols-[minmax(0,2fr)_minmax(0,3fr)_32px] gap-2 sm:grid">
                <span className="label mb-0">Key</span>
                <span className="label mb-0">Value</span>
            </div>
            <div className="space-y-2">
                {display.map((row, i) => (
                    <div key={i} className="grid grid-cols-[minmax(0,2fr)_minmax(0,3fr)_32px] gap-2">
                        <input
                            value={row.key}
                            onChange={(e) => (rows.length === 0 ? onChange([{ key: e.target.value, value: '' }]) : update(i, { key: e.target.value }))}
                            onPaste={onPaste(i)}
                            placeholder="EXAMPLE_NAME"
                            className="input font-mono text-13"
                            spellCheck={false}
                            aria-label={`Key ${i + 1}`}
                        />
                        <input
                            value={row.value}
                            onChange={(e) => (rows.length === 0 ? onChange([{ key: '', value: e.target.value }]) : update(i, { value: e.target.value }))}
                            placeholder="I9JU23NF394R6HH"
                            className="input font-mono text-13"
                            spellCheck={false}
                            autoComplete="off"
                            aria-label={`Value ${i + 1}`}
                        />
                        <button
                            type="button"
                            onClick={() => remove(i)}
                            disabled={rows.length === 0}
                            className="flex h-9 w-8 items-center justify-center rounded-md text-neutral-500 transition hover:bg-white/[0.06] hover:text-neutral-100 disabled:opacity-30"
                            aria-label="Remove variable"
                        >
                            <Icon.X size={14} />
                        </button>
                    </div>
                ))}
            </div>
            <div className="mt-3 flex items-center justify-between gap-3">
                <Button size="sm" onClick={add}>
                    <Icon.Plus size={13} strokeWidth={2} />
                    Add More
                </Button>
                <span className="hidden text-xs text-neutral-500 sm:inline">
                    Tip: paste a <span className="font-mono">.env</span> into a key field to fill all rows
                </span>
            </div>
        </div>
    );
}
