/**
 * CodeMirror 6 editor for the custom CSS / JS tabs (#1084) and the HTML widget's
 * static HTML (#1103): syntax highlighting,
 * bracket matching, auto-indent, search & replace (Ctrl+F), and completion of
 * Aura's own CSS classes, theme variables and the window.aura API.
 *
 * Loaded on demand by CodeTextarea — nothing of CodeMirror reaches the frontend.
 */
import { forwardRef, useEffect, useImperativeHandle, useRef } from 'react';
import { Compartment, EditorState, Annotation } from '@codemirror/state';
import {
    EditorView,
    keymap,
    lineNumbers,
    highlightActiveLine,
    highlightActiveLineGutter,
    highlightSpecialChars,
    drawSelection,
    placeholder as cmPlaceholder,
} from '@codemirror/view';
import { defaultKeymap, history, historyKeymap, indentWithTab } from '@codemirror/commands';
import {
    bracketMatching,
    foldGutter,
    foldKeymap,
    HighlightStyle,
    indentOnInput,
    indentUnit,
    syntaxHighlighting,
} from '@codemirror/language';
import { autocompletion, closeBrackets, closeBracketsKeymap, completionKeymap } from '@codemirror/autocomplete';
import { highlightSelectionMatches, searchKeymap } from '@codemirror/search';
import { linter, lintGutter, setDiagnostics, type Diagnostic } from '@codemirror/lint';
import { css, cssLanguage } from '@codemirror/lang-css';
import { javascript, javascriptLanguage } from '@codemirror/lang-javascript';
import { html } from '@codemirror/lang-html';
import { tags } from '@lezer/highlight';
import { auraCssCompletions, auraHtmlApiCompletions, auraJsCompletions } from './codeCompletionSources';
import { formatCode, type CodeLanguage } from '../../utils/formatCode';
import type { CodeEditorHandle, CodeEditorProps } from './codeEditorTypes';

/** Marks transactions that only mirror an outside value into the editor. */
const External = Annotation.define<boolean>();

const LINE_HEIGHT = 1.7;

// light-dark(): the admin sets color-scheme on its root, so one rule serves both.
const highlight = HighlightStyle.define([
    { tag: [tags.keyword, tags.controlKeyword, tags.moduleKeyword], color: 'light-dark(#7c3aed, #c4a5fd)' },
    { tag: [tags.string, tags.special(tags.string), tags.regexp], color: 'light-dark(#15803d, #86efac)' },
    { tag: [tags.number, tags.bool, tags.null, tags.unit], color: 'light-dark(#c2410c, #fdba74)' },
    { tag: [tags.comment, tags.lineComment, tags.blockComment], color: 'var(--text-secondary)', fontStyle: 'italic' },
    { tag: [tags.propertyName], color: 'light-dark(#0369a1, #7dd3fc)' },
    { tag: [tags.className, tags.tagName, tags.labelName], color: 'light-dark(#b45309, #fcd34d)' },
    { tag: [tags.special(tags.variableName), tags.variableName], color: 'var(--text-primary)' },
    {
        tag: [tags.function(tags.variableName), tags.function(tags.propertyName), tags.definition(tags.variableName)],
        color: 'light-dark(#1d4ed8, #93c5fd)',
    },
    { tag: [tags.atom, tags.color, tags.constant(tags.name)], color: 'light-dark(#be185d, #f9a8d4)' },
    { tag: [tags.definitionKeyword, tags.operatorKeyword], color: 'light-dark(#7c3aed, #c4a5fd)' },
    { tag: tags.invalid, color: 'var(--accent-red, #ef4444)' },
]);

