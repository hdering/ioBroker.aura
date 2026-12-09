import { useEffect, useRef, useState } from 'react';
import { useT } from '../../i18n';
import { TextCursorInput, Send } from 'lucide-react';
import { useReadBackDatapoint } from '../../hooks/useReadBackDatapoint';
import { useIoBroker } from '../../hooks/useIoBroker';
import { useConfirmAction } from '../../hooks/useConfirmAction';
import type { WidgetProps } from '../../types';
import { getWidgetIcon } from '../../utils/widgetIconMap';
import { CustomGridView } from './CustomGridView';
import { ConfirmOverlay } from './ConfirmOverlay';
import { controlValueTransform } from '../../utils/valueTransform';
import { HeaderGroup, HeaderSlotsInline, HeaderSlotsRow2, TitleRow } from '../layout/HeaderSlotsContext';
import { useScaledPx } from '../../contexts/UiScaleContext';

type SubmitMode = 'live' | 'submit';

export function InputWidget({ config }: WidgetProps) {
    const t = useT();
    const o = config.options ?? {};
    const layout = config.layout ?? 'default';
    const { setState } = useIoBroker();

    const multiline = !!o.multiline;
    // A textarea is always plain text — number parsing only applies to single-line inputs.
    const numericInput = o.inputMode === 'number' && !multiline;
    const numMin = o.min as number | undefined;
    const numMax = o.max as number | undefined;
    const numStep = o.step as number | undefined;
    const submitMode = (o.submitMode as SubmitMode) ?? 'submit';
    // Command-field mode: the input is a pure entry box — it never mirrors the DP and
    // empties itself after each send so the next entry can be typed right away. The DP
    // itself is deliberately left untouched: resetting it would be a second state change
    // and consumers (scripts, notifications) would act on the empty value.
    const clearAfterSubmit = !!o.clearAfterSubmit && submitMode === 'submit' && !o.readOnly;
    const placeholder = (o.placeholder as string) ?? '';
    const readOnly = !!o.readOnly;
    const confirmAction = !!o.confirmAction;
    const confirmText = (o.confirmText as string) ?? '';
    const showTitle = o.showTitle !== false;
    const showIcon = o.showIcon !== false;
    const showSubmit = o.showSubmit !== false;
    const titleAlign = (o.titleAlign as string) ?? 'left';
    const textAlign = (o.textAlign as 'left' | 'right' | 'center') ?? 'left';
    // Where the input field sits horizontally within its cell. Only visible when the field
    // has a fixed width (see inputWidth) — a full-width field fills the cell regardless.
    const fieldAlign = (o.fieldAlign as 'left' | 'right' | 'center') ?? 'left';
    const iconSize = useScaledPx((o.iconSize as number) || 20);
    const sendIconPx = useScaledPx(14);
    // Fixed input field width in px, independent of the cell width. Undefined = fill the
    // cell (default). When set, the field keeps this width and the submit button sits
    // directly next to it instead of being pushed to the far edge.
    const fixedWidth = Number(o.inputWidth) > 0 ? Number(o.inputWidth) : undefined;
    // Unit shown next to the field (issue #622). Empty = nothing rendered, so the
    // option is opt-in: existing widgets carry no unit and stay unchanged. Picking a
    // datapoint prefills it from common.unit (see WidgetFrame's supportsUnit list).
    const unit = ((o.unit as string) ?? '').trim();
    const WidgetIcon = getWidgetIcon(o.icon as string | undefined, TextCursorInput);

    // Number mode may run in a different unit than the datapoint: min/max/step, the typed value
    // and the unit label are all in the converted unit, the write converts back (issue #682).
    // Text mode has nothing to convert.
    const tr = numericInput ? controlValueTransform(o) : controlValueTransform(undefined);
    // An optional status DP supplies the shown value; writes still go to the main DP (#828).
    const { value: dpRaw } = useReadBackDatapoint(config.datapoint, o.statusDp);
    const rawVal = tr.toDisplay(dpRaw);
    const dpString = rawVal == null ? '' : String(rawVal);

    // In submit mode we keep a local draft so the user can type without
    // every keystroke being written. In live mode we still keep a local
    // draft to avoid input-lag (controlled-component round-trip).
    const [draft, setDraft] = useState<string>(clearAfterSubmit ? '' : dpString);
    const [dirty, setDirty] = useState(false);
    const lastSeenDp = useRef<string>(dpString);

    // Sync local draft when DP changes externally (unless the user is currently editing).
    useEffect(() => {
        if (clearAfterSubmit) return; // command field: never show the DP value
        if (dpString !== lastSeenDp.current) {
            lastSeenDp.current = dpString;
            if (!dirty) setDraft(dpString);
        }
    }, [dpString, dirty, clearAfterSubmit]);

    const writeValue = (v: string) => {
        lastSeenDp.current = v;
        if (numericInput) {
            if (v === '') return;
            const n = Number(v);
            if (!Number.isFinite(n)) return;
            const min = numMin ?? -Infinity;
            const max = numMax ?? Infinity;
            setState(config.datapoint, tr.toRaw(Math.max(min, Math.min(max, n))));
            return;
        }
        setState(config.datapoint, v);
    };

    const doCommit = () => {
        writeValue(draft);
        if (clearAfterSubmit) setDraft('');
        setDirty(false);
    };

    // Optional security confirmation before writing (only meaningful in submit mode).
    const {
        run: runCommit,
        pending,
        confirm,
        cancel,
    } = useConfirmAction(doCommit, confirmAction && submitMode === 'submit');

    const commit = () => {
        if (clearAfterSubmit) {
            // Resending the same text must write again (the receiver expects a new
            // trigger), so the "unchanged value" shortcut below is skipped here.
            if (draft === '') {
                setDirty(false);
                return;
            }
            runCommit();
            return;
        }
        if (draft === lastSeenDp.current) {
            setDirty(false);
            return;
        }
        runCommit();
    };

    const onChange = (v: string) => {
        setDraft(v);
        if (submitMode === 'live') {
            writeValue(v);
            setDirty(false);
        } else {
            setDirty(clearAfterSubmit ? v !== '' : v !== lastSeenDp.current);
        }
    };

    const onKeyDown = (e: React.KeyboardEvent<HTMLInputElement | HTMLTextAreaElement>) => {
        if (readOnly || submitMode === 'live') return;
        // Enter submits in single-line mode; Ctrl/Cmd+Enter submits in multiline mode.
        if (e.key === 'Enter' && (!multiline || e.ctrlKey || e.metaKey)) {
            e.preventDefault();
            commit();
        } else if (e.key === 'Escape') {
            e.preventDefault();
            setDraft(clearAfterSubmit ? '' : lastSeenDp.current);
            setDirty(false);
            (e.currentTarget as HTMLElement).blur();
        }
    };

    // Blur commits the draft — except for a command field, where an accidental tap next
    // to the field would fire off the message. There the send is always explicit.
    const onBlurCommit = submitMode === 'submit' && !clearAfterSubmit ? commit : undefined;

    const inputClass = 'nodrag w-full text-sm rounded-lg px-2.5 py-1.5 focus:outline-none';
    const inputStyle: React.CSSProperties = {
        background: 'var(--app-bg)',
        color: 'var(--text-primary)',
        border: '1px solid var(--app-border)',
        textAlign,
        // A fixed px width overrides the `w-full` class and keeps the field from
        // shrinking; without it the field fills its cell as before.
        ...(fixedWidth ? { width: `${fixedWidth}px`, flexShrink: 0 } : null),
    };
    const fieldJustify: React.CSSProperties['justifyContent'] =
        fieldAlign === 'right' ? 'flex-end' : fieldAlign === 'center' ? 'center' : 'flex-start';

    // Sits directly right of the field, vertically centred (a textarea is taller than
    // one line, so `self-center` keeps the unit next to the first row instead of
    // stretching over the whole box).
    const unitEl = unit ? (
        <span className="aura-input-unit shrink-0 self-center text-sm" style={{ color: 'var(--text-secondary)' }}>
            {unit}
        </span>
    ) : null;

    const inputEl = multiline ? (
        <textarea
            className={`aura-widget-action ${inputClass} resize-none flex-1`}
            style={{ ...inputStyle, minHeight: 0 }}
            value={draft}
            placeholder={placeholder}
            readOnly={readOnly}
            onChange={(e) => onChange(e.target.value)}
            onKeyDown={onKeyDown}
            onBlur={onBlurCommit}
        />
    ) : (
        <input
            type={numericInput ? 'number' : 'text'}
            className={`aura-widget-action ${inputClass}`}
            style={inputStyle}
            value={draft}
            placeholder={placeholder}
            readOnly={readOnly}
            min={numericInput ? numMin : undefined}
            max={numericInput ? numMax : undefined}
            step={numericInput ? numStep : undefined}
            onChange={(e) => onChange(e.target.value)}
            onKeyDown={onKeyDown}
            onBlur={onBlurCommit}
        />
    );

    const renderSubmitButton = (alwaysActive = false, fillContainer = alwaysActive) => {
        if (readOnly) return null;
        if (!alwaysActive && !(submitMode === 'submit' && showSubmit)) return null;
        return (
            <button
                type="button"
                onClick={commit}
                disabled={!dirty}
                title={t('httpRequest.send')}
                className={`nodrag shrink-0 ${fillContainer ? 'w-full h-full' : ''} min-h-[28px] px-2.5 py-1.5 rounded-lg transition-opacity disabled:opacity-40 hover:opacity-80 flex items-center justify-center`}
                style={{
                    background: dirty ? 'var(--accent)' : 'var(--app-bg)',
                    color: dirty ? '#fff' : 'var(--text-secondary)',
                    border: `1px solid ${dirty ? 'var(--accent)' : 'var(--app-border)'}`,
                }}
            >
                <Send size={sendIconPx} />
            </button>
        );
    };

    const submitButton = renderSubmitButton();

    // Single-line field + submit button used by the compact and default layouts. In fill mode
    // the field grows to fill the cell and the button is a shrink-0 sibling at the far edge.
    // With a fixed width the field keeps its size and the whole group (field + button) is
    // positioned within the row per `fieldAlign` (left / center / right).
    const singleLineContent = fixedWidth ? (
        <div className="flex-1 min-w-0 flex items-center gap-2" style={{ justifyContent: fieldJustify }}>
            {inputEl}
            {unitEl}
            {submitButton}
        </div>
    ) : (
        <>
            {/* The unit rides inside the growing box so it stays glued to the field,
                while the send button keeps its place at the far edge of the row. */}
            <div className="flex-1 min-w-0 flex items-center gap-2">
                {inputEl}
                {unitEl}
            </div>
            {submitButton}
        </>
    );

    if (layout === 'custom') {
        // In custom mode the user freely places cells; the Senden-Button is
        // always available (even in live mode, in case the user wants it).
        const iconEl = showIcon ? (
            <WidgetIcon
                className="aura-widget-icon"
                size={iconSize}
                style={{ '--aura-icon-color': 'var(--text-secondary)' }}
            />
        ) : null;
        return (
            <div className="relative w-full h-full">
                <CustomGridView
                    config={config}
                    value={draft}
                    unit={unit}
                    extraComponents={{
                        input: inputEl,
                        submit: renderSubmitButton(true),
                        icon: iconEl,
                        // The field as the fixed layouts draw it — with unit and, per the
                        // submit mode, the send button (#768).
                        'input-row': multiline ? (
                            <div className="flex gap-2 w-full h-full min-h-0">
                                {inputEl}
                                {unitEl}
                            </div>
                        ) : (
                            <div className="flex items-center gap-2 w-full min-w-0">{singleLineContent}</div>
                        ),
                        'submit-auto': submitButton,
                    }}
                />
                {pending && <ConfirmOverlay text={confirmText} onConfirm={confirm} onCancel={cancel} />}
            </div>
        );
    }

    if (layout === 'compact') {
        return (
            <div className="aura-widget-row flex items-center h-full gap-2" style={{ position: 'relative' }}>
                {(showTitle || showIcon) && (
                    <TitleRow align={titleAlign} className="flex items-center gap-2 shrink-0 min-w-0 max-w-[50%]">
                        {showIcon && (
                            <WidgetIcon
                                className="aura-widget-icon"
                                size={iconSize}
                                style={{ '--aura-icon-color': 'var(--text-secondary)', flexShrink: 0 }}
                            />
                        )}
                        {showTitle && (
                            <span
                                className="aura-widget-title text-sm truncate"
                                style={{
                                    '--aura-title-color': 'var(--text-secondary)',
                                    textAlign: titleAlign as React.CSSProperties['textAlign'],
                                }}
                            >
                                {config.title}
                            </span>
                        )}
                        <HeaderSlotsInline />
                    </TitleRow>
                )}
                {singleLineContent}
                {pending && <ConfirmOverlay text={confirmText} onConfirm={confirm} onCancel={cancel} />}
            </div>
        );
    }

    return (
        <div className="aura-widget-row flex flex-col h-full gap-1.5" style={{ position: 'relative' }}>
            <HeaderGroup>
                {(showTitle || showIcon) && (
                    <TitleRow align={titleAlign} className="flex items-center gap-2 shrink-0">
                        {showIcon && (
                            <WidgetIcon
                                className="aura-widget-icon"
                                size={iconSize}
                                style={{ '--aura-icon-color': 'var(--text-secondary)', flexShrink: 0 }}
                            />
                        )}
                        {showTitle && (
                            <p
                                className="aura-widget-title text-xs truncate flex-1 min-w-0"
                                style={{
                                    '--aura-title-color': 'var(--text-secondary)',
                                    textAlign: titleAlign as React.CSSProperties['textAlign'],
                                }}
                            >
                                {config.title}
                            </p>
                        )}
                        <HeaderSlotsInline />
                    </TitleRow>
                )}
                <HeaderSlotsRow2 />
            </HeaderGroup>
            <div className={`flex ${multiline ? 'flex-1 min-h-0' : 'items-center'} gap-2`}>
                {multiline ? (
                    <>
                        {inputEl}
                        {unitEl}
                    </>
                ) : (
                    singleLineContent
                )}
            </div>
            {multiline && submitButton && <div className="flex justify-end shrink-0">{submitButton}</div>}
            {pending && <ConfirmOverlay text={confirmText} onConfirm={confirm} onCancel={cancel} />}
        </div>
    );
}
