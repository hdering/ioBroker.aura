import type { CustomGridDef, WidgetLayout } from '../../types';
import { GridBuilder } from './gridBuilder';
import {
    PRIMARY,
    SECONDARY,
    comp,
    field,
    iconCell,
    iconCol,
    showIconOf,
    showTitleOf,
    titleCell,
    titleRowSize,
    type Opts,
} from './common';

// Time switch (TimerWidget): default, compact. 'status-line' is the default layout's
// "2 aktive / 3 Ereignisse", 'event-list' its list with the add button, 'master' /
// 'master-sm' the master switch, 'events-compact' the compact list, 'countShort' "2/3",
// 'special-days' the button opening the holiday / vacation lists (#785), 'actions' the
// bottom row with add + special-days side by side. Both lists carry that row already.
// 'target-state' is the live value of the target DP (#1073); the status line shows the
// last / next switching once the adapter reported one ('run-line' alone).

export function buildTimerGrid(layout: WidgetLayout, o: Opts): CustomGridDef | null {
    const showTitle = showTitleOf(o);
    const showIcon = showIconOf(o);
    const showMaster = o.showMasterSwitch !== false;
    const showEvents = o.showEvents !== false;
    const showAdd = o.showAddButton !== false;
    const hasSpecialDp = [o.holidaysDp, o.vacationDp].some((v) => typeof v === 'string' && v.trim() !== '');
    const showSpecial = o.showSpecialDaysButton !== false && hasSpecialDp;
    const showState = o.showTargetState !== false;

    switch (layout) {
        case 'default': {
            // [icon] [title ……………] [state] [master]
            // [status line ……………………………]
            // [events + add …………………………]
            const b = new GridBuilder([...(showIcon ? [iconCol(o)] : []), '1fr', 'auto', 'auto']);
            const all = b.colCount;
            b.row(titleRowSize(o), [
                ...(showIcon ? [iconCell()] : []),
                showTitle ? titleCell(o, { color: PRIMARY }) : null,
                showState ? comp('target-state', { align: 'right' }) : null,
                showMaster ? comp('master', { align: 'right', allowOverflow: true }) : null,
            ]);
            b.row('auto', [comp('status-line', { align: 'left', colSpan: all })]);
            if (showEvents) b.row('1fr', [comp('event-list', { align: 'left', valign: 'top', colSpan: all })]);
            else {
                b.row('1fr', []);
                if (showSpecial) b.row('auto', [comp('actions', { colSpan: all })]);
                else if (showAdd) b.row('auto', [comp('add', { colSpan: all })]);
            }
            return b.build();
        }
        case 'compact': {
            // [icon] [title ……] [state | 2/3] [master]
            // [events + add ………………………]
            const b = new GridBuilder([...(showIcon ? [iconCol(o)] : []), '1fr', 'auto', 'auto']);
            const all = b.colCount;
            b.row(titleRowSize(o), [
                ...(showIcon ? [iconCell()] : []),
                showTitle ? titleCell(o, { fontSize: 11, color: PRIMARY }) : null,
                showState
                    ? comp('target-state', { align: 'right' })
                    : field('countShort', { fontSize: 10, color: SECONDARY, align: 'right' }),
                showMaster ? comp('master-sm', { align: 'right', allowOverflow: true }) : null,
            ]);
            if (showEvents) b.row('1fr', [comp('events-compact', { align: 'left', valign: 'top', colSpan: all })]);
            else {
                b.row('1fr', []);
                if (showSpecial) b.row('auto', [comp('special-days-sm', { colSpan: all })]);
            }
            return b.build();
        }
        default:
            return null;
    }
}
