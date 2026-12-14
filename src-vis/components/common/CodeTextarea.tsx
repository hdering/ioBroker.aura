import { useEffect, useRef, useState, type ComponentType, type RefAttributes } from 'react';
import { WandSparkles, Loader2, AlertTriangle } from 'lucide-react';
import { useT } from '../../i18n';
import { formatCode, type CodeLanguage } from '../../utils/formatCode';
import { PlainCodeArea } from './PlainCodeArea';
import type { CodeEditorHandle, CodeEditorProps } from './codeEditorTypes';

/**
 * Code input for the custom CSS / JS tabs (#1084).
 *
 * The editor itself is CodeMirror (highlighting, completion of Aura classes,
 * theme variables and the window.aura API, search, bracket matching), loaded on
 * demand; until it is there — or if it cannot be loaded — a plain textarea with
 * Tab indenting stands in. Around either sits the toolbar: "Format" (Prettier,
 * Shift+Alt+F) and the syntax error with a clickable line.
 */

type EditorComponent = ComponentType<CodeEditorProps & RefAttributes<CodeEditorHandle>>;

let loadedEditor: EditorComponent | null = null;
let editorPromise: Promise<EditorComponent | null> | null = null;

function loadEditor(): Promise<EditorComponent | null> {
    editorPromise ??= import('./CodeMirrorEditor')
        .then((m) => (loadedEditor = m.CodeMirrorEditor as EditorComponent))
        .catch((err) => {
            console.warn('[aura] code editor could not be loaded, using the plain text field', err);
            editorPromise = null;
            return null;
        });
    return editorPromise;
}

interface CodeTextareaProps {
    value: string;
    onChange: (value: string) => void;
    language: CodeLanguage;
    disabled?: boolean;
    placeholder?: string;
    minRows?: number;
    /** Extra content shown left of the format button (e.g. line count). */
    footer?: React.ReactNode;
    /**
     * Keep the toolbar pinned while long code scrolls (default). Off inside a dialog
     * section: there it would need an opaque band over the section's own tint.
     */
    stickyToolbar?: boolean;
}

export function CodeTextarea({
    value,
    onChange,
    language,
    disabled,
    placeholder,
    minRows = 12,
    footer,
    stickyToolbar = true,
}: CodeTextareaProps) {
    const t = useT();
    const editor = useRef<CodeEditorHandle>(null);
    const [Editor, setEditor] = useState<EditorComponent | null>(() => loadedEditor);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState<{ message: string; line?: number } | null>(null);
    const [formattedOk, setFormattedOk] = useState(false);
    const valueRef = useRef(value);
    valueRef.current = value;

    useEffect(() => {
        if (Editor) return;
        let alive = true;
        void loadEditor().then((C) => {
            if (alive && C) setEditor(() => C);
        });
        return () => {
            alive = false;
        };
    }, [Editor]);

    function handleChange(next: string) {
        if (error) {
            setError(null);
            editor.current?.setError(undefined);
        }
        if (formattedOk) setFormattedOk(false);
        onChange(next);
    }

    async function runFormat() {
        const current = valueRef.current;
        if (disabled || busy || !current.trim()) return;
        setBusy(true);
        setError(null);
        editor.current?.setError(undefined);
        try {
            const res = await formatCode(current, language);
            if (!res.ok) {
                setError({ message: res.error, line: res.line });
                editor.current?.setError(res.line, res.error);
                return;
            }
            if (res.code !== current) editor.current?.replaceAll(res.code);
            setFormattedOk(true);
        } catch (err) {
            setError({ message: String((err as Error)?.message ?? err) });
        } finally {
            setBusy(false);
        }
    }

    const canFormat = !disabled && !busy && value.trim().length > 0;
    const Active: EditorComponent = Editor ?? PlainCodeArea;
    const editorProps: CodeEditorProps = {
        value,
        onChange: handleChange,
        language,
        disabled,
        placeholder,
        minRows,
        invalid: !!error,
        onFormatRequest: () => void runFormat(),
    };

    const errorPanel = error && (
        <div
            role="alert"
            className="flex items-start gap-2 text-xs mt-2 px-3 py-2 rounded-lg"
            style={{
                background: 'color-mix(in srgb, var(--accent-red, #ef4444) 8%, transparent)',
                color: 'var(--text-primary)',
                border: '1px solid color-mix(in srgb, var(--accent-red, #ef4444) 30%, transparent)',
            }}
        >
            <AlertTriangle size={14} className="shrink-0 mt-0.5" style={{ color: 'var(--accent-red, #ef4444)' }} />
            <span className="min-w-0 break-words">
                {error.line !== undefined ? (
                    <button
                        type="button"
                        onClick={() => editor.current?.selectLine(error.line!)}
                        className="font-semibold underline hover:opacity-70 mr-1"
                    >
                        {t('code.format.errorLine', { line: String(error.line) })}
                    </button>
                ) : null}
                {t('code.format.error', { message: error.message })}
            </span>
        </div>
    );

    return (
        // Escape belongs to the editor (completion, search, leaving the field), not to the dialog around it.
        <div data-code-editor={Editor ? 'codemirror' : 'plain'} data-aura-escape-own="">
            {/* Toolbar above the editor, sticky so "Format" stays reachable in long code. */}
            <div
                data-testid="code-toolbar"
                className={`${stickyToolbar ? 'sticky top-0 z-10 ' : ''}flex items-center justify-between gap-3 flex-wrap py-2 mb-1`}
                style={stickyToolbar ? { background: 'var(--app-surface)' } : undefined}
            >
                <span className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                    {t(Editor ? 'code.editor.hint' : 'code.format.hint')}
                </span>
                <div className="flex items-center gap-2 ml-auto">
                    {formattedOk && !error && (
                        <span className="text-xs" style={{ color: 'var(--accent-green, #22c55e)' }}>
                            ✓ {t('code.format.done')}
                        </span>
                    )}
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
            <Active ref={editor} {...editorProps} />
            {errorPanel}
            {footer && (
                <p className="text-xs mt-2" style={{ color: 'var(--text-secondary)' }}>
                    {footer}
                </p>
            )}
        </div>
    );
}
