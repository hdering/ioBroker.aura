// Switching display of the time switch (#1073): parsing lastRun/nextRun, value
// texts, "changed by hand" detection, relative times and the target summary.
//
//   node tools/tests/timer-status-logic.mjs
//
// No dev server needed: the util is pure, so it is bundled with esbuild and run directly.
import { build } from 'esbuild';
import { pathToFileURL } from 'node:url';
import { join } from 'node:path';
import { mkdirSync, rmSync } from 'node:fs';

const cache = join(process.cwd(), 'node_modules', '.cache');
mkdirSync(cache, { recursive: true });
const bundle = join(cache, `aura-timer-status-${process.pid}.mjs`);
await build({
    stdin: {
        contents: "export * from './src-vis/utils/timerStatus.ts';",
        resolveDir: process.cwd(),
        loader: 'ts',
    },
    bundle: true,
    platform: 'node',
    format: 'esm',
    outfile: bundle,
    logLevel: 'warning',
});
const S = await import(pathToFileURL(bundle).href);
rmSync(bundle, { force: true });

const results = [];
const eq = (name, got, want) =>
    results.push({
        name,
        ok: JSON.stringify(got) === JSON.stringify(want),
        detail: `got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`,
    });

const NOW = new Date(2026, 9, 7, 12, 0).getTime(); // Wed
const t = (days, h, m) => new Date(2026, 9, 7 + days, h, m).getTime();

// parseTimerRun
eq('empty → null', S.parseTimerRun(''), null);
eq('garbage → null', S.parseTimerRun('{nope'), null);
eq('no ts → null', S.parseTimerRun('{"value":true}'), null);
eq('valid JSON', S.parseTimerRun(JSON.stringify({ ts: 5, eventId: 'a', label: '', value: 21, source: 'restore' })), {
    ts: 5,
    eventId: 'a',
    label: null,
    value: 21,
    source: 'restore',
});
eq('unknown source → event', S.parseTimerRun({ ts: 5, source: 'x' }).source, 'event');

// formatTimerValue
eq('true → Ein', S.formatTimerValue(true), 'Ein');
eq('"false" → Aus', S.formatTimerValue('false'), 'Aus');
eq('number + unit', S.formatTimerValue(21, { unit: '°C' }), '21 °C');
eq('decimal comma', S.formatTimerValue(20.5, { unit: '°C' }), '20,5 °C');
eq('states label', S.formatTimerValue(2, { states: { 2: 'Komfort' } }), 'Komfort');
eq('nothing → dash', S.formatTimerValue(undefined), '—');

// sameTimerValue / isManualOverride
eq('"21" == 21', S.sameTimerValue('21', 21), true);
eq('1 == true', S.sameTimerValue(1, true), true);
eq('false != true', S.sameTimerValue(false, true), false);
const last = { ts: NOW, eventId: 'a', label: null, value: true, source: 'event' };
eq('same value → not manual', S.isManualOverride(last, true, NOW + 60000), false);
eq('other value later → manual', S.isManualOverride(last, false, NOW + 60000), true);
eq('device echo within grace → not manual', S.isManualOverride(last, false, NOW + 1000), false);
eq('changed before the switching → not manual', S.isManualOverride(last, false, NOW - 60000), false);
eq('no lastRun → not manual', S.isManualOverride(null, false, NOW), false);

// formatRunTime
eq('today', S.formatRunTime(t(0, 7, 5), NOW), '07:05');
eq('yesterday', S.formatRunTime(t(-1, 22, 0), NOW), 'gestern 22:00');
eq('tomorrow', S.formatRunTime(t(1, 6, 30), NOW), 'morgen 06:30');
eq('this week → weekday', S.formatRunTime(t(3, 9, 0), NOW), 'Sa 09:00');
eq('far → date', S.formatRunTime(t(10, 8, 0), NOW), '17.10. 08:00');

// formatRun
eq('run text', S.formatRun({ ...last, ts: t(0, 7, 0) }, undefined, NOW), '07:00 → Ein');
eq(
    'exception run',
    S.formatRun(
        { ts: t(1, 0, 0), eventId: null, label: 'vacation exception', value: 16, source: 'exception' },
        { unit: '°C' },
        NOW,
    ),
    'morgen 00:00 → 16 °C · Urlaub',
);
eq('announce-only run has no value', S.formatRun({ ...last, value: null, ts: t(0, 8, 0) }, undefined, NOW), '08:00');

// summarizeTargets
eq('none', S.summarizeTargets([]), null);
eq('one switch', S.summarizeTargets([true]), { kind: 'on', text: 'Ein' });
eq('several switches', S.summarizeTargets([true, false, true]), { kind: 'on', text: '2/3 ein' });
eq('all off', S.summarizeTargets([false, false]), { kind: 'off', text: '0/2 ein' });
eq('numbers', S.summarizeTargets([21, 19], { unit: '°C' }), { kind: 'other', text: '21 °C +1' });

