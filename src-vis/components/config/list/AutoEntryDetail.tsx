import { useState } from 'react';
import { Plus, X } from 'lucide-react';
import type { WidgetConfig } from '../../../types';
import type { AutoListEntry } from '../../widgets/AutoListWidget';
import { ColorField, DetailSection, pinSwitchIconSize } from './listFieldUi';
import { ValueTransformButton } from '../ValueTransformButton';
import { EntryControlsConfig, entryDisplayTypeLabel } from '../EntryControlsConfig';
import { usesOnOffLabels } from '../../widgets/entryControls';
import { RowClickEntryField } from '../RowClickSection';
import { ElementConditionEditor, ROW_TARGETS } from '../ElementConditionEditor';
import { IconPickerModal } from '../IconPickerModal';
import { lucidePascalToIconify } from '../../../utils/iconifyLoader';
import { SubDpFields } from './SubDpFields';
import { EntryThresholdsFields } from './EntryThresholdsFields';
import { ValueFormatRow } from '../ValueFormatRow';
import { lookupDatapointEntry } from '../../../hooks/useDatapointList';
import { ListFontSizeFields } from '../ListFontSizeFields';
import { useT } from '../../../i18n';
import type { EntrySubDp } from '../../widgets/EntrySubLine';
import type { EntryControlConfig } from '../../widgets/entryControls';
import { applyListDisplay } from '../../../utils/listDisplayDefaults';
import { isStampSub } from '../../../utils/subDpStamp';
import { AuraIcon } from '../../common/AuraIcon';

function toIconifyId(name: string): string {
    return name.includes(':') ? name : lucidePascalToIconify(name);
}

/**
 * Everything that configures ONE entry of the dynamic list - the block that used to
 * live inside the accordion row. Extracted so the datapoint dialog can show it as a
 * detail pane next to the entry list; the accordion chrome stays with the caller.
 *
 * Must stay a module-level component, see StaticEntryDetail for why.
 */
