import { useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react';
import { WandSparkles, Loader2, AlertTriangle } from 'lucide-react';
import { useT } from '../../i18n';
import { formatCode, type CodeLanguage } from '../../utils/formatCode';

/**
 * Code input for the custom CSS / JS tabs (#1084): plain textarea plus
 * - a "Format" button (Shift+Alt+F) that pretty-prints with Prettier and
 *   reports syntax errors with their line,
 * - Tab / Shift+Tab indent and outdent (Escape releases Tab for focus moves),
 * - Enter keeps the indentation of the current line,
 * - height that grows with the content.
 */

const INDENT = '  ';

interface CodeTextareaProps {
    value: string;
    onChange: (value: string) => void;
    language: CodeLanguage;
    disabled?: boolean;
    placeholder?: string;
    minRows?: number;
    /** Extra content shown left of the format button (e.g. line count). */
    footer?: React.ReactNode;
}

/**
 * Replace the textarea's range [start, end) with `text`, keeping the browser's
 * native undo stack (execCommand) where possible. Either path fires an input
 * event, so React's onChange sees the new value.
 */
function replaceRange(ta: HTMLTextAreaElement, start: number, end: number, text: string) {
    ta.focus();
    ta.setSelectionRange(start, end);
    let done = false;
    try {
        done = document.execCommand('insertText', false, text);
    } catch {
        done = false;
    }
    if (!done) {
        ta.setRangeText(text, start, end, 'end');
        ta.dispatchEvent(new Event('input', { bubbles: true }));
    }
}

function lineStartOf(value: string, pos: number) {
    return value.lastIndexOf('\n', pos - 1) + 1;
}

export function CodeTextarea({
    value,
    onChange,
    language,
    disabled,
    placeholder,
    minRows = 12,
    footer,
}: CodeTextareaProps) {
    const t = useT();
    const ref = useRef<HTMLTextAreaElement>(null);
    const tabTrap = useRef(true);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState<{ message: string; line?: number } | null>(null);
    const [formattedOk, setFormattedOk] = useState(false);

    // Grow with the content up to 70 % of the viewport, then scroll.
    useLayoutEffect(() => {
        const ta = ref.current;
        if (!ta) return;
        ta.style.height = 'auto';
        const max = Math.max(240, Math.round(window.innerHeight * 0.7));
        ta.style.height = `${Math.min(ta.scrollHeight + 2, max)}px`;
        ta.style.overflowY = ta.scrollHeight + 2 > max ? 'auto' : 'hidden';
    }, [value]);

    function handleChange(next: string) {
        if (error) setError(null);
        if (formattedOk) setFormattedOk(false);
        onChange(next);
    }

    async function runFormat() {
        const ta = ref.current;
        if (!ta || disabled || busy || !value.trim()) return;
        setBusy(true);
        setError(null);
        try {
            const res = await formatCode(value, language);
            if (!res.ok) {
                setError({ message: res.error, line: res.line });
                return;
            }
            if (res.code !== value) {
                // Keep the caret on roughly the same line after reformatting.
                const caretLine = value.slice(0, ta.selectionStart).split('\n').length - 1;
                replaceRange(ta, 0, ta.value.length, res.code);
                const lines = res.code.split('\n');
                const line = Math.min(caretLine, lines.length - 1);
                const pos = lines.slice(0, line).reduce((n, l) => n + l.length + 1, 0);
                ta.setSelectionRange(pos, pos);
            }
            setFormattedOk(true);
        } catch (err) {
            setError({ message: String((err as Error)?.message ?? err) });
        } finally {
            setBusy(false);
        }
    }

    function jumpToLine(line: number) {
        const ta = ref.current;
        if (!ta) return;
        const lines = ta.value.split('\n');
        const idx = Math.max(0, Math.min(line - 1, lines.length - 1));
        const start = lines.slice(0, idx).reduce((n, l) => n + l.length + 1, 0);
        ta.focus();
        ta.setSelectionRange(start, start + lines[idx].length);
        // Scroll the line into view inside a scrolling textarea.
        const lineHeight = parseFloat(getComputedStyle(ta).lineHeight) || 20;
        ta.scrollTop = Math.max(0, idx * lineHeight - ta.clientHeight / 2);
    }

    function indentSelection(ta: HTMLTextAreaElement, outdent: boolean) {
        const v = ta.value;
        const { selectionStart: s, selectionEnd: e } = ta;
        const multiLine = v.slice(s, e).includes('\n');
        if (!outdent && !multiLine) {
            replaceRange(ta, s, e, INDENT);
            return;
        }
        const blockStart = lineStartOf(v, s);
        // A selection ending right after a newline does not include the next line.
        const effEnd = e > s && v[e - 1] === '\n' ? e - 1 : e;
        const nl = v.indexOf('\n', effEnd);
        const blockEnd = nl === -1 ? v.length : nl;
        const lines = v.slice(blockStart, blockEnd).split('\n');
        let firstDelta = 0;
        const next = lines.map((l, i) => {
            if (outdent) {
                const remove = l.startsWith(INDENT) ? INDENT.length : l.startsWith(' ') || l.startsWith('\t') ? 1 : 0;
                if (i === 0) firstDelta = -remove;
                return l.slice(remove);
            }
            if (i === 0) firstDelta = INDENT.length;
            return l.length ? INDENT + l : l;
        });
        const block = next.join('\n');
        if (block === lines.join('\n')) return;
        replaceRange(ta, blockStart, blockEnd, block);
        if (multiLine) {
            ta.setSelectionRange(blockStart, blockStart + block.length);
        } else {
            const pos = Math.max(blockStart, s + firstDelta);
            ta.setSelectionRange(pos, pos);
        }
    }

    function handleKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
        const ta = e.currentTarget;
        // e.code, not e.key: macOS reports Alt+Shift+F as "Ï".
        if (e.code === 'KeyF' && e.shiftKey && e.altKey && !e.ctrlKey && !e.metaKey) {
            e.preventDefault();
            void runFormat();
            return;
        }
        if (e.key === 'Escape') {
            tabTrap.current = false;
            return;
        }
        if (e.key === 'Shift' || e.key === 'Control' || e.key === 'Alt' || e.key === 'Meta') return;
        if (e.key === 'Tab' && !e.ctrlKey && !e.metaKey && !e.altKey) {
            if (!tabTrap.current) return;
            e.preventDefault();
            indentSelection(ta, e.shiftKey);
            return;
        }
        if (e.key === 'Enter' && !e.shiftKey && !e.ctrlKey && !e.metaKey && !e.altKey && !e.nativeEvent.isComposing) {
            const v = ta.value;
            const s = ta.selectionStart;
            const lineStart = lineStartOf(v, s);
            const indent = /^[ \t]*/.exec(v.slice(lineStart, s))?.[0] ?? '';
            const before = v.slice(lineStart, s).trimEnd();
            const opens = before.endsWith('{') || before.endsWith('(') || before.endsWith('[');
            if (!indent && !opens) return;
            e.preventDefault();
            replaceRange(ta, s, ta.selectionEnd, `\n${indent}${opens ? INDENT : ''}`);
        }
        tabTrap.current = true;
    }

    const canFormat = !disabled && !busy && value.trim().length > 0;

    return (
        <div>
            <textarea
                ref={ref}
                value={value}
                onChange={(e) => handleChange(e.target.value)}
                onKeyDown={handleKeyDown}
                onFocus={() => (tabTrap.current = true)}
                disabled={disabled}
                rows={minRows}
                spellCheck={false}
                autoCapitalize="off"
                autoCorrect="off"
                placeholder={placeholder}
                aria-invalid={error ? true : undefined}
                className="aura-code-input w-full rounded-xl px-4 py-3 text-xs font-mono focus:outline-none resize-none disabled:opacity-40 disabled:cursor-not-allowed"
                style={{
                    background: 'var(--app-bg)',
                    color: 'var(--text-primary)',
                    border: `1px solid ${error ? 'var(--accent-red, #ef4444)' : 'var(--app-border)'}`,
                    lineHeight: 1.7,
                    tabSize: 2,
                    whiteSpace: 'pre',
                    overflowX: 'auto',
                }}
            />
            {error && (
                <div
                    role="alert"
                    className="flex items-start gap-2 text-xs mt-2 px-3 py-2 rounded-lg"
                    style={{
                        background: 'color-mix(in srgb, var(--accent-red, #ef4444) 8%, transparent)',
                        color: 'var(--text-primary)',
                        border: '1px solid color-mix(in srgb, var(--accent-red, #ef4444) 30%, transparent)',
                    }}
                >
                    <AlertTriangle
                        size={14}
                        className="shrink-0 mt-0.5"
                        style={{ color: 'var(--accent-red, #ef4444)' }}
                    />
                    <span className="min-w-0 break-words">
                        {error.line !== undefined ? (
                            <button
                                type="button"
                                onClick={() => jumpToLine(error.line!)}
                                className="font-semibold underline hover:opacity-70 mr-1"
                            >
                                {t('code.format.errorLine', { line: String(error.line) })}
                            </button>
                        ) : null}
                        {t('code.format.error', { message: error.message })}
                    </span>
                </div>
            )}
            <div className="flex items-center justify-between gap-3 mt-2 flex-wrap">
                <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                    {footer}
                    {formattedOk && !error && (
                        <span className="ml-2" style={{ color: 'var(--accent-green, #22c55e)' }}>
                            ✓ {t('code.format.done')}
                        </span>
                    )}
                </p>
                <div className="flex items-center gap-2">
                    <span className="text-[11px] hidden sm:inline" style={{ color: 'var(--text-secondary)' }}>
                        {t('code.format.hint')}
                    </span>
                    <button
                        type="button"
                        onClick={() => void runFormat()}
                        disabled={!canFormat}
                        title={t('code.format.title')}
                        className="flex items-center gap-1.5 text-xs px-3 py-1.5 rounded-lg hover:opacity-80 disabled:opacity-40 disabled:cursor-not-allowed"
                        style={{
                            background: 'var(--app-bg)',
                            color: 'var(--text-primary)',
                            border: '1px solid var(--app-border)',
                        }}
                    >
                        {busy ? <Loader2 size={13} className="animate-spin" /> : <WandSparkles size={13} />}
                        {t('code.format.button')}
                    </button>
                </div>
            </div>
        </div>
    );
}
