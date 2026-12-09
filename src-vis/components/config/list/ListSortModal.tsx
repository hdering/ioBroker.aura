/** "Sortierung" — the dialog wrapper around ListSortEditor. */
import { ConfigModal } from '../ConfigModal';
import { useT } from '../../../i18n';
import { ListSortEditor } from './ListSortEditor';
import type { ListSortRule } from '../../../utils/listSort';
import type { EditorFilterRow } from './ListFilterEditor';

export function ListSortModal({
    rules,
    rows,
    storageKey,
    hint,
    onChange,
    onClose,
}: {
    rules: ListSortRule[];
    rows: EditorFilterRow[];
    storageKey: string;
    hint?: React.ReactNode;
    onChange: (next: ListSortRule[] | undefined) => void;
    onClose: () => void;
}) {
    const t = useT();
    return (
        <ConfigModal
            title={t('cfg.list.sort.title')}
            maxWidth={640}
            maxHeight={760}
            padded
            storageKey={storageKey}
            onClose={onClose}
        >
            <ListSortEditor rules={rules} rows={rows} hint={hint} onChange={onChange} />
        </ConfigModal>
    );
}
