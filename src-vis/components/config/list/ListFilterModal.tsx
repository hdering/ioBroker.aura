/** "Eigene Filter" — the dialog wrapper around ListFilterEditor. */
import { ConfigModal } from '../ConfigModal';
import { useT } from '../../../i18n';
import { ListFilterEditor, type EditorFilterRow } from './ListFilterEditor';
import type { ListFilterPreset } from '../../../utils/listFilter';

export function ListFilterModal({
    presets,
    rows,
    storageKey,
    onChange,
    onClose,
}: {
    presets: ListFilterPreset[];
    rows: EditorFilterRow[];
    storageKey: string;
    onChange: (next: ListFilterPreset[] | undefined) => void;
    onClose: () => void;
}) {
    const t = useT();
    return (
        <ConfigModal
            title={t('cfg.list.filter.ownFilters')}
            maxWidth={640}
            maxHeight={760}
            padded
            storageKey={storageKey}
            onClose={onClose}
        >
            <ListFilterEditor presets={presets} rows={rows} onChange={onChange} />
        </ConfigModal>
    );
}
