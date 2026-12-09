import { forwardRef, useImperativeHandle, useLayoutEffect, useRef, type KeyboardEvent } from 'react';
import type { CodeEditorHandle, CodeEditorProps } from './codeEditorTypes';

/**
 * Plain-textarea fallback of the custom CSS / JS editor (#1084): shown until the
 * CodeMirror chunk has loaded, and for good if it cannot be loaded.
 * Tab / Shift+Tab indent, Escape releases Tab for focus moves, Enter keeps the
 * indentation, the height grows with the content.
 */

const INDENT = '  ';

/**
 * Replace [start, end) with `text`, keeping the browser's native undo stack
 * (execCommand) where possible. Either path fires an input event, so React's
 * onChange sees the new value.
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

const offsetOfLine = (lines: string[], idx: number) => lines.slice(0, idx).reduce((n, l) => n + l.length + 1, 0);

export const PlainCodeArea = forwardRef<CodeEditorHandle, CodeEditorProps>(function PlainCodeArea(
    { value, onChange, disabled, placeholder, minRows, invalid, onFormatRequest },
    ref,
) {
    const taRef = useRef<HTMLTextAreaElement>(null);
    const tabTrap = useRef(true);

    // Grow with the content up to 70 % of the viewport, then scroll.
    useLayoutEffect(() => {
        const ta = taRef.current;
        if (!ta) return;
        ta.style.height = 'auto';
        const max = Math.max(240, Math.round(window.innerHeight * 0.7));
        ta.style.height = `${Math.min(ta.scrollHeight + 2, max)}px`;
        ta.style.overflowY = ta.scrollHeight + 2 > max ? 'auto' : 'hidden';
    }, [value]);

    useImperativeHandle(
        ref,
        () => ({
            replaceAll(text: string) {
                const ta = taRef.current;
                if (!ta) return;
                const caretLine = ta.value.slice(0, ta.selectionStart).split('\n').length - 1;
                replaceRange(ta, 0, ta.value.length, text);
                const lines = text.split('\n');
                const pos = offsetOfLine(lines, Math.min(caretLine, lines.length - 1));
                ta.setSelectionRange(pos, pos);
            },
            selectLine(line: number) {
                const ta = taRef.current;
                if (!ta) return;
                const lines = ta.value.split('\n');
                const idx = Math.max(0, Math.min(line - 1, lines.length - 1));
                const start = offsetOfLine(lines, idx);
                ta.focus();
                ta.setSelectionRange(start, start + lines[idx].length);
                const lineHeight = parseFloat(getComputedStyle(ta).lineHeight) || 20;
                ta.scrollTop = Math.max(0, idx * lineHeight - ta.clientHeight / 2);
            },
            setError() {
                /* the red border (invalid) is all the textarea can show */
            },
        }),
        [],
    );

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
            onFormatRequest();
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
            if (indent || opens) {
                e.preventDefault();
                replaceRange(ta, s, ta.selectionEnd, `\n${indent}${opens ? INDENT : ''}`);
            }
        }
        tabTrap.current = true;
    }

    return (
        <textarea
            ref={taRef}
            value={value}
            onChange={(e) => onChange(e.target.value)}
            onKeyDown={handleKeyDown}
            onFocus={() => (tabTrap.current = true)}
            disabled={disabled}
            rows={minRows}
            spellCheck={false}
            autoCapitalize="off"
            autoCorrect="off"
            placeholder={placeholder}
            aria-invalid={invalid ? true : undefined}
            className="aura-code-input w-full rounded-xl px-4 py-3 text-xs font-mono focus:outline-none resize-none disabled:opacity-40 disabled:cursor-not-allowed"
            style={{
                background: 'var(--app-bg)',
                color: 'var(--text-primary)',
                border: `1px solid ${invalid ? 'var(--accent-red, #ef4444)' : 'var(--app-border)'}`,
                lineHeight: 1.7,
                tabSize: 2,
                whiteSpace: 'pre',
                overflowX: 'auto',
            }}
        />
    );
});