function editorTheme(minRows: number) {
    return EditorView.theme({
        '&': {
            fontSize: '12px',
            color: 'var(--text-primary)',
            background: 'var(--app-bg)',
            border: '1px solid var(--app-border)',
            borderRadius: '0.75rem',
            maxHeight: '70vh',
            overflow: 'hidden',
        },
        '&.cm-focused': { outline: 'none', borderColor: 'color-mix(in srgb, var(--accent) 60%, var(--app-border))' },
        '&.aura-code-invalid': { borderColor: 'var(--accent-red, #ef4444)' },
        '.cm-scroller': {
            fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Consolas, "Liberation Mono", monospace',
            lineHeight: String(LINE_HEIGHT),
            overflow: 'auto',
        },
        '.cm-content': {
            minHeight: `calc(${minRows * LINE_HEIGHT}em + 16px)`,
            padding: '8px 0',
            caretColor: 'var(--accent)',
        },
        '.cm-line': { padding: '0 12px 0 6px' },
        '.cm-cursor, .cm-dropCursor': { borderLeftColor: 'var(--accent)' },
        '.cm-gutters': {
            background: 'var(--app-bg)',
            color: 'var(--text-secondary)',
            border: 'none',
            opacity: 0.75,
        },
        '.cm-activeLine': { background: 'color-mix(in srgb, var(--accent) 6%, transparent)' },
        '.cm-activeLineGutter': { background: 'transparent', color: 'var(--text-primary)' },
        '&.cm-focused .cm-selectionBackground, .cm-selectionBackground, ::selection': {
            background: 'color-mix(in srgb, var(--accent) 28%, transparent) !important',
        },
        '.cm-matchingBracket': {
            background: 'color-mix(in srgb, var(--accent) 22%, transparent)',
            outline: '1px solid color-mix(in srgb, var(--accent) 50%, transparent)',
        },
        '.cm-selectionMatch': { background: 'color-mix(in srgb, var(--accent-yellow, #eab308) 20%, transparent)' },
        '.cm-placeholder': { color: 'var(--text-secondary)', opacity: 0.7 },
        '.cm-tooltip': {
            background: 'var(--app-surface)',
            color: 'var(--text-primary)',
            border: '1px solid var(--app-border)',
            borderRadius: '0.5rem',
            boxShadow: '0 8px 24px rgba(0,0,0,0.18)',
            overflow: 'hidden',
        },
        '.cm-tooltip-autocomplete > ul': { fontFamily: 'inherit', maxHeight: '16em' },
        '.cm-tooltip-autocomplete > ul > li': { padding: '2px 8px' },
        '.cm-tooltip-autocomplete > ul > li[aria-selected]': {
            background: 'color-mix(in srgb, var(--accent) 22%, transparent)',
            color: 'var(--text-primary)',
        },
        '.cm-completionDetail': { color: 'var(--text-secondary)', fontStyle: 'normal', marginLeft: '0.75em' },
        '.cm-completionMatchedText': { textDecoration: 'none', color: 'var(--accent)', fontWeight: '600' },
        '.cm-completionInfo': {
            background: 'var(--app-surface)',
            color: 'var(--text-secondary)',
            border: '1px solid var(--app-border)',
            borderRadius: '0.5rem',
            padding: '6px 8px',
            maxWidth: '22em',
            whiteSpace: 'normal',
        },
        '.cm-panels': { background: 'var(--app-surface)', color: 'var(--text-primary)' },
        '.cm-panels-bottom': { borderTop: '1px solid var(--app-border)' },
        '.cm-panel.cm-search input, .cm-panel.cm-search button': {
            background: 'var(--app-bg)',
            color: 'var(--text-primary)',
            border: '1px solid var(--app-border)',
            borderRadius: '0.375rem',
        },
        '.cm-diagnostic-error': { borderLeftColor: 'var(--accent-red, #ef4444)' },
        '.cm-lintRange-error': {
            backgroundImage: 'none',
            textDecoration: 'underline wavy var(--accent-red, #ef4444)',
            textUnderlineOffset: '3px',
            background: 'color-mix(in srgb, var(--accent-red, #ef4444) 22%, transparent)',
            borderRadius: '2px',
        },
        // The whole faulty line gets a faint red tint, so a one-character mark is not missed.
        '.cm-line:has(.cm-lintRange-error)': {
            background: 'color-mix(in srgb, var(--accent-red, #ef4444) 7%, transparent)',
        },
    });
}

/**
 * Live syntax check while typing: the same Prettier parse as "Format", run after a
 * short pause. Marks the offending token (or the line, at its end) with a red
 * wavy underline and a gutter dot; the message shows on hover.
 */
function syntaxLinter(language: CodeLanguage) {
    return async (view: EditorView): Promise<Diagnostic[]> => {
        const doc = view.state.doc;
        const text = doc.toString();
        if (!text.trim()) return [];
        const res = await formatCode(text, language);
        // The document moved on while Prettier ran — the next lint pass covers it.
        if (view.state.doc !== doc || res.ok || res.line === undefined) return [];
        const line = doc.line(Math.max(1, Math.min(res.line, doc.lines)));
        // The line being typed is not judged yet: a half-written selector is no error.
        // Moving the cursor away re-runs the check (needsRefresh below).
        if (view.hasFocus && doc.lineAt(view.state.selection.main.head).number === line.number) return [];
        const col = Math.max(0, (res.column ?? 1) - 1);
        let from = Math.min(line.from + col, line.to);
        let to = from;
        const rest = doc.sliceString(from, line.to);
        const word = /^[\w$-]+|^\S/.exec(rest);
        if (word) to = from + word[0].length;
        else if (line.length) {
            // At the end of the line: mark the whole line instead of nothing.
            from = line.from + (/^\s*/.exec(line.text)?.[0].length ?? 0);
            to = line.to;
        }
        return [{ from, to, severity: 'error', message: res.error, source: 'Syntax' }];
    };
}

