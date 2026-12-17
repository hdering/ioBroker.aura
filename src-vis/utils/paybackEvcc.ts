/**
 * Amortisation (#1093): take what evcc knows.
 *
 * The evcc adapter publishes the grid price (`status.tariffGrid`, dynamic tariffs included),
 * the feed-in tariff (`status.tariffFeedIn`), the grid meter's export as a lifetime counter in
 * kWh (`status.Grid.ReturnEnergy`) and, where its PV meters report it, their energy. Its
 * statistics are about charging the car, not the PV system, so they are not used.
 *
 * Pure: the editor reads the ids and a few values, this decides what goes where.
 */
import type { PaybackCounter, PaybackOptions } from './payback';

/** What evcc filled in, for the editor to say so. */
export type EvccFilled = 'price' | 'feedIn' | 'export' | 'production' | 'currency' | 'track';

export interface EvccPaybackResult {
    patch: Partial<PaybackOptions>;
    filled: EvccFilled[];
    /** evcc has no production counter: the inverters' counters still have to be entered. */
    productionMissing: boolean;
    /** evcc runs a dynamic tariff: recording with the price of the moment makes sense. */
    dynamic: boolean;
}

const EXPORT_PATHS = ['status.Grid.ReturnEnergy', 'status.Grid.returnEnergy', 'status.gridReturnEnergy'];
const CURRENCY: Record<string, string> = { EUR: '€', CHF: 'CHF', USD: '$', GBP: '£', DKK: 'kr', SEK: 'kr', NOK: 'kr' };

/**
 * @param prefix  the instance, `evcc.0`
 * @param ids     the state ids under `<prefix>.status.`
 * @param values  values of some of them: `status.Pv.<n>.title`, `status.pvEnergy`,
 *                `status.currency`, `status.smartCostType` (by full id)
 * @param current the widget's options, so existing counters are kept
 */
export function evccPayback(
    prefix: string,
    ids: string[],
    values: Record<string, unknown>,
    current: PaybackOptions,
): EvccPaybackResult {
    const byLower = new Map(ids.map((id) => [id.toLowerCase(), id]));
    const find = (rel: string) => byLower.get(`${prefix}.${rel}`.toLowerCase());
    const patch: Partial<PaybackOptions> = {};
    const filled: EvccFilled[] = [];

    const price = find('status.tariffGrid');
    if (price) {
        patch.priceDp = price;
        filled.push('price');
    }
    const feedIn = find('status.tariffFeedIn');
    if (feedIn && (current.feedInMode ?? 'tariff') === 'tariff') {
        patch.feedInDp = feedIn;
        filled.push('feedIn');
    }
    const exp = EXPORT_PATHS.map(find).find(Boolean);
    if (exp && (current.feedInMode ?? 'tariff') !== 'zero') {
        patch.exportCounter = { id: current.exportCounter?.id ?? 'export', datapoint: exp, label: 'evcc', unit: 'kWh' };
        filled.push('export');
    }

    // Production: each PV meter's energy, else the sum — only when there is no counter yet.
    const hasProducers = (current.producers ?? []).some((c) => c.datapoint?.trim());
    let productionMissing = !hasProducers;
    if (!hasProducers) {
        const pv: PaybackCounter[] = [];
        for (const id of ids) {
            const m = new RegExp(`^${prefix.replace('.', '\\.')}\\.status\\.Pv\\.(\\d+)\\.energy$`, 'i').exec(id);
            if (!m) continue;
            const title = values[`${prefix}.status.Pv.${m[1]}.title`];
            pv.push({
                id: `evcc-pv${m[1]}`,
                datapoint: id,
                label: typeof title === 'string' && title.trim() ? title.trim() : `PV ${Number(m[1]) + 1}`,
                unit: 'kWh',
            });
        }
        const total = find('status.pvEnergy');
        const totalVal = total ? Number(values[total]) : 0;
        if (pv.length) {
            patch.producers = pv.sort((a, b) => a.id.localeCompare(b.id, undefined, { numeric: true }));
        } else if (total && Number.isFinite(totalVal) && totalVal > 0) {
            patch.producers = [{ id: 'evcc-pv', datapoint: total, label: 'PV (evcc)', unit: 'kWh' }];
        }
        if (patch.producers) {
            filled.push('production');
            productionMissing = false;
        }
    }

    const cur = values[`${prefix}.status.currency`];
    if (typeof cur === 'string' && CURRENCY[cur.toUpperCase()] && !current.currency) {
        patch.currency = CURRENCY[cur.toUpperCase()];
        filled.push('currency');
    }

    const costType = values[`${prefix}.status.smartCostType`];
    const dynamic = typeof costType === 'string' && /dynamic/i.test(costType);
    if (dynamic && price && !current.track) {
        patch.track = true;
        filled.push('track');
    }
    return { patch, filled, productionMissing, dynamic };
}

/** The value ids `evccPayback` wants to know, from the ids found. */
export function evccValueIds(prefix: string, ids: string[]): string[] {
    const want = ids.filter((id) =>
        new RegExp(`^${prefix.replace('.', '\\.')}\\.status\\.Pv\\.\\d+\\.title$`, 'i').test(id),
    );
    for (const rel of ['status.pvEnergy', 'status.currency', 'status.smartCostType']) {
        const id = ids.find((x) => x.toLowerCase() === `${prefix}.${rel}`.toLowerCase());
        if (id) want.push(id);
    }
    return want;
}
