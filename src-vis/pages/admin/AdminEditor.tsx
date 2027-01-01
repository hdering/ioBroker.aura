import { useState, useMemo, useRef, useEffect, memo, Fragment, type ReactNode } from 'react';
import { useSearchParams } from 'react-router-dom';
import { createPortal } from 'react-dom';
import { shallow } from 'zustand/shallow';
import { useStoreWithEqualityFn } from 'zustand/traditional';
import {
    Plus,
    Cpu,
    LayoutTemplate,
    Trash2,
    Edit3,
    Check,
    Smartphone,
    Columns2,
    Columns3,
    Columns4,
    GripVertical,
    Upload,
    Settings,
    X,
    Ruler,
    Scaling,
    Lock,
    LockOpen,
    ChevronDown,
    ChevronRight,
    Download,
    Eye,
    EyeOff,
    ExternalLink,
    FolderInput,
    Copy,
    Link2,
    Replace,
} from 'lucide-react';
import { ImportWidgetDialog } from '../../components/config/ImportWidgetDialog';
import { DpReplaceDialog } from '../../components/config/DpReplaceDialog';
import { ManualWidgetDialog } from '../../components/config/ManualWidgetDialog';
import { DeviceAssistDialog } from '../../components/config/DeviceAssistDialog';
import { RecipeAssistDialog } from '../../components/config/RecipeAssistDialog';
import { startRecipeNewsWatch, useRecipeNewsStore } from '../../store/recipeNewsStore';
import { getWidgetIcon } from '../../utils/widgetIconMap';
import { flowOrderField, normalizeFlowFill, sortForFlow, tabletBandActive, type FlowMode } from '../../utils/flowOrder';
import { FlowSettingsLink, TabletOrderPanel } from './editor/TabletOrderPanel';
import { SectionDeleteDialog } from './editor/SectionDeleteDialog';
import { IconPickerModal } from '../../components/config/IconPickerModal';
import { useDashboardStore, useActiveSection } from '../../store/dashboardStore';
import { BackgroundImageButton } from '../../components/config/BackgroundImageField';
import { BackgroundImageLayer, BG_IMAGE_HOST_STYLE } from '../../components/common/BackgroundImageLayer';
import { tabBgImage } from '../../utils/backgroundImage';
import { findLinkSource, linkSourceLabel, linksTo } from '../../utils/tabLink';
import { tabGridModes } from '../../utils/gridColumns';
import { KEEP_PIN } from '../../utils/pinLock';
import { PinCodeSelect, PinRemoveButton } from '../../components/config/PinCodeSelect';
import { useMcpReleaseStore } from '../../store/mcpReleaseStore';
import { vaultSetMcp } from '../../utils/pinApi';
import { adminToken } from '../../store/authStore';
import { ConditionEditor } from '../../components/config/ConditionEditor';
import { BadgeAggregateFields, BadgeEditor } from '../../components/config/BadgeEditor';
import { usePortalTarget } from '../../contexts/PortalTargetContext';
import { Dashboard } from '../../components/layout/Dashboard';
import { LayoutDrawer } from '../../components/layout/LayoutDrawer';
import { FocusedWidgetContext } from '../../contexts/FocusedWidgetContext';
import { useAdminConfigLoaded } from '../../utils/adminConfigLoaded';
import { ScaleProvider, effectiveControlScale } from '../../contexts/UiScaleContext';
import { useConfigStore } from '../../store/configStore';
import { useCustomJs } from '../../hooks/useCustomJs';
import { useCustomCss } from '../../hooks/useCustomCss';
import { useEffectiveSettings } from '../../hooks/useEffectiveSettings';
import { useT } from '../../i18n';
import { useAdminPrefsStore } from '../../store/adminPrefsStore';
import { slugify } from '../../utils/slugify';
import { exportTab } from '../../utils/widgetExportImport';
import { OffInIobroker, VisibilityField } from '../../components/config/AccessModeParts';
import { hasAccessRule } from '../../utils/accessContent';
import { ExportAnonymizeDialog } from '../../components/config/ExportAnonymizeDialog';
import { AuraIcon } from '../../components/common/AuraIcon';
import { ResizablePopover, usePanelWidth } from '../../components/common/ResizablePopover';
import { TouchArrangeToggle } from '../../components/layout/TouchArrangeToggle';

// TYPE_LABELS are now resolved via useT() inside components

/**
 * Arrange the active tab's widgets for one of the narrow-screen flows: the phone's
 * single column (`mobileOrder`) or the tablet's column flow (`tabletOrder`, #413).
 * Same panel, same sort rule as the Dashboard (utils/flowOrder) — the tablet list
 * therefore starts out in the mobile order until the user moves something.
 */
function OrderPanel({ layoutId, mode }: { layoutId: string; mode: FlowMode }) {
    const t = useT();
    const field = flowOrderField(mode);
    const { layouts, updateWidgetInTab } = useDashboardStore();
    const activeTabId = useDashboardStore((s) => {
        const l = s.layouts.find((x) => x.id === layoutId) ?? s.layouts[0];
        const sec = l?.sections.find((x) => x.id === l.activeSectionId) ?? l?.sections[0];
        return sec?.activeTabId ?? '';
    });
    const tab = (() => {
        const l = layouts.find((x) => x.id === layoutId);
        const sec = l?.sections.find((x) => x.id === l.activeSectionId) ?? l?.sections[0];
        return sec?.tabs.find((t) => t.id === activeTabId);
    })();

    const [dragIdx, setDragIdx] = useState<number | null>(null);
    const [overIdx, setOverIdx] = useState<number | null>(null);

    const sorted = useMemo(() => sortForFlow(tab?.widgets ?? [], mode), [tab?.widgets, mode]);

    const applyOrder = (reordered: typeof sorted) => {
        if (!tab) return;
        reordered.forEach((w, i) => {
            if (w[field] !== i) updateWidgetInTab(tab.id, w.id, { ...w, [field]: i });
        });
    };

    const handleDrop = (targetIdx: number) => {
        if (dragIdx === null || dragIdx === targetIdx) {
            setDragIdx(null);
            setOverIdx(null);
            return;
        }
        const reordered = [...sorted];
        const [moved] = reordered.splice(dragIdx, 1);
        reordered.splice(targetIdx, 0, moved);
        applyOrder(reordered);
        setDragIdx(null);
        setOverIdx(null);
    };

    const moveItem = (from: number, to: number) => {
        if (to < 0 || to >= sorted.length) return;
        const reordered = [...sorted];
        const [moved] = reordered.splice(from, 1);
        reordered.splice(to, 0, moved);
        applyOrder(reordered);
    };

    return (
        <div
            data-aura-order-list={mode}
            className="flex flex-col h-full overflow-hidden"
            style={{ borderLeft: '1px solid var(--app-border)', background: 'var(--app-surface)', width: 260 }}
        >
            <div className="px-4 py-3 shrink-0" style={{ borderBottom: '1px solid var(--app-border)' }}>
                <p className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>
                    {t(mode === 'tablet' ? 'editor.tablet.title' : 'editor.mobile.title')}
                </p>
                <p className="text-[11px] mt-0.5" style={{ color: 'var(--text-secondary)' }}>
                    {t(mode === 'tablet' ? 'editor.tablet.hint' : 'editor.mobile.hint')}
                </p>
                <FlowSettingsLink layoutId={layoutId} />
            </div>

            <div className="aura-scroll flex-1 overflow-y-auto p-3 space-y-1">
                {sorted.length === 0 ? (
                    <p className="text-xs text-center py-8" style={{ color: 'var(--text-secondary)' }}>
                        {t('editor.tab.noWidgets')}
                    </p>
                ) : (
                    sorted.map((w, i) => {
                        const isDragging = dragIdx === i;
                        const isOver = overIdx === i;
                        return (
                            <div
                                key={w.id}
                                draggable
                                onDragStart={() => setDragIdx(i)}
                                onDragOver={(e) => {
                                    e.preventDefault();
                                    setOverIdx(i);
                                }}
                                onDragLeave={() => setOverIdx(null)}
                                onDrop={() => handleDrop(i)}
                                onDragEnd={() => {
                                    setDragIdx(null);
                                    setOverIdx(null);
                                }}
                                className="flex items-center gap-2 px-2.5 py-2 rounded-lg select-none"
                                style={{
                                    background: isDragging
                                        ? 'color-mix(in srgb, var(--accent) 12%, transparent)'
                                        : isOver
                                          ? 'color-mix(in srgb, var(--accent) 6%, var(--app-bg))'
                                          : 'var(--app-bg)',
                                    border: `1px solid ${isOver ? 'var(--accent)' : 'var(--app-border)'}`,
                                    opacity: isDragging ? 0.5 : 1,
                                    cursor: 'grab',
                                }}
                            >
                                <GripVertical size={13} style={{ color: 'var(--text-secondary)', flexShrink: 0 }} />
                                <span
                                    className="text-[11px] font-mono w-4 shrink-0 text-center"
                                    style={{ color: 'var(--text-secondary)' }}
                                >
                                    {i + 1}
                                </span>
                                <span className="flex-1 text-xs truncate" style={{ color: 'var(--text-primary)' }}>
                                    {w.title || t(`widget.${w.type}` as never) || w.type}
                                </span>
                                <div className="flex flex-col gap-0.5 shrink-0">
                                    <button
                                        onClick={() => moveItem(i, i - 1)}
                                        disabled={i === 0}
                                        className="w-5 h-3.5 flex items-center justify-center rounded text-[9px] hover:opacity-80 disabled:opacity-20"
                                        style={{
                                            background: 'var(--app-surface)',
                                            color: 'var(--text-secondary)',
                                            border: '1px solid var(--app-border)',
                                        }}
                                    >
                                        ▲
                                    </button>
                                    <button
                                        onClick={() => moveItem(i, i + 1)}
                                        disabled={i === sorted.length - 1}
                                        className="w-5 h-3.5 flex items-center justify-center rounded text-[9px] hover:opacity-80 disabled:opacity-20"
                                        style={{
                                            background: 'var(--app-surface)',
                                            color: 'var(--text-secondary)',
                                            border: '1px solid var(--app-border)',
                                        }}
                                    >
                                        ▼
                                    </button>
                                </div>
                            </div>
                        );
                    })
                )}
            </div>
        </div>
    );
}

