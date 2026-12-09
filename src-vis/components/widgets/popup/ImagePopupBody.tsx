import { ImageIcon } from 'lucide-react';
import { useDatapoint } from '../../../hooks/useDatapoint';
import { resolveImageSource } from '../../../utils/assetUrl';
import type { ClickAction } from '../../../types';
import { useT } from '../../../i18n';

interface Props {
    action: Extract<ClickAction, { kind: 'popup-image' }>;
}

export function ImagePopupBody({ action }: Props) {
    const t = useT();
    const { value: dpValue } = useDatapoint(action.dp ?? '');

    const src = (() => {
        if (action.dp && dpValue != null) return resolveImageSource(String(dpValue));
        return resolveImageSource(action.url ?? '');
    })();

    if (!src) {
        return (
            <div
                className="flex flex-col items-center justify-center h-48 gap-2"
                style={{ color: 'var(--text-secondary)' }}
            >
                <ImageIcon size={32} strokeWidth={1} />
                <span className="text-xs">{t('image.noPopupUrl')}</span>
            </div>
        );
    }

    return (
        <div className="flex items-center justify-center p-2">
            <img
                src={src}
                alt=""
                style={{
                    maxWidth: '100%',
                    maxHeight: '70vh',
                    objectFit: action.fit ?? 'contain',
                    borderRadius: 'var(--widget-radius)',
                }}
            />
        </div>
    );
}
