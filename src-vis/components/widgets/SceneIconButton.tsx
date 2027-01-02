/** Icon field of the two scene editors (#1152): opens the icon picker, "×" goes back to the default. */
import { useState } from 'react';
import { Clapperboard, X } from 'lucide-react';
import { OverlayZContext } from '../../contexts/OverlayZContext';
import { useT } from '../../i18n';
import { AuraIcon } from '../common/AuraIcon';
import { IconPickerModal } from '../config/IconPickerModal';

export function SceneIconButton({
    icon,
    onChange,
    pickOnly,
    height = 38,
}: {
    /** '' = none */
    icon: string;
    onChange: (icon: string) => void;
    /** On the dashboard: choose only, no upload or delete of own icons. */
    pickOnly?: boolean;
    /** Height of the name field next to it. */
    height?: number;
}) {
    const t = useT();
    const [open, setOpen] = useState(false);
    return (
        <div className="shrink-0">
            <span className="text-xs mb-1 block" style={{ color: 'var(--text-secondary)' }}>
                {t('layouts.field.icon')}
            </span>
            <div className="relative" style={{ width: 44 }}>
                <button
                    type="button"
                    onClick={() => setOpen(true)}
                    title={icon || t('cfg.list.icon.pick')}
                    className="w-full flex items-center justify-center rounded-lg hover:opacity-80"
                    style={{
                        height,
                        background: 'var(--app-bg)',
                        color: 'var(--text-primary)',
                        border: '1px solid var(--app-border)',
                    }}
                    data-testid="scene-icon"
                    data-icon={icon || undefined}
                >
                    {icon ? (
                        <AuraIcon icon={icon} width={20} height={20} />
                    ) : (
                        <Clapperboard size={18} style={{ color: 'var(--text-secondary)', opacity: 0.6 }} />
                    )}
                </button>
                {icon && (
                    <button
                        type="button"
                        onClick={() => onChange('')}
                        title={t('cfg.list.icon.remove')}
                        className="absolute -top-1.5 -right-1.5 flex items-center justify-center rounded-full hover:opacity-80"
                        style={{
                            width: 16,
                            height: 16,
                            background: 'var(--app-bg)',
                            color: 'var(--text-secondary)',
                            border: '1px solid var(--app-border)',
                        }}
                        data-testid="scene-icon-remove"
                    >
                        <X size={10} />
                    </button>
                )}
            </div>
            {open && (
                // Above the runtime scene popup (10010); React events bubble out of the
                // picker's portal, and a click there must not reach that popup's backdrop.
                <OverlayZContext.Provider value={10040}>
                    <div onClick={(e) => e.stopPropagation()}>
                        <IconPickerModal
                            current={icon}
                            onSelect={onChange}
                            onClose={() => setOpen(false)}
                            pickOnly={pickOnly}
                        />
                    </div>
                </OverlayZContext.Provider>
            )}
        </div>
    );
}
