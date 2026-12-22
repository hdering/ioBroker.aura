/**
 * What the adapter reuses of the frontend's list / status logic (lib/widgetPublish.js).
 *
 * Bundled by tools/build/build-shared.mjs into lib/shared/auraShared.js, so a list
 * published to aura.0.lists.<id> filters, sorts and names its rows with the very code
 * the widget renders them with — two copies of the filter engine would drift apart.
 *
 * Only pure modules belong here: anything reaching a store, React or the socket
 * would drag the frontend into the adapter. build-shared.mjs fails on such an import.
 */
export { matchesFilterMode, buildFilterChoices, normalizeFilterMode } from '../../src-vis/utils/listFilter';
export { effectiveSortRules, makeSortComparator } from '../../src-vis/utils/listSort';
export { resolveSubDpTemplate } from '../../src-vis/utils/subDpTemplate';
export { isStampSub } from '../../src-vis/utils/subDpStamp';
export { formatItemName, finishItemName, hasLiveToken } from '../../src-vis/utils/nameFilter';
export { dpTokenRefs, replaceDpTokens, dpValueText, stripDpTokens } from '../../src-vis/utils/dpTokens';
export { splitDpRef, resolveDpValue } from '../../src-vis/utils/dpRef';
export { getRoleDisplay } from '../../src-vis/utils/listEntryDisplay';
export {
    evaluateItem,
    applyLatch,
    countsAsHint,
    isExcludedId,
    compareItems,
    latchEnabled,
    LATCH_CATEGORIES,
} from '../../src-vis/utils/statusOverview';
export {
    parseAnnouncementConfig,
    announcementRunnable,
    announcementDps,
    announcementMatches,
    announcementInWindow,
    announcementLockAllows,
    announcementTextTemplate,
    announcementTextDps,
    renderAnnouncementText,
    announcementPayload,
    announcementSpeaksOnDevices,
    announcementOutputValue,
    announcementOutputPlaysFiles,
    announcementOutputHost,
    announcementFileValues,
    applyAnnouncementClientEdit,
    mergeAnnouncementConfig,
} from '../../src-vis/utils/announcements';
// Statusübersicht discovery in the adapter (lib/statusDiscovery.js, #882).
export { buildDatapointEntries } from '../../src-vis/utils/datapointEntry';
export { discoverStatusCandidates } from '../../src-vis/utils/statusOverview';
export {
    buildDeviceModelIndex,
    buildBatteryLibIndex,
    batteryDeviceTest,
    deviceModelsAbove,
    modelStateIds,
    applyModelStates,
    resolveBatteryType, // tests only (test/status-discovery.test.js)
} from '../../src-vis/utils/batteryLogic';
export { BATTERY_LIBRARY, SNAPSHOT_DATE, SOURCE_VERSION } from '../../src-vis/data/batteryLibrary';
// Dynamische Liste: the periodic sync runs in the adapter (lib/autoListSync.js, #893).
export { discoverFromRows, hasDiscoveryFilter, rowsSearched } from '../../src-vis/utils/autoListDiscovery';
export { autoListSyncRound } from '../../src-vis/utils/autoListSync';
export { findDpHits, applyDpHits, remapPublished, widgetStrings, normalizeQuery } from '../../src-vis/utils/dpReplace';
// Where the dashboards use states, for admin's object browser (lib/stateUsages.js, message getStateUsages).
export { forEachDpField } from '../../src-vis/utils/dpRefs';
export { extractTemplateDpRefs } from '../../src-vis/utils/htmlTemplate';
export { hostsGroupDef } from '../../src-vis/utils/groupTypes';
export { buildPopupSubMap, dpVarMap, substituteWidget } from '../../src-vis/utils/popupPlaceholders';
// Zeitschaltuhr: conditions per event, checked by the adapter at the event (#1107).
export {
    timerEventClauses,
    timerEventHasConditions,
    timerConditionDps,
    timerConditionsMet,
} from '../../src-vis/utils/timerCondition';
// Amortisation (#1093): the adapter publishes the results and records with the price of the moment (lib/paybackPublish.js).
export {
    computePayback,
    counterFactor,
    paybackCounters,
    paybackEnergy,
    paybackCounterKey,
} from '../../src-vis/utils/payback';
