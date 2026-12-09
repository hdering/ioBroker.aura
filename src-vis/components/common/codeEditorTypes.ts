import type { CodeLanguage } from '../../utils/formatCode';

/** What the toolbar of CodeTextarea needs from whichever editor is mounted. */
export interface CodeEditorHandle {
    /** Replace the whole text as one undo step; the caret stays on its line. */
    replaceAll(text: string): void;
    /** Select line `line` (1-based), scroll it into view and focus the editor. */
    selectLine(line: number): void;
    /** Mark a line as faulty (or clear the mark with `undefined`). */
    setError(line: number | undefined, message?: string): void;
}

export interface CodeEditorProps {
    value: string;
    onChange: (value: string) => void;
    language: CodeLanguage;
    disabled?: boolean;
    placeholder?: string;
    minRows: number;
    invalid: boolean;
    onFormatRequest: () => void;
}