export const CodeMirrorEditor = forwardRef<CodeEditorHandle, CodeEditorProps>(function CodeMirrorEditor(
    { value, onChange, language, disabled, placeholder, minRows, invalid, onFormatRequest },
    ref,
) {
    const host = useRef<HTMLDivElement>(null);
    const viewRef = useRef<EditorView | null>(null);
    const editable = useRef(new Compartment()).current;
    const onChangeRef = useRef(onChange);
    const onFormatRef = useRef(onFormatRequest);
    onChangeRef.current = onChange;
    onFormatRef.current = onFormatRequest;

    useEffect(() => {
        const lang =
            language === 'css'
                ? [css(), cssLanguage.data.of({ autocomplete: auraCssCompletions })]
                : language === 'html'
                  ? // Tags, attributes, embedded <style>/<script> and on* handlers; inside the
                    // script parts the frame's own window.aura (utils/htmlBridge), not the dashboard's.
                    [html(), javascriptLanguage.data.of({ autocomplete: auraHtmlApiCompletions })]
                  : [javascript(), javascriptLanguage.data.of({ autocomplete: auraJsCompletions })];
        const view = new EditorView({
            parent: host.current!,
            state: EditorState.create({
                doc: value,
                extensions: [
                    lineNumbers(),
                    highlightActiveLineGutter(),
                    foldGutter(),
                    lintGutter(),
                    linter(syntaxLinter(language), {
                        delay: 600,
                        needsRefresh: (u) => u.selectionSet || u.focusChanged,
                    }),
                    highlightSpecialChars(),
                    history(),
                    drawSelection(),
                    indentOnInput(),
                    indentUnit.of('  '),
                    EditorState.tabSize.of(2),
                    bracketMatching(),
                    closeBrackets(),
                    autocompletion({ activateOnTyping: true, icons: false }),
                    highlightActiveLine(),
                    highlightSelectionMatches(),
                    syntaxHighlighting(highlight),
                    lang,
                    cmPlaceholder(placeholder ?? ''),
                    editable.of([EditorView.editable.of(!disabled), EditorState.readOnly.of(!!disabled)]),
                    keymap.of([
                        {
                            key: 'Shift-Alt-f',
                            preventDefault: true,
                            run: () => {
                                onFormatRef.current();
                                return true;
                            },
                        },
                        ...closeBracketsKeymap,
                        ...defaultKeymap,
                        ...searchKeymap,
                        ...historyKeymap,
                        ...foldKeymap,
                        ...completionKeymap,
                        indentWithTab,
                    ]),
                    EditorView.contentAttributes.of({ spellcheck: 'false', autocapitalize: 'off', autocorrect: 'off' }),
                    EditorView.updateListener.of((u) => {
                        if (!u.docChanged) return;
                        if (u.transactions.some((tr) => tr.annotation(External))) return;
                        onChangeRef.current(u.state.doc.toString());
                    }),
                    editorTheme(minRows),
                ],
            }),
        });
        view.dom.classList.add('aura-code-editor');
        // Back-reference for UI tests (tools/tests/code-format-ui.mjs).
        (view.dom as HTMLElement & { auraView?: EditorView }).auraView = view;
        viewRef.current = view;
        return () => {
            view.destroy();
            viewRef.current = null;
        };
        // The editor is built once per language; value/disabled are synced below.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [language, minRows]);

    // Outside changes (context switch to another layout, reset to global) → mirror in.
    useEffect(() => {
        const view = viewRef.current;
        if (!view) return;
        const cur = view.state.doc.toString();
        if (cur === value) return;
        view.dispatch({ changes: { from: 0, to: cur.length, insert: value }, annotations: External.of(true) });
    }, [value]);

    useEffect(() => {
        viewRef.current?.dispatch({
            effects: editable.reconfigure([EditorView.editable.of(!disabled), EditorState.readOnly.of(!!disabled)]),
        });
    }, [disabled, editable]);

    useEffect(() => {
        viewRef.current?.dom.classList.toggle('aura-code-invalid', invalid);
        viewRef.current?.contentDOM.setAttribute('aria-invalid', invalid ? 'true' : 'false');
    }, [invalid]);

    useImperativeHandle(
        ref,
        () => ({
            replaceAll(text: string) {
                const view = viewRef.current;
                if (!view) return;
                const { state } = view;
                const caretLine = state.doc.lineAt(state.selection.main.head).number;
                const newLines = text.split('\n');
                const line = Math.min(caretLine, newLines.length);
                const pos = newLines.slice(0, line - 1).reduce((n, l) => n + l.length + 1, 0);
                view.dispatch({
                    changes: { from: 0, to: state.doc.length, insert: text },
                    selection: { anchor: pos },
                    scrollIntoView: true,
                    userEvent: 'input.format',
                });
            },
            selectLine(line: number) {
                const view = viewRef.current;
                if (!view) return;
                const l = view.state.doc.line(Math.max(1, Math.min(line, view.state.doc.lines)));
                view.dispatch({ selection: { anchor: l.from, head: l.to }, scrollIntoView: true });
                view.focus();
            },
            setError(line: number | undefined, message?: string) {
                const view = viewRef.current;
                if (!view) return;
                if (line === undefined) {
                    view.dispatch(setDiagnostics(view.state, []));
                    return;
                }
                const l = view.state.doc.line(Math.max(1, Math.min(line, view.state.doc.lines)));
                view.dispatch(
                    setDiagnostics(view.state, [{ from: l.from, to: l.to, severity: 'error', message: message ?? '' }]),
                );
            },
        }),
        [],
    );

    return <div ref={host} className={disabled ? 'opacity-40 cursor-not-allowed' : undefined} />;
});