export function AutoEntryDetail({
    entry,
    listConfig,
    onUpdate,
}: {
    entry: AutoListEntry;
    /** The list widget itself - the per-row action editor needs it for its pickers. */
    listConfig: WidgetConfig;
    onUpdate: (patch: Partial<AutoListEntry>) => void;
}) {
    const t = useT();
    const [iconPickerOpen, setIconPickerOpen] = useState(false);
    // The list can carry a conversion of its own; "Keine" must then mean "off here",
    // not "unset" (which would inherit it again).
    const listOpts = (listConfig.options ?? {}) as Record<string, unknown>;
    // The list-wide display (dialog → tab "Darstellung") applies to every row that
    // picked none of its own. Everything below reads the display this row ends up
    // with, so the on/off fields show up for an inherited switch too.
    const listDisplay = listOpts.entryDisplay as EntryControlConfig | undefined;
    const inheritedType = entry.displayType ? undefined : listDisplay?.displayType;
    const effective = applyListDisplay(entry, listDisplay);
    // AN/AUS colors only apply to a switch entry; hide for Auto/slider/value/shutter/…
    const dt = effective.displayType ?? 'auto';
    const isSwitch = dt === 'switch';
    // Time formatting is part of the value text — the other display types either
    // bring their own (Datum/Zeit) or render a control instead of a value.
    const allowTimeFormat = dt === 'auto' || dt === 'value';
    const listHasTransform =
        listOpts.valueTransform !== undefined ||
        listOpts.valueFactor !== undefined ||
        listOpts.valueTimeFormat !== undefined;
    // The on/off label pair is only ever read for boolean-ish entries.
    const showOnOffLabels = usesOnOffLabels(effective, lookupDatapointEntry(entry.id)?.type);
    // The row icon may come from the list itself (dialog → tab "Icon"), the size of it
    // stays per row — the widget reads `cIcon.iconSize ?? entry.iconSize ?? entryIconSize`.
    // So the size field belongs next to an inherited icon as well (issue #616), else a
    // row that draws the list icon has no reachable size at all.
    const listIcon = listOpts.entryIcon as string | undefined;
    const listIconSize = listOpts.entryIconSize as number | undefined;
    const shownIcon = entry.icon ?? listIcon;
    // Second line: this entry's own datapoints replace the list-wide template, so the
    // section says which of the two is in effect here.
    const subDpCount = (entry.subDps ?? []).filter((s) => !!s?.id || isStampSub(s)).length;
    const templateCount = ((listOpts.subDpTemplate as EntrySubDp[] | undefined) ?? []).filter(
        (s) => !!s?.id || isStampSub(s),
    ).length;
    const iSty = {
        background: 'var(--app-bg)',
        color: 'var(--text-primary)',
        border: '1px solid var(--app-border)',
    } as React.CSSProperties;
    const iCls = 'w-full text-[10px] rounded px-2 py-0.5 focus:outline-none font-mono';

    return (
        <>
            <DetailSection title={t('cfg.list.autoEntry.secDatapoint')}>
                {/* Same field as the value widget's datapoint row - read-only here, the
                    id comes from the discovery. Wraps instead of truncating: the pane is
                    wide enough for the whole path, and a cut-off id is unusable. */}
                <div className="flex items-start gap-1">
                    <div
                        className="flex-1 min-w-0 text-xs rounded-lg px-2.5 py-2 font-mono break-all select-text"
                        style={iSty}
                        title={entry.id}
                    >
                        {entry.id}
                    </div>
                    <ValueTransformButton
                        factor={entry.valueFactor}
                        offset={entry.valueOffset}
                        presetId={entry.valueTransform}
                        expr={entry.valueExpr}
                        allowExpr
                        timeFormat={entry.valueTimeFormat}
                        timePattern={entry.valueTimePattern}
                        allowTimeFormat={allowTimeFormat}
                        autoUnit={entry.valueAutoUnit}
                        autoUnitDecimals={entry.valueAutoUnitDecimals}
                        inheritedAutoUnit={listOpts.valueAutoUnit === true}
                        explicitNone={listHasTransform}
                        dpId={entry.id}
                        onPatch={onUpdate}
                        // The path field grows with the id, so stretching the button
                        // with it would blow it up. Pin it to one field line instead:
                        // py-2 + text-xs line-height + border.
                        className="h-[34px]"
                    />
                </div>
            </DetailSection>

            <DetailSection title={t('cfg.list.autoEntry.secLabel')}>
                {/* Icon (kompakt) + Bezeichnung + Einheit in einer Zeile */}
                <div className="flex items-end gap-1.5">
                    <div className="shrink-0">
                        <label className="text-[9px] block mb-0.5" style={{ color: 'var(--text-secondary)' }}>
                            {t('wf.edit.icon')}
                        </label>
                        <div className="relative" style={{ width: 40 }}>
                            <button
                                onClick={() => setIconPickerOpen(true)}
                                title={
                                    entry.icon ||
                                    (listIcon
                                        ? t('cfg.list.autoEntry.listIconTitle', { icon: listIcon })
                                        : t('cfg.list.autoEntry.chooseIcon'))
                                }
                                className="w-full flex items-center justify-center rounded hover:opacity-80"
                                style={{ ...iSty, height: 23 }}
                            >
                                {entry.icon ? (
                                    <AuraIcon icon={toIconifyId(entry.icon)} width={15} height={15} />
                                ) : listIcon ? (
                                    /* The list icon this row draws — faint, because it is not this
                                       row's own; picking one here replaces it for this row. */
                                    <AuraIcon
                                        icon={toIconifyId(listIcon)}
                                        width={15}
                                        height={15}
                                        style={{ opacity: 0.45 }}
                                    />
                                ) : (
                                    <Plus size={13} style={{ color: 'var(--text-secondary)', opacity: 0.6 }} />
                                )}
                            </button>
                            {entry.icon && (
                                <button
                                    onClick={() => onUpdate({ icon: undefined })}
                                    title={t('cfg.list.autoEntry.removeIcon')}
                                    className="absolute -top-1 -right-1 flex items-center justify-center rounded-full hover:opacity-80"
                                    style={{
                                        width: 13,
                                        height: 13,
                                        background: 'var(--app-bg)',
                                        border: '1px solid var(--app-border)',
                                        color: 'var(--text-secondary)',
                                    }}
                                >
                                    <X size={8} />
                                </button>
                            )}
                        </div>
                    </div>
                    {shownIcon && (
                        <div className="w-11 shrink-0">
                            <label className="text-[9px] block mb-0.5" style={{ color: 'var(--text-secondary)' }}>
                                px
                            </label>
                            <input
                                type="number"
                                min={8}
                                max={64}
                                className={iCls}
                                style={iSty}
                                placeholder={String(listIconSize ?? 13)}
                                title={t('cfg.list.autoEntry.iconSizePx')}
                                value={entry.iconSize ?? ''}
                                onChange={(e) =>
                                    onUpdate({
                                        iconSize: e.target.value === '' ? undefined : Number(e.target.value),
                                        ...pinSwitchIconSize(effective, isSwitch),
                                    })
                                }
                            />
                        </div>
                    )}
                    <div className="flex-1 min-w-0">
                        <label className="text-[9px] block mb-0.5" style={{ color: 'var(--text-secondary)' }}>
                            {t('endpoints.dp.label')}
                        </label>
                        <input
                            className={iCls}
                            style={iSty}
                            placeholder={t('autolist.auto')}
                            value={entry.label ?? ''}
                            onChange={(e) => onUpdate({ label: e.target.value || undefined })}
                        />
                    </div>
                </div>
                {/* Einheit + Nachkommastellen + Trennzeichen dieser Zeile. Ohne eigene
                    Angabe gilt die Vorgabe der Liste (Optionen-Panel). */}
                <ValueFormatRow
                    unit={entry.unit}
                    unitPlaceholder={t('endpoints.dp.unitPh')}
                    onUnitChange={(v) => onUpdate({ unit: v })}
                    decimals={entry.decimals}
                    numberFormat={entry.numberFormat}
                    onChange={onUpdate}
                    inputClassName={iCls}
                    inputStyle={iSty}
                    compact
                />
                <ListFontSizeFields
                    name={entry.fontSize}
                    value={entry.valueFontSize}
                    placeholderName={
                        listConfig?.options?.labelFontSize ? String(listConfig.options.labelFontSize) : undefined
                    }
                    placeholderValue={
                        listConfig?.options?.valueFontSize ? String(listConfig.options.valueFontSize) : undefined
                    }
                    onChange={(p) => onUpdate('name' in p ? { fontSize: p.name } : { valueFontSize: p.value })}
                    inputClassName={iCls}
                    inputStyle={iSty}
                />
            </DetailSection>

            <DetailSection
                title={t('cfg.list.autoEntry.secDisplay')}
                badge={
                    inheritedType
                        ? t('cfg.list.autoEntry.fromList', { type: entryDisplayTypeLabel(inheritedType) })
                        : entryDisplayTypeLabel(entry.displayType)
                }
            >
                {inheritedType && (
                    <p className="text-[9px] leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                        {t('cfg.list.autoEntry.inheritsDisplay')}
                    </p>
                )}
                <EntryControlsConfig
                    entry={entry}
                    onUpdate={onUpdate}
                    hideLabel
                    autoLabel={
                        inheritedType
                            ? t('cfg.list.autoEntry.likeList', { type: entryDisplayTypeLabel(inheritedType) })
                            : undefined
                    }
                />
                {showOnOffLabels && (
                    <div className="grid grid-cols-2 gap-1.5">
                        <div>
                            <label className="text-[9px] block mb-0.5" style={{ color: 'var(--text-secondary)' }}>
                                {t('autolist.trueText')}
                            </label>
                            <input
                                className={iCls}
                                style={iSty}
                                placeholder={t('toggle.onCaps')}
                                value={entry.trueLabel ?? ''}
                                onChange={(e) => onUpdate({ trueLabel: e.target.value || undefined })}
                            />
                        </div>
                        <div>
                            <label className="text-[9px] block mb-0.5" style={{ color: 'var(--text-secondary)' }}>
                                {t('autolist.falseText')}
                            </label>
                            <input
                                className={iCls}
                                style={iSty}
                                placeholder={t('toggle.offCaps')}
                                value={entry.falseLabel ?? ''}
                                onChange={(e) => onUpdate({ falseLabel: e.target.value || undefined })}
                            />
                        </div>
                    </div>
                )}
                {isSwitch && (
                    <div className="grid grid-cols-2 gap-1.5">
                        <ColorField
                            label={t('cfg.list.autoEntry.textOn')}
                            value={entry.activeColor}
                            fallback="#22c55e"
                            onChange={(v) => onUpdate({ activeColor: v })}
                        />
                        <ColorField
                            label={t('cfg.list.autoEntry.textOff')}
                            value={entry.inactiveColor}
                            fallback="#94a3b8"
                            onChange={(v) => onUpdate({ inactiveColor: v })}
                        />
                        <ColorField
                            label={t('cfg.list.autoEntry.bgOn')}
                            value={entry.activeBg}
                            fallback="#22c55e"
                            onChange={(v) => onUpdate({ activeBg: v })}
                        />
                        <ColorField
                            label={t('cfg.list.autoEntry.bgOff')}
                            value={entry.inactiveBg}
                            fallback="#1f2937"
                            onChange={(v) => onUpdate({ inactiveBg: v })}
                        />
                    </div>
                )}
            </DetailSection>

            <DetailSection
                title={t('cfg.list.autoEntry.secSubLine')}
                badge={
                    subDpCount > 0
                        ? `${subDpCount} DP`
                        : templateCount > 0
                          ? t('cfg.list.autoEntry.templateBadge')
                          : undefined
                }
            >
                <p className="text-[9px]" style={{ color: 'var(--text-secondary)', opacity: 0.65 }}>
                    {templateCount > 0 && subDpCount === 0
                        ? t(
                              templateCount === 1
                                  ? 'cfg.list.autoEntry.templateAppliesOne'
                                  : 'cfg.list.autoEntry.templateAppliesMany',
                              { count: templateCount },
                          )
                        : t('cfg.list.autoEntry.subLineHint')}
                </p>
                <SubDpFields
                    subDps={entry.subDps ?? []}
                    mainDpId={entry.id}
                    listHasTransform={listHasTransform}
                    listAutoUnit={listOpts.valueAutoUnit === true}
                    onChange={(next) => onUpdate({ subDps: next })}
                />
            </DetailSection>

            <DetailSection
                title={t('wf.edit.conditions')}
                badge={entry.conditions?.length ? String(entry.conditions.length) : undefined}
            >
                <p className="text-[9px] leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                    {t('cfg.list.autoEntry.condHint')}
                </p>
                <ElementConditionEditor
                    rules={entry.conditions ?? []}
                    onChange={(next) => onUpdate({ conditions: next.length ? next : undefined })}
                    targets={ROW_TARGETS}
                    allowIconSize
                    allowNotify
                    sampleDp={entry.id}
                    ownHint={t('cfg.list.autoEntry.condOwnHint')}
                    intro={t('cfg.list.autoEntry.condIntro')}
                />
            </DetailSection>

            <DetailSection title={t('cfg.list.autoEntry.secThresholds')}>
                <p className="text-[9px]" style={{ color: 'var(--text-secondary)', opacity: 0.65 }}>
                    {t('cfg.list.autoEntry.thresholdsHint')}
                </p>
                <EntryThresholdsFields
                    thresholds={entry.colorThresholds}
                    onChange={(next) => onUpdate({ colorThresholds: next })}
                />
            </DetailSection>

            <DetailSection title={t('cfg.section.behavior')}>
                <RowClickEntryField
                    config={listConfig}
                    value={entry.clickAction}
                    onChange={(next) => onUpdate({ clickAction: next })}
                    popupTitle={entry.popupTitle}
                    onPopupTitleChange={(next) => onUpdate({ popupTitle: next })}
                    titlePlaceholder={
                        (listConfig.options?.rowPopupTitle as string) || entry.label || t('cfg.list.autoEntry.dpNamePh')
                    }
                    popupHideTitle={entry.popupHideTitle}
                    onPopupHideTitleChange={(next) => onUpdate({ popupHideTitle: next })}
                    listHidesTitle={!!listConfig.options?.rowPopupHideTitle}
                />
            </DetailSection>

            {iconPickerOpen && (
                <IconPickerModal
                    current={entry.icon ?? ''}
                    onSelect={(name) => {
                        onUpdate({ icon: name || undefined });
                        setIconPickerOpen(false);
                    }}
                    onClose={() => setIconPickerOpen(false)}
                />
            )}
        </>
    );
}
