import {
    Children,
    createContext,
    useCallback,
    useContext,
    useId,
    useLayoutEffect,
    useMemo,
    useRef,
    useState,
    type ReactNode,
} from 'react';
import { ChevronDown } from 'lucide-react';

// ── Fields every widget gets in its "Optik" section ──────────────────────────
// The edit dialog adds frame-level look fields (the widget's own text size) to every
// type. A type that already has an "Optik" section (sectionKey "look") takes them at its
// end; a type without one gets <LookFallbackSection> instead — never two "Optik" (#1128).
interface LookExtraCtx {
    extra: ReactNode;
    owners: string[];
    register: (id: string) => () => void;
}
const LookExtraContext = createContext<LookExtraCtx | null>(null);

export function LookExtraProvider({ extra, children }: { extra: ReactNode; children: ReactNode }) {
    const [owners, setOwners] = useState<string[]>([]);
    const register = useCallback((id: string) => {
        setOwners((o) => (o.includes(id) ? o : [...o, id]));
        return () => setOwners((o) => o.filter((x) => x !== id));
    }, []);
    const value = useMemo(() => ({ extra, owners, register }), [extra, owners, register]);
    return <LookExtraContext.Provider value={value}>{children}</LookExtraContext.Provider>;
}

/** The frame's look fields in an own "Optik" section — only while no type section took them. */
export function LookFallbackSection({ title, sectionKey }: { title: string; sectionKey: string }) {
    const ctx = useContext(LookExtraContext);
    if (!ctx || ctx.owners.length > 0 || !ctx.extra) return null;
    return (
        <ConfigSection title={title} sectionKey={sectionKey}>
            {ctx.extra}
        </ConfigSection>
    );
}

/** Registers a type's "Optik" section; the first one registered renders the frame's look fields. */
function useLookExtra(isLook: boolean): ReactNode {
    const ctx = useContext(LookExtraContext);
    const id = useId();
    const register = ctx?.register;
    useLayoutEffect(() => {
        if (!isLook || !register) return;
        return register(id);
    }, [isLook, register, id]);
    return isLook && ctx && ctx.owners[0] === id ? ctx.extra : null;
}

// Screenshot harness only (__auraShot.unfoldSections): tests that fill in settings
// open every section instead of clicking each one. Never set in the app.
let unfoldForTests = false;
export function __devSetUnfoldSections(on: boolean): void {
    unfoldForTests = on;
}

/** Heading style shared by every section of the widget edit dialog. */
export const SECTION_TITLE_CLS = 'text-[11px] font-semibold uppercase tracking-wide';

/**
 * Collapsible section of the widget edit dialog — the repo's usual `<details>`/`<summary>`
 * pattern (see docs-internal/widget-config-template.md). Starts folded unless `defaultOpen`,
 * so every dialog opens as a short outline.
 */
export function ConfigSection({
    title,
    defaultOpen,
    action,
    sectionKey,
    count,
    className,
    children,
}: {
    title: string;
    defaultOpen?: boolean;
    /** Control in the header (e.g. "+ Marker"). Using it opens the section instead of toggling it. */
    action?: ReactNode;
    /** Stable hook for tests: rendered as `data-aura-config-section`. */
    sectionKey?: string;
    /** Small summary next to the title, e.g. "5/7" visible fields. */
    count?: string;
    /** Extra class on the section, a hook for tests and custom CSS. */
    className?: string;
    children: ReactNode;
}) {
    const ref = useRef<HTMLDetailsElement>(null);
    const lookExtra = useLookExtra(sectionKey === 'look');
    return (
        <details
            ref={ref}
            className={className ? `group pt-2 ${className}` : 'group pt-2'}
            open={defaultOpen || unfoldForTests}
            data-aura-config-section={sectionKey}
            style={{ borderTop: '1px solid var(--app-border)' }}
        >
            <summary className="flex items-center justify-between gap-2 cursor-pointer list-none select-none">
                <span className="flex items-baseline gap-1.5 min-w-0">
                    <span className={SECTION_TITLE_CLS} style={{ color: 'var(--text-secondary)' }}>
                        {title}
                    </span>
                    {count && (
                        <span
                            className="text-[10px] tabular-nums"
                            style={{ color: 'var(--text-secondary)', opacity: 0.6 }}
                        >
                            {count}
                        </span>
                    )}
                </span>
                <span className="flex items-center gap-2">
                    {action && (
                        // A click inside <summary> would toggle the section — keep it open instead,
                        // so whatever the action adds is visible right away.
                        <span
                            onClick={(e) => {
                                e.preventDefault();
                                if (ref.current) ref.current.open = true;
                            }}
                        >
                            {action}
                        </span>
                    )}
                    <ChevronDown
                        size={13}
                        className="transition-transform group-open:rotate-180"
                        style={{ color: 'var(--text-secondary)' }}
                    />
                </span>
            </summary>
            <div className="space-y-2.5 mt-2.5">
                {children}
                {lookExtra}
            </div>
        </details>
    );
}

/**
 * "Einstellungen" for a widget type without sections of its own: everything below
 * the visible fields in one section, folded like every other. A sectioned type renders
 * its own sections; the children pass through untouched.
 */
export function SettingsSection({
    title,
    sectioned,
    children,
}: {
    title: string;
    sectioned: boolean;
    children: ReactNode;
}) {
    if (sectioned) return <>{children}</>;
    // Nothing type-specific (e.g. the group widget): no empty section.
    if (Children.toArray(children).length === 0) return null;
    return (
        <ConfigSection title={title} sectionKey="settings">
            {children}
        </ConfigSection>
    );
}

/**
 * A topic inside one of the six sections (Skala, Schnellwahl, Zeitraum …): a heading,
 * not foldable — the section around it folds. `count` and `action` work as on a section.
 */
export function SubGroup({
    title,
    count,
    action,
    className,
    children,
}: {
    title: string;
    count?: string;
    action?: ReactNode;
    /** Extra class, a hook for tests and custom CSS. */
    className?: string;
    children: ReactNode;
}) {
    return (
        <div className={className ? `space-y-2.5 ${className}` : 'space-y-2.5'} data-aura-subgroup="">
            <div className="flex items-center justify-between gap-2 pt-1">
                <span className="flex items-baseline gap-1.5 min-w-0">
                    <span className="text-[11px] font-semibold" style={{ color: 'var(--text-primary)' }}>
                        {title}
                    </span>
                    {count && (
                        <span
                            className="text-[10px] tabular-nums"
                            style={{ color: 'var(--text-secondary)', opacity: 0.6 }}
                        >
                            {count}
                        </span>
                    )}
                </span>
                {action}
            </div>
            {children}
        </div>
    );
}