// ── Folded header (#1075) ─────────────────────────────────────────────────────
eq('timerTargets: trimmed, de-duplicated', S.timerTargets({ targetDp: ' a ', extraTargetDps: ['b', 'a', ''] }), [
    'a',
    'b',
]);
eq('timerTargets: none', S.timerTargets(undefined), []);
eq('timerRunIds', S.timerRunIds({ stateBaseId: 'aura.0.timers.k1' }, 'aura.1'), {
    lastRunId: 'aura.1.timers.k1.lastRun',
    lastSkipId: 'aura.1.timers.k1.lastSkip',
    nextRunId: 'aura.1.timers.k1.nextRun',
});
eq('timerRunIds: no id yet', S.timerRunIds({}, 'aura.0'), { lastRunId: '', lastSkipId: '', nextRunId: '' });
const nxt = { ts: t(1, 6, 30), eventId: 'e', label: null, value: true, source: 'exception' };
eq('formatRunShort drops the reason', S.formatRunShort(nxt, undefined, NOW), 'morgen 06:30 → Ein');
const base = {
    targetValues: [true],
    primaryVal: true,
    primaryLc: 0,
    lastRun: null,
    nextRun: nxt,
    enabled: true,
    now: NOW,
};
eq('header target: on', S.timerHeaderValue('timer:target', base), { text: 'Ein', color: 'var(--accent-green)' });
eq(
    'header target: nothing yet → null',
    S.timerHeaderValue('timer:target', { ...base, targetValues: [undefined] }),
    null,
);
eq(
    'header target: hand when changed by hand',
    S.timerHeaderValue('timer:target', {
        ...base,
        targetValues: [true],
        primaryVal: true,
        primaryLc: t(0, 11, 0),
        lastRun: { ts: t(0, 7, 0), eventId: 'e', label: null, value: false, source: 'event' },
    })?.icon,
    'lucide:hand',
);
eq('header next', S.timerHeaderValue('timer:next', base), { text: 'morgen 06:30 → Ein', icon: 'lucide:clock' });
eq('header next: none planned → null', S.timerHeaderValue('timer:next', { ...base, nextRun: null }), null);
eq('header next: master off', S.timerHeaderValue('timer:next', { ...base, enabled: false })?.text, 'Pausiert');
eq('header last: none → null', S.timerHeaderValue('timer:last', base), null);
eq('header enabled', S.timerHeaderValue('timer:enabled', base)?.text, 'Automatik an');
eq('header unknown key', S.timerHeaderValue('timer:nope', base), null);

// Conditions per event (#1107): lastSkip and the conditional nextRun.
const skip = { ts: t(0, 7, 0), eventId: 'e', label: null, value: null, source: 'skipped' };
const ran = { ts: t(0, 6, 0), eventId: 'e', label: null, value: true, source: 'event' };
eq('parse: skipped source', S.parseTimerRun(JSON.stringify(skip))?.source, 'skipped');
eq('parse: conditional kept', S.parseTimerRun(JSON.stringify({ ...ran, conditional: true }))?.conditional, true);
eq('parse: no conditional flag when absent', 'conditional' in S.parseTimerRun(JSON.stringify(ran)), false);
eq('latestRun: later skip wins', S.latestRun(ran, skip)?.source, 'skipped');
eq('latestRun: later write wins', S.latestRun({ ...ran, ts: t(0, 8, 0) }, skip)?.source, 'event');
eq('latestRun: only lastRun', S.latestRun(ran, null)?.source, 'event');
eq('format: skipped', S.formatRun(skip, undefined, NOW), '07:00 · übersprungen – Bedingung nicht erfüllt');
// Catch-up / follow (#1107 step 2): waiting skip, late write, switch by condition.
const waiting = { ...skip, waitUntil: t(0, 23, 0) };
eq('parse: waitUntil kept', S.parseTimerRun(JSON.stringify(waiting))?.waitUntil, t(0, 23, 0));
eq('parse: no waitUntil when absent', 'waitUntil' in S.parseTimerRun(JSON.stringify(skip)), false);
eq('format: waiting', S.formatRun(waiting, undefined, NOW), '07:00 · wartet auf Bedingung bis 23:00');
eq('parse: catch-up source', S.parseTimerRun(JSON.stringify({ ...ran, source: 'catch-up' }))?.source, 'catch-up');
eq('format: caught up', S.formatRun({ ...ran, source: 'catch-up' }, undefined, NOW), '06:00 → Ein · nachgeholt');
eq(
    'format: by condition',
    S.formatRun({ ...ran, value: false, source: 'condition' }, undefined, NOW),
    '06:00 → Aus · Bedingung geändert',
);
eq(
    'header last: waiting shown with hourglass',
    S.timerHeaderValue('timer:last', { ...base, lastRun: ran, lastSkip: waiting }),
    { text: '07:00 wartet', icon: 'lucide:hourglass' },
);
eq(
    'format: conditional next',
    S.formatRun({ ...ran, conditional: true }, undefined, NOW),
    '06:00 → Ein · nur wenn Bedingung erfüllt',
);
eq(
    'header last: later skip shown with ban',
    S.timerHeaderValue('timer:last', { ...base, lastRun: ran, lastSkip: skip }),
    { text: '07:00 übersprungen', icon: 'lucide:ban' },
);
eq(
    'header target: skip does not count as a write for the hand',
    S.timerHeaderValue('timer:target', {
        ...base,
        targetValues: [true],
        primaryVal: true,
        primaryLc: t(0, 6, 30),
        lastRun: ran,
        lastSkip: skip,
    })?.icon,
    undefined,
);

const failed = results.filter((r) => !r.ok);
for (const r of results) console.log(`${r.ok ? '  ok ' : 'FAIL '} ${r.name}${r.ok ? '' : ` — ${r.detail}`}`);
console.log(`timer-status-logic: ${results.length - failed.length}/${results.length} passed`);
process.exit(failed.length ? 1 : 0);