// ── SectionSwitcher ─────────────────────────────────────────────────────────────
// Switch between the sections ("Bereiche") of the active layout while editing, and
// add, rename or delete them inline. Full section management (icon, slug, reorder) lives
// on the Layouts admin page.
const SectionSwitcher = memo(function SectionSwitcher() {
    const t = useT();
    // Portal into the admin container, not document.body: only there does the
    // popover inherit the admin theme's CSS variables. Rendered to the body it
    // picks up the frontend theme and shows up dark inside a light admin.
    const portalTarget = usePortalTarget();
    const sections = useStoreWithEqualityFn(
        useDashboardStore,
        (s) => {
            const l = s.layouts.find((x) => x.id === s.activeLayoutId) ?? s.layouts[0];
            return l.sections.map((sec) => ({ id: sec.id, name: sec.name }));
        },
        (a, b) => a.length === b.length && a.every((x, i) => x.id === b[i].id && x.name === b[i].name),
    );
    const activeSectionId = useDashboardStore((s) => {
        const l = s.layouts.find((x) => x.id === s.activeLayoutId) ?? s.layouts[0];
        return l.activeSectionId;
    });
    const layoutId = useDashboardStore((s) => (s.layouts.find((x) => x.id === s.activeLayoutId) ?? s.layouts[0]).id);
    const setActiveSection = useDashboardStore((s) => s.setActiveSection);
    const addSection = useDashboardStore((s) => s.addSection);
    const updateSection = useDashboardStore((s) => s.updateSection);
    const [adding, setAdding] = useState(false);
    const [newName, setNewName] = useState('');
    const [settingsSectionId, setSettingsSectionId] = useState<string | null>(null);
    const [deleteSectionId, setDeleteSectionId] = useState<string | null>(null);
    const renameSection = useDashboardStore((s) => s.renameSection);
    const [renamingId, setRenamingId] = useState<string | null>(null);
    const renameCancelled = useRef(false);
    const [badgesOpen, setBadgesOpen] = useState(false);
    const [sectionCondOpen, setSectionCondOpen] = useState(false);
    const [panelPos, setPanelPos] = useState<{ top: number; left: number } | null>(null);
    const gearRefs = useRef<Map<string, HTMLButtonElement>>(new Map());
    // Marker clause rows need room — 340px squeezed the datapoint field to nothing (#850).
    // Condition rules need the same room (two effect columns).
    const sectionPanel = usePanelWidth('admin-section', badgesOpen || sectionCondOpen ? 600 : 340);
    const sectionPanelLeft = panelPos
        ? Math.max(8, Math.min(panelPos.left, window.innerWidth - sectionPanel.width - 12))
        : 0;

    // Full data for the section whose settings popover is open (badges/aggregate).
    const openSection = useDashboardStore((s) => {
        if (!settingsSectionId) return null;
        const l = s.layouts.find((x) => x.id === s.activeLayoutId) ?? s.layouts[0];
        return l.sections.find((sec) => sec.id === settingsSectionId) ?? null;
    });
    // Protected server-side — see tabPinStored below for why the stub marker counts.
    const sectionPinStored = openSection?.pin === KEEP_PIN || openSection?.pinProtected === true;
    const sectionHasPin = !!openSection?.pin || sectionPinStored;

    const create = () => {
        if (newName.trim()) addSection(newName.trim());
        setNewName('');
        setAdding(false);
    };

    const openSettings = (id: string) => {
        const btn = gearRefs.current.get(id);
        if (!btn) return;
        setBadgesOpen(false);
        setSectionCondOpen(false);
        const rect = btn.getBoundingClientRect();
        const panelW = 340;
        setPanelPos({ top: rect.bottom + 6, left: Math.max(8, Math.min(rect.left, window.innerWidth - panelW - 12)) });
        setSettingsSectionId((prev) => (prev === id ? null : id));
    };

    return (
        <div
            className="flex items-center gap-2 px-6 py-2 shrink-0 overflow-x-auto"
            style={{ background: 'var(--app-bg)', borderBottom: '1px solid var(--app-border)' }}
        >
            <a
                href={`#/admin/layouts?ctx=${layoutId}`}
                title={t('sections.manage')}
                className="text-[10px] font-semibold shrink-0 mr-1 inline-flex items-center gap-0.5 hover:underline"
                style={{ color: 'var(--text-secondary)' }}
            >
                {t('sections.title')}:
                <ExternalLink size={9} />
            </a>
            {sections.map((sec) => {
                const isActive = sec.id === activeSectionId;
                // Like the tabs below: the field takes the chip's place instead of squeezing into it.
                if (renamingId === sec.id)
                    return (
                        <div key={sec.id} className="shrink-0 flex items-center gap-1">
                            <input
                                autoFocus
                                defaultValue={sec.name}
                                aria-label={t('sections.rename')}
                                data-aura-section-rename-input=""
                                onKeyDown={(e) => {
                                    // Both keys end in onBlur, the single place that commits.
                                    if (e.key === 'Escape') renameCancelled.current = true;
                                    if (e.key === 'Enter' || e.key === 'Escape') e.currentTarget.blur();
                                }}
                                onBlur={(e) => {
                                    const name = e.currentTarget.value.trim();
                                    if (!renameCancelled.current && name && name !== sec.name)
                                        renameSection(sec.id, name);
                                    setRenamingId(null);
                                }}
                                className="text-xs rounded-full px-2.5 py-1 w-40 focus:outline-none"
                                style={{
                                    background: 'var(--app-surface)',
                                    color: 'var(--text-primary)',
                                    border: '1px solid var(--accent)',
                                }}
                            />
                            {/* Pressing it takes the focus off the field, which commits. */}
                            <button
                                title={t('common.ok')}
                                data-aura-section-rename-ok=""
                                className="p-1 rounded hover:opacity-70"
                                style={{ color: 'var(--accent-green)' }}
                            >
                                <Check size={13} />
                            </button>
                        </div>
                    );
                return (
                    <div
                        key={sec.id}
                        // Same height and spacing as the tab chips in the row below.
                        className="aura-section-manage-chip shrink-0 flex items-center gap-1 rounded-full pl-2.5 pr-2 py-1 transition-colors"
                        style={{
                            background: isActive ? 'var(--accent)' : 'var(--app-surface)',
                            border: `1px solid ${isActive ? 'var(--accent)' : 'var(--app-border)'}`,
                        }}
                    >
                        <button
                            onClick={() => setActiveSection(sec.id)}
                            className="text-xs font-medium"
                            style={{ color: isActive ? '#fff' : 'var(--text-secondary)' }}
                        >
                            {sec.name}
                        </button>
                        <button
                            ref={(el) => {
                                if (el) gearRefs.current.set(sec.id, el);
                                else gearRefs.current.delete(sec.id);
                            }}
                            onClick={() => openSettings(sec.id)}
                            title={t('tabBar.badges')}
                            className="p-0.5 rounded-full hover:opacity-70 flex items-center shrink-0"
                            style={{
                                color: isActive
                                    ? '#fff'
                                    : settingsSectionId === sec.id
                                      ? 'var(--accent)'
                                      : 'var(--text-secondary)',
                            }}
                        >
                            <Settings size={11} />
                        </button>
                        <button
                            onClick={() => {
                                renameCancelled.current = false;
                                setRenamingId(sec.id);
                            }}
                            title={t('sections.rename')}
                            data-aura-section-rename={sec.id}
                            className="p-0.5 rounded-full hover:opacity-70 flex items-center shrink-0"
                            style={{ color: isActive ? '#fff' : 'var(--text-secondary)' }}
                        >
                            <Edit3 size={11} />
                        </button>
                        <button
                            onClick={() => setDeleteSectionId(sec.id)}
                            disabled={sections.length <= 1}
                            title={sections.length <= 1 ? t('sections.deleteLastHint') : t('sections.delete')}
                            data-aura-section-delete={sec.id}
                            className="p-0.5 rounded-full hover:opacity-70 flex items-center shrink-0 disabled:opacity-40 disabled:cursor-not-allowed"
                            style={{ color: isActive ? '#fff' : 'var(--accent-red)' }}
                        >
                            <Trash2 size={11} />
                        </button>
                    </div>
                );
            })}
            {deleteSectionId && (
                <SectionDeleteDialog sectionId={deleteSectionId} onClose={() => setDeleteSectionId(null)} />
            )}
            {adding ? (
                <input
                    autoFocus
                    value={newName}
                    onChange={(e) => setNewName(e.target.value)}
                    onKeyDown={(e) => {
                        if (e.key === 'Enter') create();
                        if (e.key === 'Escape') {
                            setNewName('');
                            setAdding(false);
                        }
                    }}
                    onBlur={create}
                    placeholder={t('sections.placeholder')}
                    className="shrink-0 text-xs rounded-full px-2.5 py-1 focus:outline-none w-40"
                    style={{
                        background: 'var(--app-bg)',
                        color: 'var(--text-primary)',
                        border: '1px solid var(--accent)',
                    }}
                />
            ) : (
                <button
                    onClick={() => setAdding(true)}
                    className="shrink-0 flex items-center gap-1 text-xs px-2 py-1 rounded-full hover:opacity-80"
                    style={{
                        background: 'var(--app-surface)',
                        color: 'var(--text-secondary)',
                        border: '1px dashed var(--app-border)',
                    }}
                    title={t('sections.newSection')}
                >
                    <Plus size={12} /> {t('sections.newSection')}
                </button>
            )}

            {settingsSectionId &&
                openSection &&
                panelPos &&
                createPortal(
                    <>
                        <div className="fixed inset-0 z-[998]" onClick={() => setSettingsSectionId(null)} />
                        <ResizablePopover
                            className="p-3"
                            width={sectionPanel.width}
                            onResize={sectionPanel.setWidth}
                            onReset={sectionPanel.resetWidth}
                            pinnedRight={sectionPanelLeft < panelPos.left}
                            style={{
                                top: panelPos.top,
                                left: sectionPanelLeft,
                                maxHeight: `calc(100vh - ${panelPos.top + 12}px)`,
                                background: 'var(--app-surface)',
                                border: '1px solid var(--app-border)',
                            }}
                        >
                            <VisibilityField
                                className="mb-3"
                                rule={openSection.access}
                                onChange={(access) => updateSection(openSection.id, { access })}
                            />
                            <OffInIobroker note={t('pin.offInIobroker')}>
                                <p
                                    className="text-[11px] font-semibold mb-1.5"
                                    style={{ color: 'var(--text-secondary)' }}
                                >
                                    {t('pin.field')}
                                </p>
                                <PinCodeSelect
                                    node={openSection}
                                    onChange={(patch) => updateSection(openSection.id, patch)}
                                />
                                {sectionHasPin ? (
                                    <div className="flex items-center justify-between mt-2">
                                        <div>
                                            <p
                                                className="text-[11px] font-medium"
                                                style={{ color: 'var(--text-primary)' }}
                                            >
                                                {t('pin.keepUnlocked')}
                                            </p>
                                            <p className="text-[9px] mt-0.5" style={{ color: 'var(--text-secondary)' }}>
                                                {t('pin.keepUnlockedHint')}
                                            </p>
                                        </div>
                                        <button
                                            onClick={() =>
                                                updateSection(openSection.id, {
                                                    pinRelock:
                                                        openSection.pinRelock === 'session' ? undefined : 'session',
                                                })
                                            }
                                            className="relative w-9 h-5 rounded-full transition-colors shrink-0"
                                            style={{
                                                background:
                                                    openSection.pinRelock === 'session'
                                                        ? 'var(--accent)'
                                                        : 'var(--app-border)',
                                            }}
                                        >
                                            <span
                                                className="absolute top-0.5 w-4 h-4 bg-white rounded-full shadow transition-transform"
                                                style={{ left: openSection.pinRelock === 'session' ? '18px' : '2px' }}
                                            />
                                        </button>
                                    </div>
                                ) : (
                                    <p className="text-[9px] mt-1" style={{ color: 'var(--text-secondary)' }}>
                                        {t('pin.hint')}
                                    </p>
                                )}
                                {sectionHasPin && (
                                    <PinSwitch
                                        className="aura-pin-showlock"
                                        label={t('pin.showLock')}
                                        hint={t('pin.showLockHint')}
                                        on={openSection.pinHideLock !== true}
                                        onToggle={() =>
                                            updateSection(openSection.id, {
                                                pinHideLock: openSection.pinHideLock ? undefined : true,
                                            })
                                        }
                                    />
                                )}
                                {sectionHasPin && (
                                    <PinSwitch
                                        className="aura-pin-showmarkers"
                                        label={t('pin.showMarkers')}
                                        hint={t('pin.showMarkersHint')}
                                        on={openSection.pinShowMarkers === true}
                                        onToggle={() =>
                                            updateSection(openSection.id, {
                                                pinShowMarkers: openSection.pinShowMarkers ? undefined : true,
                                            })
                                        }
                                    />
                                )}
                                {sectionHasPin && <McpReleaseToggle vaultKey={`section:${openSection.id}`} />}
                                {sectionHasPin && (
                                    <PinRemoveButton
                                        vaultKey={`section:${openSection.id}`}
                                        stored={sectionPinStored}
                                        onRemove={() =>
                                            updateSection(openSection.id, {
                                                pin: undefined,
                                                pinRelock: undefined,
                                                pinHideLock: undefined,
                                                pinShowMarkers: undefined,
                                                pinProtected: undefined,
                                                pinLength: undefined,
                                                pinFrom: undefined,
                                                pinCode: undefined,
                                            })
                                        }
                                    />
                                )}
                            </OffInIobroker>

                            <div className="mt-3">
                                <label className="text-[11px] block mb-1" style={{ color: 'var(--text-secondary)' }}>
                                    {t('bgImage.label')}
                                </label>
                                <BackgroundImageButton
                                    value={openSection.backgroundImage}
                                    onChange={(v) => updateSection(openSection.id, { backgroundImage: v })}
                                    title={t('bgImage.sectionTitle')}
                                    inheritLabel={t('bgImage.inheritLayout')}
                                />
                            </div>

                            {/* ── Conditions section (like the tab panel, #907) ─────────────── */}
                            <div
                                className="rounded-lg px-2.5 py-2 mt-3"
                                style={{
                                    background: 'color-mix(in srgb, var(--accent-yellow, #eab308) 7%, var(--app-bg))',
                                    border: '1px solid color-mix(in srgb, var(--accent-yellow, #eab308) 26%, var(--app-border))',
                                }}
                            >
                                <button
                                    className="flex items-center gap-1.5 w-full text-left hover:opacity-80"
                                    onClick={() => setSectionCondOpen((o) => !o)}
                                >
                                    <span style={{ color: 'var(--text-secondary)' }}>
                                        {sectionCondOpen ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
                                    </span>
                                    <span
                                        className="text-[11px] font-medium"
                                        style={{ color: 'var(--text-secondary)' }}
                                    >
                                        {t('editor.tabMgmt.conditions')}
                                        {(openSection.conditions?.length ?? 0) > 0 && (
                                            <span
                                                className="ml-1.5 px-1 rounded-full text-[9px]"
                                                style={{ background: 'var(--accent)22', color: 'var(--accent)' }}
                                            >
                                                {openSection.conditions!.length}
                                            </span>
                                        )}
                                    </span>
                                </button>

                                {sectionCondOpen && (
                                    <div className="mt-2">
                                        <ConditionEditor
                                            conditions={openSection.conditions ?? []}
                                            onChange={(next) =>
                                                updateSection(openSection.id, {
                                                    conditions: next.length ? next : undefined,
                                                })
                                            }
                                            context="section"
                                            style={{ width: '100%', padding: 0 }}
                                        />
                                    </div>
                                )}
                            </div>

                            {/* ── Badges section (collapsed, like the tab panel) ──────────── */}
                            <div
                                className="rounded-lg px-2.5 py-2 mt-2"
                                style={{
                                    background: 'color-mix(in srgb, #6366f1 7%, var(--app-bg))',
                                    border: '1px solid color-mix(in srgb, #6366f1 26%, var(--app-border))',
                                }}
                            >
                                <button
                                    className="flex items-center gap-1.5 w-full text-left hover:opacity-80"
                                    onClick={() => setBadgesOpen((o) => !o)}
                                >
                                    <span style={{ color: 'var(--text-secondary)' }}>
                                        {badgesOpen ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
                                    </span>
                                    <span
                                        className="text-[11px] font-medium"
                                        style={{ color: 'var(--text-secondary)' }}
                                    >
                                        {t('tabBar.badges')}
                                        {(openSection.badges?.length ?? 0) > 0 && (
                                            <span
                                                className="ml-1.5 px-1 rounded-full text-[9px]"
                                                style={{ background: 'var(--accent)22', color: 'var(--accent)' }}
                                            >
                                                {openSection.badges!.length}
                                            </span>
                                        )}
                                    </span>
                                </button>

                                {badgesOpen && (
                                    <div className="mt-2 space-y-2">
                                        <BadgeEditor
                                            badges={openSection.badges ?? []}
                                            onChange={(next) => updateSection(openSection.id, { badges: next })}
                                            style={{ width: '100%', padding: 0 }}
                                        />
                                        <BadgeAggregateFields
                                            value={openSection.badgeAggregate}
                                            onChange={(next) => updateSection(openSection.id, { badgeAggregate: next })}
                                            labelKey="badge.sectionAggregate"
                                            hintKey="badge.sectionAggregateHint"
                                        />
                                    </div>
                                )}
                            </div>
                        </ResizablePopover>
                    </>,
                    portalTarget,
                )}
        </div>
    );
});

// ── TabBar ─────────────────────────────────────────────────────────────────────
// Isolated component so AdminEditor does NOT re-render on tab switch.
// Key insight: patchLayout does { ...l, activeTabId: id } which preserves the
// l.tabs array reference — so the `tabs` selector returns the same reference and
// does not trigger a re-render. Only `activeTabId` changes on each switch.
const TabBar = memo(function TabBar() {
    const t = useT();
    const portalTarget = usePortalTarget();

    const tabs = useDashboardStore((s) => {
        const l = s.layouts.find((x) => x.id === s.activeLayoutId) ?? s.layouts[0];
        const sec = l.sections.find((x) => x.id === l.activeSectionId) ?? l.sections[0];
        return sec.tabs;
    });
    const activeTabId = useDashboardStore((s) => {
        const l = s.layouts.find((x) => x.id === s.activeLayoutId) ?? s.layouts[0];
        const sec = l.sections.find((x) => x.id === l.activeSectionId) ?? l.sections[0];
        return sec.activeTabId;
    });
    const { addTab, setActiveTab, renameTab, removeTab, setTabSlug, updateTab, reorderTabs, moveTabToSection } =
        useStoreWithEqualityFn(
            useDashboardStore,
            (s) => ({
                addTab: s.addTab,
                setActiveTab: s.setActiveTab,
                renameTab: s.renameTab,
                removeTab: s.removeTab,
                setTabSlug: s.setTabSlug,
                updateTab: s.updateTab,
                reorderTabs: s.reorderTabs,
                moveTabToSection: s.moveTabToSection,
            }),
            shallow,
        );
    const linkTabToSection = useDashboardStore((s) => s.linkTabToSection);
    const setActiveLayoutAndTab = useDashboardStore((s) => s.setActiveLayoutAndTab);

    // Current layout/section of the edited tabs — used to flag the tab's own section
    // in the move/copy target list and to build a fully-qualified label per section.
    const currentLayoutId = useDashboardStore(
        (s) => (s.layouts.find((x) => x.id === s.activeLayoutId) ?? s.layouts[0]).id,
    );
    const currentSectionId = useDashboardStore((s) => {
        const l = s.layouts.find((x) => x.id === s.activeLayoutId) ?? s.layouts[0];
        return (l.sections.find((x) => x.id === l.activeSectionId) ?? l.sections[0]).id;
    });
    const multiLayout = useDashboardStore((s) => s.layouts.length > 1);
    const sectionTargets = useStoreWithEqualityFn(
        useDashboardStore,
        (s) =>
            s.layouts.flatMap((l) =>
                l.sections.map((sec) => ({
                    layoutId: l.id,
                    layoutName: l.name,
                    sectionId: sec.id,
                    sectionName: sec.name,
                })),
            ),
        (a, b) =>
            a.length === b.length &&
            a.every(
                (x, i) =>
                    x.layoutId === b[i].layoutId &&
                    x.sectionId === b[i].sectionId &&
                    x.layoutName === b[i].layoutName &&
                    x.sectionName === b[i].sectionName,
            ),
    );

    // Tabs another section can show as a linked tab (#896): every original outside
    // the current section. Serialised so the selector only re-renders on a real change.
    const linkSourcesKey = useDashboardStore((s) =>
        JSON.stringify(
            s.layouts.flatMap((l) =>
                l.sections
                    .filter((sec) => sec.id !== currentSectionId)
                    .map((sec) => ({
                        label: l.sections.length > 1 ? `${l.name} › ${sec.name}` : l.name,
                        layoutId: l.id,
                        sectionId: sec.id,
                        tabs: sec.tabs.filter((tb) => !tb.link).map((tb) => ({ id: tb.id, name: tb.name })),
                    }))
                    .filter((g) => g.tabs.length > 0),
            ),
        ),
    );
    const linkSources = useMemo(() => JSON.parse(linkSourcesKey) as LinkSourceGroup[], [linkSourcesKey]);
    const pullLinkedTab = (value: string) => {
        const [sectionId, tabId] = value.split('::');
        const grp = linkSources.find((g) => g.sectionId === sectionId);
        if (!grp || !tabId) return;
        linkTabToSection(tabId, grp.layoutId, sectionId, currentLayoutId, currentSectionId);
    };

    const [addMenuOpen, setAddMenuOpen] = useState(false);
    const [renamingId, setRenamingId] = useState<string | null>(null);
    const [renamingValue, setRenamingValue] = useState('');
    const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
    const [settingsTabId, setSettingsTabId] = useState<string | null>(null);
    const [panelPos, setPanelPos] = useState<{ top: number; left: number }>({ top: 0, left: 0 });
    const [conditionsOpen, setConditionsOpen] = useState(false);
    const [tabBadgesOpen, setTabBadgesOpen] = useState(false);
    const [iconPickerTabId, setIconPickerTabId] = useState<string | null>(null);
    const [showTabExport, setShowTabExport] = useState(false);
    // Encodes the chosen move/copy target as `${layoutId}::${sectionId}` ('' = none).
    const [moveTarget, setMoveTarget] = useState('');
    const settingsBtnRefs = useRef<Map<string, HTMLButtonElement>>(new Map());
    const [tabDragIdx, setTabDragIdx] = useState<number | null>(null);
    const [tabDragOverIdx, setTabDragOverIdx] = useState<number | null>(null);

    const commitRenameWithSlug = (tabId: string, newName: string) => {
        const tab = tabs.find((t) => t.id === tabId);
        if (tab) {
            const currentSlug = tab.slug ?? tab.id;
            if (currentSlug === slugify(tab.name)) {
                updateTab(tabId, { name: newName, slug: slugify(newName) });
            } else {
                renameTab(tabId, newName);
            }
        }
        setRenamingId(null);
    };

    const openTabSettings = (tabId: string) => {
        const btn = settingsBtnRefs.current.get(tabId);
        if (!btn) return;
        const rect = btn.getBoundingClientRect();
        const panelW = 256;
        const left = Math.min(rect.left, window.innerWidth - panelW - 12);
        setPanelPos({ top: rect.bottom + 6, left: Math.max(8, left) });
        setSettingsTabId((prev) => {
            if (prev !== tabId) {
                setConditionsOpen(false);
                setTabBadgesOpen(false);
                setMoveTarget('');
            }
            return prev === tabId ? null : tabId;
        });
    };

    const settingsTab = tabs.find((t) => t.id === settingsTabId);
    // A tab in a restricted section (#1091): without a rule of its own it follows the section.
    const sectionRestricted = useDashboardStore((s) =>
        hasAccessRule(s.layouts.flatMap((l) => l.sections).find((sec) => sec.id === currentSectionId)),
    );
    // Linked tab (#896): the original the open panel's tab shows, resp. the links
    // that show the open panel's tab elsewhere.
    const settingsLinkSrc = useStoreWithEqualityFn(
        useDashboardStore,
        (s) => (settingsTab?.link ? linkTarget(s.layouts, settingsTab.link) : null),
        shallow,
    );
    const linkedFrom = useStoreWithEqualityFn(
        useDashboardStore,
        (s) =>
            settingsTabId && !settingsTab?.link
                ? linksTo(s.layouts, currentSectionId, settingsTabId).map((x) => linkSourceLabel(x))
                : [],
        shallow,
    );
    /** Vault key of the tab whose settings panel is open (see lib/security/dashboardVault). */
    const tabVaultKey = `tab:${currentSectionId}:${settingsTabId ?? ''}`;
    /**
     * Protected server-side. KEEP_PIN means the editor pulled this view's content
     * out of the vault; `pinProtected` is the redacted stub the adapter serves —
     * which is what the panel sees right after a save, before (or without) that
     * pull. Both count, so the PIN settings never vanish just because the vault
     * read is late or failed.
     */
    const tabPinStored = settingsTab?.pin === KEEP_PIN || settingsTab?.pinProtected === true;
    const tabHasPin = !!settingsTab?.pin || tabPinStored;

    const currentTargetKey = `${currentLayoutId}::${currentSectionId}`;
    const runTabMove = (mode: 'move' | 'copy') => {
        if (!settingsTabId || !moveTarget) return;
        if (mode === 'move' && moveTarget === currentTargetKey) return;
        const [layoutId, sectionId] = moveTarget.split('::');
        moveTabToSection(settingsTabId, currentLayoutId, currentSectionId, layoutId, sectionId, mode);
        setSettingsTabId(null);
    };
    // Group the flat target list by layout so the dropdown can use <optgroup>.
    const targetsByLayout = sectionTargets.reduce<
        { layoutId: string; layoutName: string; sections: { sectionId: string; sectionName: string }[] }[]
    >((acc, tgt) => {
        let grp = acc.find((g) => g.layoutId === tgt.layoutId);
        if (!grp) {
            grp = { layoutId: tgt.layoutId, layoutName: tgt.layoutName, sections: [] };
            acc.push(grp);
        }
        grp.sections.push({ sectionId: tgt.sectionId, sectionName: tgt.sectionName });
        return acc;
    }, []);

    // Re-clamp left against the panel's *current* width so expanding the conditions
    // (256 → 600px, or whatever the user dragged it to) on a far-right tab cannot push
    // the rules off the right edge.
    const tabPanel = usePanelWidth('admin-tab', conditionsOpen || tabBadgesOpen ? 600 : 256);
    const panelWidth = tabPanel.width;
    const panelLeft = Math.max(
        8,
        Math.min(
            panelPos.left,
            (typeof window !== 'undefined' ? window.innerWidth : panelPos.left + panelWidth) - panelWidth - 12,
        ),
    );

    return (
        <>
            <div
                className="flex items-center gap-2 px-6 py-2 shrink-0 flex-wrap"
                style={{ background: 'var(--app-bg)', borderBottom: '1px solid var(--app-border)' }}
            >
                {tabs.map((tab, idx) => {
                    const isActive = tab.id === activeTabId;
                    const isDragTarget = tabDragOverIdx === idx && tabDragIdx !== null && tabDragIdx !== idx;
                    return (
                        <div
                            key={tab.id}
                            className="flex items-center gap-1"
                            style={isDragTarget ? { boxShadow: '-2px 0 0 0 var(--accent)' } : undefined}
                            onDragOver={(e) => {
                                e.preventDefault();
                                setTabDragOverIdx(idx);
                            }}
                            onDragEnter={(e) => {
                                e.preventDefault();
                                setTabDragOverIdx(idx);
                            }}
                            onDragLeave={() => setTabDragOverIdx(null)}
                            onDrop={(e) => {
                                e.preventDefault();
                                e.stopPropagation();
                                if (tabDragIdx !== null && tabDragIdx !== idx) reorderTabs(tabDragIdx, idx);
                                setTabDragIdx(null);
                                setTabDragOverIdx(null);
                            }}
                        >
                            {renamingId === tab.id ? (
                                <div className="flex items-center gap-1">
                                    <input
                                        autoFocus
                                        value={renamingValue}
                                        onChange={(e) => setRenamingValue(e.target.value)}
                                        onKeyDown={(e) => {
                                            if (e.key === 'Enter') commitRenameWithSlug(tab.id, renamingValue);
                                            if (e.key === 'Escape') setRenamingId(null);
                                        }}
                                        className="text-xs rounded px-2 py-1 w-28 focus:outline-none"
                                        style={{
                                            background: 'var(--app-surface)',
                                            color: 'var(--text-primary)',
                                            border: '1px solid var(--accent)',
                                        }}
                                    />
                                    <button
                                        onClick={() => commitRenameWithSlug(tab.id, renamingValue)}
                                        className="p-1 rounded hover:opacity-70"
                                        style={{ color: 'var(--accent-green)' }}
                                    >
                                        <Check size={13} />
                                    </button>
                                </div>
                            ) : (
                                <div className="flex flex-col gap-0.5">
                                    <div
                                        className="aura-tab-manage-row flex items-center gap-1 rounded-lg px-2 py-1"
                                        style={{
                                            background: isActive ? 'var(--accent)22' : 'var(--app-surface)',
                                            border: `1px solid ${isActive ? 'var(--accent)' : 'var(--app-border)'}`,
                                            opacity: tabDragIdx === idx ? 0.4 : tab.disabled ? 0.45 : 1,
                                        }}
                                    >
                                        <span
                                            draggable
                                            onDragStart={(e) => {
                                                e.stopPropagation();
                                                setTabDragIdx(idx);
                                                e.dataTransfer.effectAllowed = 'move';
                                                e.dataTransfer.setData('text/plain', String(idx));
                                            }}
                                            onDragEnd={() => {
                                                setTabDragIdx(null);
                                                setTabDragOverIdx(null);
                                            }}
                                            onClick={(e) => e.stopPropagation()}
                                            style={{
                                                cursor: 'grab',
                                                color: 'var(--text-secondary)',
                                                display: 'flex',
                                                alignItems: 'center',
                                            }}
                                        >
                                            <GripVertical size={11} />
                                        </span>
                                        {tab.icon &&
                                            (() => {
                                                const TabIcon = getWidgetIcon(tab.icon, null as never);
                                                return (
                                                    <TabIcon
                                                        size={11}
                                                        style={{
                                                            color: isActive ? 'var(--accent)' : 'var(--text-secondary)',
                                                            flexShrink: 0,
                                                        }}
                                                    />
                                                );
                                            })()}
                                        <button
                                            onClick={() => setActiveTab(tab.id)}
                                            className="text-xs font-medium"
                                            style={{ color: isActive ? 'var(--accent)' : 'var(--text-secondary)' }}
                                        >
                                            {tab.name}
                                        </button>
                                        {tab.link && (
                                            <span
                                                title={t('tabBar.linkedBadge')}
                                                data-aura-tab-linked=""
                                                style={{ display: 'flex', alignItems: 'center', flexShrink: 0 }}
                                            >
                                                <Link2 size={11} style={{ color: 'var(--text-secondary)' }} />
                                            </span>
                                        )}
                                        {tab.hidden && !tab.disabled && (
                                            <span
                                                title={t('editor.tabMgmt.hidden')}
                                                style={{ display: 'flex', alignItems: 'center', flexShrink: 0 }}
                                            >
                                                <EyeOff
                                                    size={11}
                                                    style={{ color: 'var(--text-secondary)', opacity: 0.7 }}
                                                />
                                            </span>
                                        )}
                                        <button
                                            ref={(el) => {
                                                if (el) settingsBtnRefs.current.set(tab.id, el);
                                                else settingsBtnRefs.current.delete(tab.id);
                                            }}
                                            onClick={() => openTabSettings(tab.id)}
                                            className="p-0.5 rounded hover:opacity-70"
                                            style={{
                                                color:
                                                    settingsTabId === tab.id
                                                        ? 'var(--accent)'
                                                        : 'var(--text-secondary)',
                                            }}
                                        >
                                            <Settings size={11} />
                                        </button>
                                        <button
                                            onClick={() => {
                                                setRenamingId(tab.id);
                                                setRenamingValue(tab.name);
                                            }}
                                            className="p-0.5 rounded hover:opacity-70"
                                            style={{ color: 'var(--text-secondary)' }}
                                        >
                                            <Edit3 size={11} />
                                        </button>
                                        {tabs.length > 1 &&
                                            (confirmDeleteId === tab.id ? (
                                                <>
                                                    <button
                                                        onClick={() => setConfirmDeleteId(null)}
                                                        className="p-0.5 rounded hover:opacity-70"
                                                        style={{ color: 'var(--text-secondary)' }}
                                                    >
                                                        <X size={11} />
                                                    </button>
                                                    <button
                                                        onClick={() => {
                                                            removeTab(tab.id);
                                                            setConfirmDeleteId(null);
                                                        }}
                                                        className="p-0.5 rounded hover:opacity-70"
                                                        style={{ color: 'var(--accent-red)' }}
                                                    >
                                                        <Check size={11} />
                                                    </button>
                                                </>
                                            ) : (
                                                <button
                                                    onClick={() => setConfirmDeleteId(tab.id)}
                                                    className="p-0.5 rounded hover:opacity-70"
                                                    style={{ color: 'var(--accent-red)' }}
                                                >
                                                    <Trash2 size={11} />
                                                </button>
                                            ))}
                                    </div>
                                </div>
                            )}
                        </div>
                    );
                })}
                <div className="relative">
                    <button
                        onClick={() => setAddMenuOpen((o) => !o)}
                        data-aura-tab-add=""
                        className="flex items-center gap-1 px-2 py-1 rounded-lg text-xs hover:opacity-80"
                        style={{
                            background: 'var(--app-surface)',
                            color: 'var(--text-secondary)',
                            border: `1px solid ${addMenuOpen ? 'var(--accent)' : 'var(--app-border)'}`,
                        }}
                    >
                        <Plus size={12} /> {t('tabBar.addTabShort')}
                    </button>
                    {addMenuOpen && (
                        <>
                            <div className="fixed inset-0 z-[998]" onClick={() => setAddMenuOpen(false)} />
                            <div
                                className="absolute left-0 top-full mt-1 z-[999] w-64 rounded-xl p-1.5 space-y-1 shadow-2xl"
                                data-aura-tab-add-menu=""
                                style={{
                                    background: 'var(--app-surface)',
                                    border: '1px solid var(--app-border)',
                                }}
                            >
                                <button
                                    onClick={() => {
                                        addTab(`Tab ${tabs.length + 1}`);
                                        setAddMenuOpen(false);
                                    }}
                                    data-aura-tab-add-new=""
                                    className="flex items-center gap-2 w-full px-2 py-1.5 rounded-lg text-xs text-left hover:opacity-80"
                                    style={{ color: 'var(--text-primary)' }}
                                >
                                    <Plus size={12} style={{ color: 'var(--text-secondary)' }} />
                                    {t('tabBar.addNew')}
                                </button>
                                {/* Linked tab (#896): an existing tab from elsewhere, shown here. */}
                                <div
                                    className="rounded-lg px-2 py-1.5"
                                    title={t('tabBar.linkAddHint')}
                                    style={{
                                        background: 'var(--app-bg)',
                                        opacity: linkSources.length ? undefined : 0.5,
                                    }}
                                >
                                    <div
                                        className="flex items-center gap-2 text-xs mb-1"
                                        style={{ color: 'var(--text-primary)' }}
                                    >
                                        <Link2 size={12} style={{ color: 'var(--text-secondary)' }} />
                                        {t('tabBar.linkAdd')}
                                    </div>
                                    <select
                                        value=""
                                        disabled={!linkSources.length}
                                        onChange={(e) => {
                                            pullLinkedTab(e.target.value);
                                            setAddMenuOpen(false);
                                        }}
                                        data-aura-tab-link-add=""
                                        className="w-full h-7 text-xs rounded-lg px-1.5 focus:outline-none cursor-pointer"
                                        style={{
                                            background: 'var(--app-surface)',
                                            color: 'var(--text-primary)',
                                            border: '1px solid var(--app-border)',
                                        }}
                                    >
                                        <option value="">{t('tabBar.linkPick')}</option>
                                        <LinkSourceOptions groups={linkSources} />
                                    </select>
                                </div>
                            </div>
                        </>
                    )}
                </div>
            </div>

            {settingsTabId &&
                settingsTab &&
                createPortal(
                    <>
                        <div className="fixed inset-0 z-[998]" onClick={() => setSettingsTabId(null)} />
                        <ResizablePopover
                            className="p-3 space-y-2.5"
                            width={panelWidth}
                            onResize={tabPanel.setWidth}
                            onReset={tabPanel.resetWidth}
                            pinnedRight={panelLeft < panelPos.left}
                            style={{
                                top: panelPos.top,
                                left: panelLeft,
                                maxHeight: `calc(100vh - ${panelPos.top + 12}px)`,
                                background: 'var(--app-surface)',
                                border: '1px solid var(--app-border)',
                                color: 'var(--text-primary)',
                                boxShadow: '0 25px 50px -12px rgba(0,0,0,0.25)',
                            }}
                        >
                            <div className="flex items-center gap-1">
                                <span className="flex-1 text-xs font-semibold" style={{ color: 'var(--text-primary)' }}>
                                    {t('editor.tabMgmt.settings')}
                                </span>
                                <button
                                    onClick={() => setShowTabExport(true)}
                                    title={t('tabBar.exportTab')}
                                    aria-label={t('tabBar.exportTab')}
                                    className="w-6 h-6 flex items-center justify-center rounded hover:opacity-70"
                                    style={{ color: 'var(--text-secondary)' }}
                                >
                                    <Download size={12} />
                                </button>
                                <button
                                    onClick={() => setSettingsTabId(null)}
                                    className="w-6 h-6 flex items-center justify-center rounded hover:opacity-70"
                                >
                                    <X size={12} style={{ color: 'var(--text-secondary)' }} />
                                </button>
                            </div>

                            {/* ── Icon + name, address ────────────────────────────────────── */}
                            <div className="space-y-1.5">
                                <div className="flex items-center gap-1.5">
                                    <button
                                        onClick={() => setIconPickerTabId(settingsTabId)}
                                        title={settingsTab.icon ?? t('editor.tabMgmt.selectIcon')}
                                        aria-label={t('editor.tabMgmt.icon')}
                                        className="relative shrink-0 w-8 h-8 flex items-center justify-center rounded-lg hover:opacity-80 group"
                                        style={{ background: 'var(--app-bg)', border: '1px solid var(--app-border)' }}
                                    >
                                        {settingsTab.icon ? (
                                            <AuraIcon
                                                icon={settingsTab.icon}
                                                width={15}
                                                height={15}
                                                style={{ color: 'var(--accent)' }}
                                            />
                                        ) : (
                                            <span
                                                className="w-3.5 h-3.5 rounded-sm"
                                                style={{ border: '1px dashed var(--text-secondary)' }}
                                            />
                                        )}
                                        {settingsTab.icon && (
                                            <span
                                                role="button"
                                                onClick={(e) => {
                                                    e.stopPropagation();
                                                    updateTab(settingsTabId, { icon: undefined });
                                                }}
                                                title={t('editor.tabMgmt.remove')}
                                                className="absolute -top-1.5 -right-1.5 w-3.5 h-3.5 hidden group-hover:flex items-center justify-center rounded-full"
                                                style={{
                                                    background: 'var(--app-surface)',
                                                    border: '1px solid var(--app-border)',
                                                    color: 'var(--text-secondary)',
                                                }}
                                            >
                                                <X size={8} />
                                            </span>
                                        )}
                                    </button>
                                    <input
                                        type="text"
                                        value={settingsTab.name}
                                        aria-label={t('editor.tabMgmt.name')}
                                        placeholder={t('editor.tabMgmt.name')}
                                        onChange={(e) => {
                                            const newName = e.target.value;
                                            const currentSlug = settingsTab.slug ?? settingsTab.id;
                                            if (currentSlug === slugify(settingsTab.name)) {
                                                updateTab(settingsTabId, { name: newName, slug: slugify(newName) });
                                            } else {
                                                updateTab(settingsTabId, { name: newName });
                                            }
                                        }}
                                        className="flex-1 min-w-0 h-8 text-xs rounded-lg px-2.5 focus:outline-none"
                                        style={{
                                            background: 'var(--app-bg)',
                                            color: 'var(--text-primary)',
                                            border: '1px solid var(--app-border)',
                                        }}
                                    />
                                </div>
                                <div
                                    className="flex items-center gap-1 h-7 rounded-lg px-2.5"
                                    title={t('editor.tabMgmt.slug')}
                                    style={{
                                        background: 'var(--app-bg)',
                                        border: '1px solid var(--app-border)',
                                    }}
                                >
                                    <span
                                        className="text-[11px] font-mono shrink-0"
                                        style={{ color: 'var(--text-secondary)' }}
                                    >
                                        /tab/
                                    </span>
                                    <input
                                        type="text"
                                        value={settingsTab.slug ?? settingsTab.id}
                                        aria-label={t('editor.tabMgmt.slug')}
                                        onChange={(e) => {
                                            const val = e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, '');
                                            if (val) setTabSlug(settingsTabId, val);
                                        }}
                                        className="flex-1 min-w-0 text-[11px] font-mono bg-transparent focus:outline-none"
                                        style={{
                                            color: 'var(--text-primary)',
                                        }}
                                    />
                                </div>
                            </div>

                            {/* ── Switches ────────────────────────────────────────────────── */}
                            <div className="space-y-1">
                                <TabSwitch
                                    label={t('editor.tabMgmt.hideLabel')}
                                    on={!!settingsTab.hideLabel}
                                    onToggle={() => updateTab(settingsTabId, { hideLabel: !settingsTab.hideLabel })}
                                />
                                <TabSwitch
                                    label={t('editor.tabMgmt.hidden')}
                                    on={!!settingsTab.hidden}
                                    onToggle={() => updateTab(settingsTabId, { hidden: !settingsTab.hidden })}
                                />
                                <TabSwitch
                                    label={t('editor.tabMgmt.idleReturnExempt')}
                                    on={!!settingsTab.idleReturnExempt}
                                    onToggle={() =>
                                        updateTab(settingsTabId, {
                                            idleReturnExempt: !settingsTab.idleReturnExempt,
                                        })
                                    }
                                />
                                <TabSwitch
                                    label={t('editor.tabMgmt.disabled')}
                                    on={!!settingsTab.disabled}
                                    onToggle={() => {
                                        const nonDisabledCount = tabs.filter((t) => !t.disabled).length;
                                        if (!settingsTab.disabled && nonDisabledCount <= 1) return;
                                        updateTab(settingsTabId, { disabled: !settingsTab.disabled });
                                    }}
                                />
                            </div>
                            {/* Grid of this tab: the section's, filling the window, or fixed (#1147) */}
                            <label className="flex items-center gap-2" title={t('editor.tabMgmt.gridFillHint')}>
                                <span className="flex-1 min-w-0 text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                                    {t('editor.tabMgmt.gridFill')}
                                </span>
                                <select
                                    value={
                                        settingsTab.gridFill === undefined ? '' : settingsTab.gridFill ? 'on' : 'off'
                                    }
                                    onChange={(e) =>
                                        updateTab(settingsTabId, {
                                            gridFill: e.target.value === '' ? undefined : e.target.value === 'on',
                                        })
                                    }
                                    data-aura-tab-grid-fill=""
                                    className="shrink-0 h-7 text-xs rounded-lg px-2 focus:outline-none cursor-pointer"
                                    style={{
                                        background: 'var(--app-bg)',
                                        color: 'var(--text-primary)',
                                        border: '1px solid var(--app-border)',
                                    }}
                                >
                                    <option value="">
                                        {t(
                                            settingsTab.link
                                                ? 'editor.tabMgmt.gridFillLinked'
                                                : 'editor.tabMgmt.gridFillInherit',
                                        )}
                                    </option>
                                    <option value="on">{t('editor.tabMgmt.gridFillOn')}</option>
                                    <option value="off">{t('editor.tabMgmt.gridFillOff')}</option>
                                </select>
                            </label>
                            <div className="flex items-center gap-2">
                                <span className="text-[11px] shrink-0" style={{ color: 'var(--text-secondary)' }}>
                                    {t('bgImage.label')}
                                </span>
                                <div className="flex-1 min-w-0">
                                    <BackgroundImageButton
                                        value={settingsTab.backgroundImage}
                                        onChange={(v) => updateTab(settingsTabId, { backgroundImage: v })}
                                        title={t('bgImage.tabTitle')}
                                        inheritLabel={t('bgImage.inheritSection')}
                                    />
                                </div>
                            </div>

                            {/* ── Linked tab (#896) ───────────────────────────────────────── */}
                            {settingsLinkSrc && (
                                <div
                                    className="flex items-center gap-1.5 rounded-lg px-2 py-1.5"
                                    style={{ background: 'var(--app-bg)', border: '1px solid var(--app-border)' }}
                                    title={t('tabBar.linkedPin')}
                                    data-aura-tab-link-info=""
                                >
                                    <Link2 size={12} className="shrink-0" style={{ color: 'var(--text-secondary)' }} />
                                    <div className="flex-1 min-w-0">
                                        <p
                                            className="text-[10px] leading-tight"
                                            style={{ color: 'var(--text-secondary)' }}
                                        >
                                            {t('tabBar.linkedTo')}
                                        </p>
                                        <select
                                            value={
                                                settingsLinkSrc.label
                                                    ? `${settingsLinkSrc.sectionId}::${settingsLinkSrc.tabId}`
                                                    : ''
                                            }
                                            onChange={(e) => {
                                                const [sectionId, tabId] = e.target.value.split('::');
                                                if (tabId) updateTab(settingsTabId, { link: { sectionId, tabId } });
                                            }}
                                            data-aura-tab-link-source=""
                                            className="w-full text-xs bg-transparent truncate focus:outline-none cursor-pointer"
                                            style={{
                                                color: settingsLinkSrc.label
                                                    ? 'var(--text-primary)'
                                                    : 'var(--accent-red, #ef4444)',
                                            }}
                                        >
                                            {!settingsLinkSrc.label && (
                                                <option value="">{t('tabBar.linkedMissing')}</option>
                                            )}
                                            <LinkSourceOptions groups={linkSources} />
                                        </select>
                                    </div>
                                    {settingsLinkSrc.label && (
                                        <button
                                            onClick={() => {
                                                setSettingsTabId(null);
                                                setActiveLayoutAndTab(
                                                    settingsLinkSrc.layoutId,
                                                    settingsLinkSrc.tabId,
                                                    settingsLinkSrc.sectionId,
                                                );
                                            }}
                                            title={t('tabBar.linkedEditOriginal')}
                                            aria-label={t('tabBar.linkedEditOriginal')}
                                            className="shrink-0 w-6 h-6 flex items-center justify-center rounded hover:opacity-70"
                                            style={{ color: 'var(--accent)' }}
                                        >
                                            <ExternalLink size={12} />
                                        </button>
                                    )}
                                </div>
                            )}
                            {linkedFrom.length > 0 && (
                                <div
                                    className="flex items-start gap-1.5 text-[11px]"
                                    style={{ color: 'var(--text-secondary)' }}
                                    data-aura-tab-linked-from=""
                                >
                                    <Link2 size={11} className="shrink-0 mt-0.5" />
                                    <span>
                                        {t('tabBar.linkedFrom')}:{' '}
                                        <span style={{ color: 'var(--text-primary)' }}>{linkedFrom.join(', ')}</span>
                                    </span>
                                </div>
                            )}

                            <VisibilityField
                                className="border-t pt-2"
                                rule={settingsTab.access}
                                onChange={(access) => updateTab(settingsTabId, { access })}
                                emptyLabel={sectionRestricted ? t('access.vis.inSection') : undefined}
                            />

                            {/* ── PIN gate ────────────────────────────────────────────────── */}
                            {!settingsTab.link && (
                                <OffInIobroker note={t('pin.offInIobroker')}>
                                    <div className="border-t pt-2" style={{ borderColor: 'var(--app-border)' }}>
                                        <label
                                            className="text-[11px] block mb-1"
                                            style={{ color: 'var(--text-secondary)' }}
                                            title={tabHasPin ? undefined : t('pin.hint')}
                                        >
                                            {t('pin.field')}
                                        </label>
                                        <PinCodeSelect
                                            node={settingsTab}
                                            onChange={(patch) => updateTab(settingsTabId, patch)}
                                        />
                                        {tabHasPin ? (
                                            <div className="flex items-center justify-between mt-2">
                                                <div>
                                                    <p
                                                        className="text-[11px] font-medium"
                                                        style={{ color: 'var(--text-primary)' }}
                                                    >
                                                        {t('pin.keepUnlocked')}
                                                    </p>
                                                    <p
                                                        className="text-[9px] mt-0.5"
                                                        style={{ color: 'var(--text-secondary)' }}
                                                    >
                                                        {t('pin.keepUnlockedHint')}
                                                    </p>
                                                </div>
                                                <button
                                                    onClick={() =>
                                                        updateTab(settingsTabId, {
                                                            pinRelock:
                                                                settingsTab.pinRelock === 'session'
                                                                    ? undefined
                                                                    : 'session',
                                                        })
                                                    }
                                                    className="relative w-9 h-5 rounded-full transition-colors shrink-0"
                                                    style={{
                                                        background:
                                                            settingsTab.pinRelock === 'session'
                                                                ? 'var(--accent)'
                                                                : 'var(--app-border)',
                                                    }}
                                                >
                                                    <span
                                                        className="absolute top-0.5 w-4 h-4 bg-white rounded-full shadow transition-transform"
                                                        style={{
                                                            left: settingsTab.pinRelock === 'session' ? '18px' : '2px',
                                                        }}
                                                    />
                                                </button>
                                            </div>
                                        ) : null}
                                        {tabHasPin && (
                                            <PinSwitch
                                                className="aura-pin-showlock"
                                                label={t('pin.showLock')}
                                                hint={t('pin.showLockHint')}
                                                on={settingsTab.pinHideLock !== true}
                                                onToggle={() =>
                                                    updateTab(settingsTabId, {
                                                        pinHideLock: settingsTab.pinHideLock ? undefined : true,
                                                    })
                                                }
                                            />
                                        )}
                                        {tabHasPin && (
                                            <PinSwitch
                                                className="aura-pin-showmarkers"
                                                label={t('pin.showMarkers')}
                                                hint={t('pin.showMarkersHint')}
                                                on={settingsTab.pinShowMarkers === true}
                                                onToggle={() =>
                                                    updateTab(settingsTabId, {
                                                        pinShowMarkers: settingsTab.pinShowMarkers ? undefined : true,
                                                    })
                                                }
                                            />
                                        )}
                                        {tabHasPin && <McpReleaseToggle vaultKey={tabVaultKey} />}
                                        {tabHasPin && (
                                            <PinRemoveButton
                                                vaultKey={tabVaultKey}
                                                stored={tabPinStored}
                                                onRemove={() =>
                                                    updateTab(settingsTabId, {
                                                        pin: undefined,
                                                        pinRelock: undefined,
                                                        pinHideLock: undefined,
                                                        pinShowMarkers: undefined,
                                                        pinProtected: undefined,
                                                        pinLength: undefined,
                                                        pinFrom: undefined,
                                                        pinCode: undefined,
                                                    })
                                                }
                                            />
                                        )}
                                    </div>
                                </OffInIobroker>
                            )}

                            {/* ── Move / copy tab to another section ───────────────── */}
                            <div className="border-t pt-2 space-y-1.5" style={{ borderColor: 'var(--app-border)' }}>
                                <div
                                    className="flex items-center gap-1.5 text-[11px]"
                                    style={{ color: 'var(--text-secondary)' }}
                                >
                                    <FolderInput size={11} />
                                    {t('tabBar.moveTitle')}
                                </div>
                                <div className="flex items-center gap-1">
                                    <select
                                        value={moveTarget}
                                        onChange={(e) => setMoveTarget(e.target.value)}
                                        className="flex-1 min-w-0 h-7 text-xs rounded-lg px-1.5 focus:outline-none"
                                        style={{
                                            background: 'var(--app-bg)',
                                            color: 'var(--text-primary)',
                                            border: '1px solid var(--app-border)',
                                        }}
                                    >
                                        <option value="">{t('tabBar.moveTargetPlaceholder')}</option>
                                        {targetsByLayout.map((grp) => {
                                            const opts = grp.sections.map((sec) => {
                                                const key = `${grp.layoutId}::${sec.sectionId}`;
                                                const label =
                                                    key === currentTargetKey
                                                        ? `${sec.sectionName} (${t('tabBar.moveCurrentSuffix')})`
                                                        : sec.sectionName;
                                                return (
                                                    <option key={key} value={key}>
                                                        {label}
                                                    </option>
                                                );
                                            });
                                            return multiLayout ? (
                                                <optgroup key={grp.layoutId} label={grp.layoutName}>
                                                    {opts}
                                                </optgroup>
                                            ) : (
                                                <Fragment key={grp.layoutId}>{opts}</Fragment>
                                            );
                                        })}
                                    </select>
                                    <TabTargetButton
                                        icon={<FolderInput size={12} />}
                                        label={t('tabBar.move')}
                                        onClick={() => runTabMove('move')}
                                        disabled={!moveTarget || moveTarget === currentTargetKey}
                                    />
                                    <TabTargetButton
                                        icon={<Copy size={12} />}
                                        label={t('tabBar.copy')}
                                        onClick={() => runTabMove('copy')}
                                        disabled={!moveTarget}
                                    />
                                </div>
                            </div>

                            {/* ── Conditions section (highlighted, like widget Darstellung) ── */}
                            <div
                                className="rounded-lg px-2.5 py-1.5"
                                style={{
                                    background: 'color-mix(in srgb, var(--accent-yellow, #eab308) 7%, var(--app-bg))',
                                    border: '1px solid color-mix(in srgb, var(--accent-yellow, #eab308) 26%, var(--app-border))',
                                }}
                            >
                                <button
                                    className="flex items-center gap-1.5 w-full text-left hover:opacity-80"
                                    onClick={() => setConditionsOpen((o) => !o)}
                                >
                                    <span style={{ color: 'var(--text-secondary)' }}>
                                        {conditionsOpen ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
                                    </span>
                                    <span
                                        className="text-[11px] font-medium"
                                        style={{ color: 'var(--text-secondary)' }}
                                    >
                                        {t('editor.tabMgmt.conditions')}
                                        {(settingsTab.conditions?.length ?? 0) > 0 && (
                                            <span
                                                className="ml-1.5 px-1 rounded-full text-[9px]"
                                                style={{ background: 'var(--accent)22', color: 'var(--accent)' }}
                                            >
                                                {settingsTab.conditions!.length}
                                            </span>
                                        )}
                                    </span>
                                </button>

                                {conditionsOpen && (
                                    <div className="mt-2">
                                        <ConditionEditor
                                            conditions={settingsTab.conditions ?? []}
                                            onChange={(next) => updateTab(settingsTabId, { conditions: next })}
                                            context="tab"
                                            style={{ width: '100%', padding: 0 }}
                                        />
                                    </div>
                                )}
                            </div>

                            {/* ── Badges section ──────────────────────────────────────────── */}
                            <div
                                className="rounded-lg px-2.5 py-1.5"
                                style={{
                                    background: 'color-mix(in srgb, #6366f1 7%, var(--app-bg))',
                                    border: '1px solid color-mix(in srgb, #6366f1 26%, var(--app-border))',
                                }}
                            >
                                <button
                                    className="flex items-center gap-1.5 w-full text-left hover:opacity-80"
                                    onClick={() => setTabBadgesOpen((o) => !o)}
                                >
                                    <span style={{ color: 'var(--text-secondary)' }}>
                                        {tabBadgesOpen ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
                                    </span>
                                    <span
                                        className="text-[11px] font-medium"
                                        style={{ color: 'var(--text-secondary)' }}
                                    >
                                        {t('tabBar.badges')}
                                        {(settingsTab.badges?.length ?? 0) > 0 && (
                                            <span
                                                className="ml-1.5 px-1 rounded-full text-[9px]"
                                                style={{ background: 'var(--accent)22', color: 'var(--accent)' }}
                                            >
                                                {settingsTab.badges!.length}
                                            </span>
                                        )}
                                    </span>
                                </button>

                                {tabBadgesOpen && (
                                    <div className="mt-2 space-y-2">
                                        <BadgeEditor
                                            badges={settingsTab.badges ?? []}
                                            onChange={(next) => updateTab(settingsTabId, { badges: next })}
                                            style={{ width: '100%', padding: 0 }}
                                        />
                                        <BadgeAggregateFields
                                            value={settingsTab.badgeAggregate}
                                            onChange={(next) => updateTab(settingsTabId, { badgeAggregate: next })}
                                            labelKey="badge.tabAggregate"
                                            hintKey="badge.tabAggregateHint"
                                        />
                                    </div>
                                )}
                            </div>
                        </ResizablePopover>
                    </>,
                    portalTarget,
                )}
            {showTabExport && settingsTab && (
                <ExportAnonymizeDialog
                    onExport={(anon) => exportTab(settingsTab, anon)}
                    onClose={() => setShowTabExport(false)}
                />
            )}
            {iconPickerTabId && (
                <IconPickerModal
                    current={tabs.find((t) => t.id === iconPickerTabId)?.icon ?? ''}
                    onSelect={(name) => {
                        updateTab(iconPickerTabId, { icon: name || undefined });
                        setIconPickerTabId(null);
                    }}
                    onClose={() => setIconPickerTabId(null)}
                />
            )}
        </>
    );
});

/**
 * One labelled switch inside a PIN panel. The PIN panels of a section and of a tab
 * show the same rows, so the markup lives once.
 */
/** What a linked tab points at, flat for a shallow-compared selector; label '' = original gone. */
function linkTarget(
    layouts: Parameters<typeof findLinkSource>[0],
    link: Parameters<typeof findLinkSource>[1],
): { label: string; layoutId: string; sectionId: string; tabId: string } {
    const src = findLinkSource(layouts, link);
    return src
        ? { label: linkSourceLabel(src), layoutId: src.layout.id, sectionId: src.section.id, tabId: src.tab.id }
        : { label: '', layoutId: '', sectionId: '', tabId: '' };
}

/** Stands in for the canvas while a linked tab (#896) is open — its widgets live in the original. */
function LinkedTabCanvas({ target }: { target: ReturnType<typeof linkTarget> }) {
    const t = useT();
    const setActiveLayoutAndTab = useDashboardStore((s) => s.setActiveLayoutAndTab);
    return (
        <div className="flex-1 flex items-center justify-center p-6" data-aura-linked-canvas="">
            <div
                className="max-w-sm w-full rounded-xl p-5 space-y-3 text-center"
                style={{ background: 'var(--app-surface)', border: '1px solid var(--app-border)' }}
            >
                <Link2 size={22} className="mx-auto" style={{ color: 'var(--accent)' }} />
                <p className="text-sm" style={{ color: 'var(--text-primary)' }}>
                    {t('tabBar.linkedCanvas')}
                </p>
                <p
                    className="text-xs"
                    style={{ color: target.label ? 'var(--text-secondary)' : 'var(--accent-red, #ef4444)' }}
                >
                    {target.label ? `${t('tabBar.linkedTo')}: ${target.label}` : t('tabBar.linkedMissing')}
                </p>
                {target.label && (
                    <button
                        onClick={() => setActiveLayoutAndTab(target.layoutId, target.tabId, target.sectionId)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-sm font-medium text-white hover:opacity-80"
                        style={{ background: 'var(--accent)' }}
                    >
                        <ExternalLink size={14} />
                        {t('tabBar.linkedEditOriginal')}
                    </button>
                )}
            </div>
        </div>
    );
}

interface LinkSourceGroup {
    label: string;
    layoutId: string;
    sectionId: string;
    tabs: { id: string; name: string }[];
}

/** Originals a linked tab (#896) can show, grouped by layout › section; value `sectionId::tabId`. */
function LinkSourceOptions({ groups }: { groups: LinkSourceGroup[] }) {
    return (
        <>
            {groups.map((g) => (
                <optgroup key={g.sectionId} label={g.label}>
                    {g.tabs.map((tb) => (
                        <option key={tb.id} value={`${g.sectionId}::${tb.id}`}>
                            {tb.name}
                        </option>
                    ))}
                </optgroup>
            ))}
        </>
    );
}

/** Compact on/off row of the tab settings panel. */
function TabSwitch({ label, on, onToggle }: { label: string; on: boolean; onToggle: () => void }) {
    return (
        <button
            type="button"
            role="switch"
            aria-checked={on}
            onClick={onToggle}
            className="flex items-center justify-between gap-2 w-full py-0.5 text-left hover:opacity-80"
        >
            <span className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                {label}
            </span>
            <span
                className="relative w-7 h-4 rounded-full transition-colors shrink-0"
                style={{ background: on ? 'var(--accent)' : 'var(--app-border)' }}
            >
                <span
                    className="absolute top-0.5 w-3 h-3 bg-white rounded-full shadow transition-transform"
                    style={{ left: on ? '14px' : '2px' }}
                />
            </span>
        </button>
    );
}

/** Icon button next to the move/copy/link target select; the label is the tooltip. */
function TabTargetButton({
    icon,
    label,
    onClick,
    disabled,
}: {
    icon: ReactNode;
    label: string;
    onClick: () => void;
    disabled: boolean;
}) {
    return (
        <button
            onClick={onClick}
            disabled={disabled}
            title={label}
            aria-label={label}
            className="shrink-0 w-7 h-7 flex items-center justify-center rounded-lg hover:opacity-80 transition-opacity disabled:opacity-40 disabled:cursor-not-allowed"
            style={{
                background: 'var(--app-bg)',
                border: '1px solid var(--app-border)',
                color: 'var(--text-secondary)',
            }}
        >
            {icon}
        </button>
    );
}

function PinSwitch({
    label,
    hint,
    on,
    onToggle,
    className,
}: {
    label: string;
    hint: string;
    on: boolean;
    onToggle: () => void;
    className?: string;
}) {
    return (
        <div className={`flex items-center justify-between mt-2 ${className ?? ''}`}>
            <div>
                <p className="text-[11px] font-medium" style={{ color: 'var(--text-primary)' }}>
                    {label}
                </p>
                <p className="text-[9px] mt-0.5" style={{ color: 'var(--text-secondary)' }}>
                    {hint}
                </p>
            </div>
            <button
                onClick={onToggle}
                className="relative w-9 h-5 rounded-full transition-colors shrink-0"
                style={{ background: on ? 'var(--accent)' : 'var(--app-border)' }}
            >
                <span
                    className="absolute top-0.5 w-4 h-4 bg-white rounded-full shadow transition-transform"
                    style={{ left: on ? '18px' : '2px' }}
                />
            </button>
        </div>
    );
}

/**
 * „Über MCP bearbeitbar“ for one protected view.
 *
 * The release the AI server needs to change PIN-protected content — and the reason
 * a PIN never has to be typed into a chat: the decision is made here, with the
 * admin session, and stored in the server-side vault (POST /api/aura/vault/mcp).
 * Shown for every view that carries a PIN — including one that was only just
 * typed. The vault gets its entry when the adapter redacts the saved config, so a
 * release flipped before that cannot be stored yet; it is parked in
 * `mcpReleaseStore.pending` and written by AdminLayout once the entry appears.
 * Hiding the switch until then is what made it look as if it only existed for
 * some views.
 */
function McpReleaseToggle({ vaultKey }: { vaultKey: string }) {
    const t = useT();
    const stored = useMcpReleaseStore((s) => s.flags[vaultKey] === true);
    const parked = useMcpReleaseStore((s) => s.pending[vaultKey]);
    const setFlag = useMcpReleaseStore((s) => s.set);
    const setPending = useMcpReleaseStore((s) => s.setPending);
    const clearPending = useMcpReleaseStore((s) => s.clearPending);
    const [failed, setFailed] = useState(false);
    const enabled = parked ?? stored;
    return (
        <div className="aura-pin-mcp mt-2">
            <div className="flex items-center justify-between">
                <div>
                    <p className="text-[11px] font-medium" style={{ color: 'var(--text-primary)' }}>
                        {t('pin.mcpWrite')}
                    </p>
                    <p className="text-[9px] mt-0.5" style={{ color: 'var(--text-secondary)' }}>
                        {t('pin.mcpWriteHint')}
                    </p>
                </div>
                <button
                    onClick={() => {
                        const token = adminToken();
                        if (!token) {
                            setFailed(true);
                            return;
                        }
                        const next = !enabled;
                        setFlag(vaultKey, next);
                        setFailed(false);
                        void vaultSetMcp(token, vaultKey, next).then((res) => {
                            if (res === 'ok') {
                                clearPending(vaultKey);
                                return;
                            }
                            // No vault entry yet (PIN typed, not saved): park the
                            // decision instead of calling it an error.
                            if (res === 'unknown') {
                                setPending(vaultKey, next);
                                return;
                            }
                            // Never leave the switch showing a release that the vault
                            // did not take — this one is a permission.
                            setFailed(true);
                            setFlag(vaultKey, enabled);
                        });
                    }}
                    className="relative w-9 h-5 rounded-full transition-colors shrink-0"
                    style={{ background: enabled ? 'var(--accent)' : 'var(--app-border)' }}
                >
                    <span
                        className="absolute top-0.5 w-4 h-4 bg-white rounded-full shadow transition-transform"
                        style={{ left: enabled ? '18px' : '2px' }}
                    />
                </button>
            </div>
            {parked !== undefined && !failed && (
                <p className="text-[9px] mt-1" style={{ color: 'var(--text-secondary)' }}>
                    {t('pin.mcpWritePending')}
                </p>
            )}
            {failed && (
                <p className="text-[9px] mt-1" style={{ color: 'var(--accent-red)' }}>
                    {t('pin.mcpWriteFailed')}
                </p>
            )}
        </div>
    );
}

export function AdminEditor() {
    const t = useT();
    // Editor control lock (issue #655): widgets are inert while designing, so a
    // click meant for the layout can never switch a real device. Persisted per
    // browser, on by default, lifted from the toolbar when something has to be
    // tried out in place.
    const lockWidgets = useAdminPrefsStore((s) => s.lockWidgets);
    const setLockWidgets = useAdminPrefsStore((s) => s.setLockWidgets);
    const [dpReplaceOpen, setDpReplaceOpen] = useState(false);

    // Narrow subscriptions — none of these change on tab switch, so AdminEditor
    // itself does NOT re-render when the user clicks a different tab.
    const activeLayoutId = useDashboardStore((s) => s.activeLayoutId);
    const layoutOptions = useStoreWithEqualityFn(
        useDashboardStore,
        (s) => s.layouts.map((l) => ({ id: l.id, name: l.name })),
        (a, b) => a.length === b.length && a.every((l, i) => l.id === b[i].id && l.name === b[i].name),
    );
    // tabs reference is stable on tab switch (patchLayout spreads { ...l, activeTabId }
    // which preserves the l.tabs array reference) — needed only for ImportWidgetDialog
    const tabs = useDashboardStore((s) => {
        const l = s.layouts.find((x) => x.id === s.activeLayoutId) ?? s.layouts[0];
        const sec = l.sections.find((x) => x.id === l.activeSectionId) ?? l.sections[0];
        return sec.tabs;
    });
    const importActiveTabId = useDashboardStore((s) => {
        const l = s.layouts.find((x) => x.id === s.activeLayoutId) ?? s.layouts[0];
        const sec = l.sections.find((x) => x.id === l.activeSectionId) ?? l.sections[0];
        return sec.activeTabId;
    });
    const activeSectionForEditor = useActiveSection();
    // The tab being edited shows its background image like the frontend (#442).
    const editorBgImage = useDashboardStore((s) => {
        const l = s.layouts.find((x) => x.id === s.activeLayoutId);
        const sec = l?.sections.find((x) => x.id === l.activeSectionId) ?? l?.sections[0];
        return tabBgImage(
            l,
            sec,
            sec?.tabs.find((x) => x.id === sec.activeTabId),
        );
    });
    // The edited tab may fill the window or stay fixed on its own (#1147).
    const activeTabGridFill = useDashboardStore((s) => {
        const l = s.layouts.find((x) => x.id === s.activeLayoutId) ?? s.layouts[0];
        const sec = l.sections.find((x) => x.id === l.activeSectionId) ?? l.sections[0];
        return sec?.tabs.find((x) => x.id === sec.activeTabId)?.gridFill;
    });
    // A linked tab (#896) has no widgets of its own — the canvas points to the original.
    const activeLink = useStoreWithEqualityFn(
        useDashboardStore,
        (s) => {
            const l = s.layouts.find((x) => x.id === s.activeLayoutId) ?? s.layouts[0];
            const sec = l.sections.find((x) => x.id === l.activeSectionId) ?? l.sections[0];
            const tab = sec?.tabs.find((x) => x.id === sec.activeTabId);
            return tab?.link ? linkTarget(s.layouts, tab.link) : null;
        },
        shallow,
    );
    // Stable action references — never cause re-renders
    const setActiveLayout = useDashboardStore((s) => s.setActiveLayout);
    const setActiveLayoutAndTab = useDashboardStore((s) => s.setActiveLayoutAndTab);
    const addWidget = useDashboardStore((s) => s.addWidget);
    const addTabFromImportOuter = useDashboardStore((s) => s.addTabFromImport);

    // Deep-link support: ?layout=<id>&tab=<id>&focus=<widgetId>
    // Used by the overview's broken-DP / orphan panels to jump straight to the
    // widget's tab and pulse-highlight the widget in the preview.
    const [searchParams] = useSearchParams();
    const [focusedWidgetId, setFocusedWidgetId] = useState<string | null>(null);
    // The first config load replaces the navigation with the saved one (the tab
    // edited last), so the link is applied again once it has finished (#1112).
    const configLoaded = useAdminConfigLoaded();
    useEffect(() => {
        const layoutParam = searchParams.get('layout');
        const tabParam = searchParams.get('tab');
        if (layoutParam && tabParam) {
            setActiveLayoutAndTab(layoutParam, tabParam);
        } else if (layoutParam) {
            setActiveLayout(layoutParam);
        }
        const focusParam = searchParams.get('focus');
        if (focusParam) {
            setFocusedWidgetId(focusParam);
            // Clear after the pulse animation has had time to play. WidgetFrame
            // applies the highlight class while this matches its config.id.
            const tid = setTimeout(() => setFocusedWidgetId(null), 3500);
            return () => clearTimeout(tid);
        }
    }, [searchParams, configLoaded, setActiveLayout, setActiveLayoutAndTab]);

    const { frontend, updateFrontend } = useConfigStore();
    const guidelinesEnabled = frontend.guidelinesEnabled ?? false;

    // Effective settings for the edited layout/section so the editor preview honors
    // per-layout overrides (e.g. a layout that enables the menu while global is off).
    const editorSettings = useEffectiveSettings(activeLayoutId, activeSectionForEditor?.id);
    // Target device of the fluid preview (#981) — the guidelines' size.
    const guidelinesWidthEff = editorSettings.guidelinesWidth ?? 1280;
    // Short-lived note after switching the scale preview on (see the toolbar).
    const [fluidNote, setFluidNote] = useState(false);
    const fluidNoteTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
    const showFluidNote = (show: boolean) => {
        if (fluidNoteTimer.current) clearTimeout(fluidNoteTimer.current);
        setFluidNote(show);
        if (show) fluidNoteTimer.current = setTimeout(() => setFluidNote(false), 6000);
    };
    useEffect(
        () => () => {
            if (fluidNoteTimer.current) clearTimeout(fluidNoteTimer.current);
        },
        [],
    );
    const guidelinesHeightEff = editorSettings.guidelinesHeight ?? 800;

    // Mirror the frontend's mobile behavior: a docked sidebar menu collapses on narrow
    // viewports (App.tsx). Without this the editor keeps rendering the full-width menu
    // preview on a phone, eating most of the already-narrow editing area.
    const [viewportWidth, setViewportWidth] = useState(() => (typeof window !== 'undefined' ? window.innerWidth : 0));
    useEffect(() => {
        const onResize = () => setViewportWidth(window.innerWidth);
        window.addEventListener('resize', onResize);
        window.addEventListener('orientationchange', onResize);
        return () => {
            window.removeEventListener('resize', onResize);
            window.removeEventListener('orientationchange', onResize);
        };
    }, []);
    const isMobileViewport = viewportWidth > 0 && viewportWidth < (editorSettings.mobileBreakpoint ?? 600);
    const isTabletViewport =
        !isMobileViewport &&
        tabletBandActive(viewportWidth, {
            mobileBreakpoint: editorSettings.mobileBreakpoint ?? 600,
            tabletBreakpoint: editorSettings.tabletBreakpoint ?? 0,
        });

    // Docked-sidebar layout menu: mirror the frontend so the editor preview reserves
    // the same horizontal space the menu occupies in the frontend. Without this the
    // preview would be full-width while the frontend dashboard is (device − menu),
    // so designs wouldn't match. Rendered as a non-interactive preview (see below).
    const drawerSidebarPreview =
        (editorSettings.layoutDrawerEnabled ?? false) &&
        (editorSettings.layoutDrawerPlacement ?? 'floating') === 'sidebar' &&
        // On a narrow editor window the frontend only keeps the docked sidebar when the
        // mobile placement explicitly says so — otherwise it becomes a hamburger there.
        (!isMobileViewport || (editorSettings.layoutDrawerMobilePlacement ?? 'auto') === 'sidebar') &&
        // Same for the tablet band (#413): the frontend keeps the sidebar there only on request.
        (!isTabletViewport || (editorSettings.layoutDrawerTabletPlacement ?? 'auto') === 'sidebar') &&
        activeSectionForEditor &&
        ((useDashboardStore
            .getState()
            .layouts.find((l) => l.id === activeLayoutId)
            ?.sections.filter((s) => !s.hidden).length ?? 0) > 1 ||
            (editorSettings.layoutDrawerShowSingle ?? false));
    const drawerWidth = editorSettings.layoutDrawerWidth ?? 240;

    // Horizontal section bar (top/bottom placement) is intentionally NOT previewed in the
    // editor — only the docked "sidebar" placement is mirrored (see drawerSidebarPreview),
    // because it reserves horizontal design space. Top/bottom bars are a frontend-only strip.

    // Run custom JS inside the editor preview when `customJSInEditor` is enabled.
    useCustomJs(activeLayoutId, activeSectionForEditor.id, true);
    // Apply custom CSS inside the editor preview when `customCSSInEditor` is enabled —
    // scoped to the [data-aura-css-scope] boxes, never the admin UI around them (#710).
    useCustomCss(activeLayoutId, activeSectionForEditor.id, true);
    const [showManual, setShowManual] = useState(false);
    const [showDeviceAssist, setShowDeviceAssist] = useState(false);
    const [showRecipeAssist, setShowRecipeAssist] = useState(false);
    // ?assist=1 — the start assistant hands over to the page assistant. Opened once the
    // config load has finished, so the dialog sees the real dashboard (#1112 pattern).
    const assistOpenedRef = useRef(false);
    useEffect(() => {
        if (!configLoaded || assistOpenedRef.current || searchParams.get('assist') !== '1') return;
        assistOpenedRef.current = true;
        setShowRecipeAssist(true);
    }, [configLoaded, searchParams]);
    // Hint on the page assistant's button: new or changed recipes until the user confirms them there (#1089).
    const recipeNews = useRecipeNewsStore((st) => st.news);
    useEffect(() => startRecipeNewsWatch(), []);
    const [showImport, setShowImport] = useState(false);
    // Which flow-order panel is open (phone or tablet) — at most one at a time.
    const [orderPanel, setOrderPanel] = useState<FlowMode | null>(null);
    // A phone with several columns (#413) is arranged in the column panel like the tablet.
    const mobileCols = Math.min(4, Math.max(1, Math.round(editorSettings.mobileCols ?? 1)));
    const toggleOrderPanel = (mode: FlowMode) => setOrderPanel((cur) => (cur === mode ? null : mode));

    // "Peek" mode: while Ctrl+Alt (Cmd+Option on Apple, #651) are held, hide all
    // edit-only chrome (via the `aura-peek` body class + CSS) so the editor shows
    // the clean frontend look.
    const [peek, setPeek] = useState(false);
    useEffect(() => {
        const sync = (e: KeyboardEvent) => {
            const on = (e.ctrlKey || e.metaKey) && e.altKey;
            setPeek(on);
            document.body.classList.toggle('aura-peek', on);
        };
        const clear = () => {
            setPeek(false);
            document.body.classList.remove('aura-peek');
        };
        window.addEventListener('keydown', sync);
        window.addEventListener('keyup', sync);
        window.addEventListener('blur', clear);
        return () => {
            window.removeEventListener('keydown', sync);
            window.removeEventListener('keyup', sync);
            window.removeEventListener('blur', clear);
            clear();
        };
    }, []);

    return (
        <div className="flex flex-col h-full">
            {/* Toolbar */}
            <div
                className="flex items-center gap-3 px-6 py-3 shrink-0 flex-wrap"
                style={{ background: 'var(--app-surface)', borderBottom: '1px solid var(--app-border)' }}
            >
                <h2 className="font-semibold text-sm mr-2 shrink-0" style={{ color: 'var(--text-primary)' }}>
                    {t('admin.nav.editor')}
                </h2>
                <select
                    value={activeLayoutId}
                    onChange={(e) => setActiveLayout(e.target.value)}
                    className="text-xs rounded-lg px-2.5 py-1.5 focus:outline-none"
                    style={{
                        background: 'var(--app-bg)',
                        color: 'var(--text-primary)',
                        border: '1px solid var(--app-border)',
                    }}
                >
                    {layoutOptions.map((l) => (
                        <option key={l.id} value={l.id}>
                            {l.name}
                        </option>
                    ))}
                </select>
                <div
                    className="hidden md:flex items-center gap-1.5 text-[11px] px-2 py-1 rounded-lg shrink-0 transition-colors"
                    style={{
                        background: peek ? 'color-mix(in srgb, var(--accent) 15%, transparent)' : 'var(--app-bg)',
                        color: peek ? 'var(--accent)' : 'var(--text-secondary)',
                        border: `1px solid ${peek ? 'var(--accent)' : 'var(--app-border)'}`,
                    }}
                    title={t('editor.peekHint')}
                >
                    <Eye size={13} />
                    <span>{t('editor.peekHint')}</span>
                </div>
                <div className="flex-1" />
                <button
                    onClick={() => setShowManual(true)}
                    disabled={!!activeLink}
                    className="flex items-center gap-2 px-3 py-1.5 rounded-lg text-sm font-medium text-white hover:opacity-80 disabled:opacity-40 disabled:cursor-not-allowed"
                    style={{ background: 'var(--accent)' }}
                >
                    <Plus size={15} /> Neues Widget
                </button>
                <button
                    data-aura-device-assist-open
                    onClick={() => setShowDeviceAssist(true)}
                    disabled={!!activeLink}
                    title={t('deviceAssist.buttonHint')}
                    className="flex items-center gap-2 px-3 py-1.5 rounded-lg text-sm font-medium hover:opacity-80 disabled:opacity-40 disabled:cursor-not-allowed"
                    style={{
                        background: 'var(--app-bg)',
                        color: 'var(--text-primary)',
                        border: '1px solid var(--app-border)',
                    }}
                >
                    <Cpu size={15} /> {t('deviceAssist.button')}
                    <span
                        data-aura-device-assist-beta
                        className="px-1.5 rounded text-[10px] font-semibold uppercase leading-4"
                        style={{
                            background: 'color-mix(in srgb, var(--accent-yellow) 22%, transparent)',
                            color: 'var(--text-primary)',
                        }}
                    >
                        {t('deviceAssist.beta')}
                    </span>
                </button>
                <button
                    data-aura-recipe-assist-open
                    onClick={() => setShowRecipeAssist(true)}
                    disabled={!!activeLink}
                    title={
                        recipeNews.length
                            ? `${t('recipeAssist.buttonHint')}\n${t('recipeAssist.newsHint', { n: recipeNews.length })}`
                            : t('recipeAssist.buttonHint')
                    }
                    className="flex items-center gap-2 px-3 py-1.5 rounded-lg text-sm font-medium hover:opacity-80 disabled:opacity-40 disabled:cursor-not-allowed"
                    style={{
                        background: 'var(--app-bg)',
                        color: 'var(--text-primary)',
                        border: '1px solid var(--app-border)',
                    }}
                >
                    <LayoutTemplate size={15} /> {t('recipeAssist.button')}
                    {recipeNews.length > 0 && (
                        <span
                            data-aura-recipe-news={recipeNews.length}
                            className="px-1.5 rounded-full text-[11px] font-semibold leading-[18px] whitespace-nowrap"
                            style={{ background: 'var(--accent)', color: '#fff' }}
                        >
                            {t('recipeAssist.newsBadge', { n: recipeNews.length })}
                        </span>
                    )}
                </button>
                <button
                    onClick={() => setShowImport(true)}
                    disabled={!!activeLink}
                    className="flex items-center gap-2 px-3 py-1.5 rounded-lg text-sm font-medium hover:opacity-80 disabled:opacity-40 disabled:cursor-not-allowed"
                    style={{
                        background: 'var(--app-bg)',
                        color: 'var(--text-primary)',
                        border: '1px solid var(--app-border)',
                    }}
                >
                    <Upload size={15} /> {t('widgets.import')}
                </button>
                {(['mobile', 'tablet'] as const).map((mode) => {
                    const active = orderPanel === mode;
                    // A phone next to a tablet is two rounded rectangles of nearly the same
                    // shape — indistinguishable at 15 px. The tablet button shows the
                    // columns instead, as many as the tablet band is configured with.
                    const tabletCols = Math.min(4, Math.max(1, Math.round(editorSettings.tabletCols ?? 2)));
                    const TabletIcon = tabletCols >= 4 ? Columns4 : tabletCols === 3 ? Columns3 : Columns2;
                    return (
                        <button
                            key={mode}
                            data-aura-order-panel={mode}
                            onClick={() => toggleOrderPanel(mode)}
                            className="flex items-center gap-2 px-3 py-1.5 rounded-lg text-sm font-medium hover:opacity-80"
                            style={{
                                background: active
                                    ? 'color-mix(in srgb, var(--accent) 13%, transparent)'
                                    : 'var(--app-bg)',
                                color: active ? 'var(--accent)' : 'var(--text-secondary)',
                                border: `1px solid ${active ? 'var(--accent)' : 'var(--app-border)'}`,
                            }}
                            title={t(mode === 'tablet' ? 'editor.tablet.title' : 'editor.mobile.title')}
                        >
                            {mode === 'tablet' ? <TabletIcon size={15} /> : <Smartphone size={15} />}
                        </button>
                    );
                })}
                <TouchArrangeToggle />
                <button
                    onClick={() => setLockWidgets(!lockWidgets)}
                    className="flex items-center gap-2 px-3 py-1.5 rounded-lg text-sm font-medium hover:opacity-80"
                    style={{
                        background: lockWidgets ? 'var(--app-bg)' : 'rgba(239,68,68,0.12)',
                        color: lockWidgets ? 'var(--text-secondary)' : 'rgb(239,68,68)',
                        border: `1px solid ${lockWidgets ? 'var(--app-border)' : 'rgb(239,68,68)'}`,
                    }}
                    title={lockWidgets ? t('editor.lock.on') : t('editor.lock.off')}
                    aria-pressed={lockWidgets}
                    data-widget-lock={lockWidgets ? 'on' : 'off'}
                >
                    {lockWidgets ? <Lock size={15} /> : <LockOpen size={15} />}
                </button>
                <button
                    onClick={() => updateFrontend({ guidelinesEnabled: !guidelinesEnabled })}
                    className="flex items-center gap-2 px-3 py-1.5 rounded-lg text-sm font-medium hover:opacity-80"
                    style={{
                        background: guidelinesEnabled ? 'rgba(239,68,68,0.12)' : 'var(--app-bg)',
                        color: guidelinesEnabled ? 'rgb(239,68,68)' : 'var(--text-secondary)',
                        border: `1px solid ${guidelinesEnabled ? 'rgb(239,68,68)' : 'var(--app-border)'}`,
                    }}
                    title="Hilfslinien ein-/ausblenden"
                >
                    <Ruler size={15} />
                </button>
                {/* Datapoint search & replace (#681) — opens on the current tab. */}
                <button
                    onClick={() => setDpReplaceOpen(true)}
                    className="flex items-center gap-2 px-3 py-1.5 rounded-lg text-sm font-medium hover:opacity-80"
                    style={{
                        background: 'var(--app-bg)',
                        color: 'var(--text-secondary)',
                        border: '1px solid var(--app-border)',
                    }}
                    title={t('dpReplace.open')}
                    aria-label={t('dpReplace.open')}
                    data-aura-dp-replace-open
                >
                    <Replace size={15} />
                </button>
                {dpReplaceOpen && (
                    <DpReplaceDialog inEditor initialScope="tab" onClose={() => setDpReplaceOpen(false)} />
                )}
                {/* Fluid grid as in the frontend, on the guidelines' target size (#981).
                    Greyed with the reason on the fixed grid, where there is nothing to scale. */}
                {(() => {
                    const { fluid: fluidGrid, heightMode } = tabGridModes(editorSettings, activeTabGridFill);
                    const on = fluidGrid && (frontend.editorFluidPreview ?? false);
                    return (
                        <div className="relative">
                            <button
                                onClick={() => {
                                    const next = !(frontend.editorFluidPreview ?? false);
                                    updateFrontend({ editorFluidPreview: next });
                                    showFluidNote(next);
                                }}
                                disabled={!fluidGrid}
                                className="flex items-center gap-2 px-3 py-1.5 rounded-lg text-sm font-medium hover:opacity-80 disabled:opacity-40 disabled:cursor-not-allowed"
                                style={{
                                    background: on
                                        ? 'color-mix(in srgb, var(--accent) 12%, transparent)'
                                        : 'var(--app-bg)',
                                    color: on ? 'var(--accent)' : 'var(--text-secondary)',
                                    border: `1px solid ${on ? 'var(--accent)' : 'var(--app-border)'}`,
                                }}
                                title={
                                    !fluidGrid
                                        ? t('editor.fluidPreview.needsFluid')
                                        : on
                                          ? t('editor.fluidPreview.on', {
                                                w: guidelinesWidthEff,
                                                h: guidelinesHeightEff,
                                            })
                                          : t('editor.fluidPreview.off', {
                                                w: guidelinesWidthEff,
                                                h: guidelinesHeightEff,
                                            })
                                }
                                aria-pressed={on}
                                data-aura-fluid-preview-toggle={on ? 'on' : 'off'}
                            >
                                <Scaling size={15} />
                            </button>
                            {/* Switched on: a short note below the button, then gone — the preview
                            recomputes row and content heights on the target size, so moving a
                            widget can change the shown heights of others; the design units stay. */}
                            {on && fluidNote && (
                                <div
                                    className="absolute top-full right-0 mt-2 z-50 w-72 px-3 py-2 rounded-lg text-xs leading-snug shadow-lg pointer-events-none"
                                    style={{
                                        background: 'var(--app-surface)',
                                        color: 'var(--text-secondary)',
                                        border: '1px solid var(--app-border)',
                                    }}
                                    role="status"
                                    data-aura-fluid-preview-hint=""
                                >
                                    {t(
                                        heightMode === 'fill'
                                            ? 'editor.fluidPreview.hintFill'
                                            : 'editor.fluidPreview.hint',
                                        { w: guidelinesWidthEff, h: guidelinesHeightEff },
                                    )}
                                </div>
                            )}
                        </div>
                    );
                })()}
            </div>

            {/* Section switcher — pick/add the "Bereich" being edited */}
            <SectionSwitcher />

            {/* Tab bar — isolated memoized component, does not cause AdminEditor to re-render on tab switch.
                Always rendered at the top in the editor: the footer ('bottom') position is a
                frontend-only concern, so the design surface keeps the tab strip on top. */}
            <TabBar />

            {/* Dashboard preview with edit mode */}
            <div
                className="flex-1 flex overflow-hidden"
                style={{
                    background: 'var(--app-bg)',
                    // Docked menu on the right edge (layoutDrawerSidebarSide): mirror it here too.
                    ...(drawerSidebarPreview && editorSettings.layoutDrawerSidebarSide === 'right'
                        ? { flexDirection: 'row-reverse' as const }
                        : {}),
                }}
            >
                {drawerSidebarPreview && (
                    // Greyed, non-interactive preview of the docked sidebar so the design
                    // area matches the frontend. A hint overlay explains why it appears and
                    // links to the setting that controls it.
                    <div className="shrink-0 relative flex" style={{ width: drawerWidth }}>
                        <div
                            className="flex w-full"
                            data-aura-css-scope=""
                            style={{ pointerEvents: 'none', filter: 'grayscale(1)', opacity: 0.45 }}
                            aria-hidden
                        >
                            <LayoutDrawer
                                activeLayoutId={activeLayoutId}
                                activeSectionId={activeSectionForEditor?.id}
                                variant="sidebar"
                                side={editorSettings.layoutDrawerSidebarSide ?? 'left'}
                                width={drawerWidth}
                                showTitle={editorSettings.layoutDrawerShowTitle ?? true}
                                drawerTitle={editorSettings.layoutDrawerTitle ?? ''}
                                entryStyle={editorSettings.layoutDrawerEntryStyle ?? 'iconAndName'}
                                entryHeight={editorSettings.layoutDrawerEntryHeight ?? 48}
                                indicatorStyle={editorSettings.layoutDrawerIndicatorStyle ?? 'filled'}
                                fontSize={editorSettings.layoutDrawerFontSize ?? 14}
                                iconSize={editorSettings.layoutDrawerIconSize ?? 16}
                                tabsMode={editorSettings.layoutDrawerTabs ?? 'off'}
                                items={editorSettings.layoutDrawerItems ?? []}
                            />
                        </div>
                        <div
                            className="absolute inset-x-2 bottom-2 rounded-lg p-2.5 space-y-1.5 shadow-lg"
                            style={{
                                background: 'var(--app-surface)',
                                border: '1px solid var(--app-border)',
                            }}
                        >
                            <p className="text-[11px] leading-snug" style={{ color: 'var(--text-secondary)' }}>
                                {t('editor.dockedMenuPreview.hint')}
                            </p>
                            <a
                                href={`#/admin/design?ctx=${activeLayoutId}&tab=menu`}
                                className="inline-flex items-center gap-1 text-[11px] font-medium hover:opacity-80"
                                style={{ color: 'var(--accent)' }}
                            >
                                {t('editor.dockedMenuPreview.link')}
                                <ExternalLink size={11} />
                            </a>
                        </div>
                    </div>
                )}
                {/* data-aura-scale + --font-scale: the preview renders the very widgets the
                    frontend renders, so it has to use the frontend's font scale for the
                    layout/section being edited. Without it the editor previewed every
                    dashboard at scale 1 and a title that fit here was cut off live (#668).
                    The frontend's own marker (data-aura-app) stays out on purpose — it
                    answers the portal-target queries, which must not land in this box.
                    data-aura-css-scope confines the custom CSS to the preview (#710). */}
                <div
                    className="flex-1 min-w-0 flex flex-col overflow-hidden relative"
                    data-aura-scale=""
                    data-aura-css-scope=""
                    style={
                        {
                            '--font-scale': String(editorSettings.fontScale ?? 1),
                            '--ui-scale': String(effectiveControlScale(editorSettings)),
                            ...(editorBgImage ? BG_IMAGE_HOST_STYLE : {}),
                        } as React.CSSProperties
                    }
                >
                    {editorBgImage && <BackgroundImageLayer image={editorBgImage} />}
                    <ScaleProvider settings={editorSettings}>
                        {activeLink ? (
                            <LinkedTabCanvas target={activeLink} />
                        ) : (
                            <FocusedWidgetContext.Provider value={focusedWidgetId}>
                                <Dashboard editMode={true} />
                            </FocusedWidgetContext.Provider>
                        )}
                    </ScaleProvider>
                </div>
                {orderPanel === 'mobile' &&
                    (mobileCols > 1 ? (
                        <TabletOrderPanel
                            layoutId={activeLayoutId}
                            cols={mobileCols}
                            mode="mobile"
                            fill={normalizeFlowFill(editorSettings.flowFill)}
                        />
                    ) : (
                        <OrderPanel layoutId={activeLayoutId} mode="mobile" />
                    ))}
                {orderPanel === 'tablet' && (
                    <TabletOrderPanel
                        layoutId={activeLayoutId}
                        cols={Math.min(4, Math.max(1, Math.round(editorSettings.tabletCols ?? 2)))}
                        fill={normalizeFlowFill(editorSettings.flowFill)}
                    />
                )}
            </div>

            {showManual && <ManualWidgetDialog onAdd={addWidget} onClose={() => setShowManual(false)} />}
            {showDeviceAssist && <DeviceAssistDialog onInsert={addWidget} onClose={() => setShowDeviceAssist(false)} />}
            {showRecipeAssist && <RecipeAssistDialog onClose={() => setShowRecipeAssist(false)} />}
            {showImport && (
                <ImportWidgetDialog
                    tabs={tabs}
                    activeTabId={importActiveTabId}
                    onAdd={(widget, tabId) => {
                        const state = useDashboardStore.getState();
                        const activeLayout =
                            state.layouts.find((l) => l.id === state.activeLayoutId) ?? state.layouts[0];
                        const activeSec =
                            activeLayout?.sections.find((se) => se.id === activeLayout.activeSectionId) ??
                            activeLayout?.sections[0];
                        if (tabId && tabId !== activeSec?.activeTabId) state.setActiveTab(tabId);
                        addWidget(widget);
                    }}
                    onAddTab={addTabFromImportOuter}
                    onClose={() => setShowImport(false)}
                />
            )}
        </div>
    );
}
