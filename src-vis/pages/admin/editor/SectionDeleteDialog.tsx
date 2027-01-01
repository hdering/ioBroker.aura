import { createPortal } from 'react-dom';
import { Link2, Trash2, TriangleAlert } from 'lucide-react';
import { usePortalTarget } from '../../../contexts/PortalTargetContext';
import { useDashboardStore } from '../../../store/dashboardStore';
import { linksTo } from '../../../utils/tabLink';
import { useEscapeLayer } from '../../../utils/escapeStack';
import { useT } from '../../../i18n';

/**
 * Confirmation before the editor deletes a section of the active layout. Names the
 * tabs that go with it, and the linked tabs elsewhere that would lose their original.
 */
export function SectionDeleteDialog({ sectionId, onClose }: { sectionId: string; onClose: () => void }) {
    const t = useT();
    const portalTarget = usePortalTarget();
    const layouts = useDashboardStore((s) => s.layouts);
    const activeLayoutId = useDashboardStore((s) => s.activeLayoutId);
    const removeSection = useDashboardStore((s) => s.removeSection);
    useEscapeLayer(onClose);

    const layout = layouts.find((l) => l.id === activeLayoutId) ?? layouts[0];
    const section = layout.sections.find((sec) => sec.id === sectionId);
    if (!section) return null;

    // A section always keeps one tab, so a single blank one is no content worth a
    // warning. Protected content may be a redacted stub — never call that empty.
    const isEmpty =
        section.tabs.length <= 1 &&
        !section.pinProtected &&
        section.tabs.every((tab) => tab.widgets.length === 0 && !tab.link && !tab.pinProtected);
    const linked = section.tabs
        .flatMap((tab) => linksTo(layouts, section.id, tab.id))
        .filter((l) => l.section.id !== section.id);

    return createPortal(
        <div className="fixed inset-0 flex items-center justify-center p-3" style={{ zIndex: 10000 }}>
            <div className="absolute inset-0" style={{ background: 'rgba(0,0,0,0.6)' }} onMouseDown={onClose} />
            <div
                role="alertdialog"
                aria-modal="true"
                aria-label={t('sections.delete')}
                data-testid="section-delete-dialog"
                className="relative w-full max-w-sm max-h-full rounded-xl shadow-2xl p-4 flex flex-col gap-3"
                style={{ background: 'var(--app-surface)', border: '1px solid var(--app-border)' }}
            >
                <p className="text-sm font-semibold break-words" style={{ color: 'var(--text-primary)' }}>
                    {t('sections.deleteAsk', { name: section.name })}
                </p>
                {isEmpty ? (
                    <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                        {t('sections.deleteEmpty')}
                    </p>
                ) : (
                    <div
                        data-testid="section-delete-warning"
                        className="rounded-lg p-2.5 min-h-0 flex flex-col gap-2 text-xs"
                        style={{
                            background: 'color-mix(in srgb, var(--accent-red) 10%, transparent)',
                            border: '1px solid color-mix(in srgb, var(--accent-red) 35%, transparent)',
                            color: 'var(--text-primary)',
                        }}
                    >
                        <p className="flex items-start gap-1.5 font-medium">
                            <TriangleAlert size={14} className="shrink-0" style={{ color: 'var(--accent-red)' }} />
                            {section.tabs.length === 1
                                ? t('sections.deleteTabsOne')
                                : t('sections.deleteTabs', { count: section.tabs.length })}
                        </p>
                        <ul className="aura-scroll overflow-y-auto max-h-40 pl-5 space-y-0.5">
                            {section.tabs.map((tab) => (
                                <li key={tab.id} className="truncate">
                                    {tab.name}
                                </li>
                            ))}
                        </ul>
                        {linked.length > 0 && (
                            <p className="flex items-start gap-1.5" data-testid="section-delete-linked">
                                <Link2 size={14} className="shrink-0" />
                                {t('sections.deleteLinked', {
                                    list: linked.map((l) => `${l.layout.name} › ${l.tab.name}`).join(', '),
                                })}
                            </p>
                        )}
                    </div>
                )}
                <div className="flex justify-end gap-2">
                    <button
                        autoFocus
                        onClick={onClose}
                        className="text-xs px-3 py-1.5 rounded-lg hover:opacity-80"
                        style={{
                            background: 'var(--app-bg)',
                            color: 'var(--text-primary)',
                            border: '1px solid var(--app-border)',
                        }}
                    >
                        {t('common.cancel')}
                    </button>
                    <button
                        data-testid="section-delete-confirm"
                        onClick={() => {
                            removeSection(section.id);
                            onClose();
                        }}
                        className="text-xs px-3 py-1.5 rounded-lg hover:opacity-80 flex items-center gap-1.5 font-medium"
                        style={{ background: 'var(--accent-red)', color: '#fff' }}
                    >
                        <Trash2 size={12} /> {t('sections.delete')}
                    </button>
                </div>
            </div>
        </div>,
        portalTarget ?? document.body,
    );
}
