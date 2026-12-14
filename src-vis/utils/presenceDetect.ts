/**
 * Who is at home (#1089): the per-person presence states an installation keeps — a script's
 * `0_userdata.0.Anwesenheit.Hermann.anwesend` („Hermann zu Hause“), a CCU system variable
 * „Hermann anwesend“, an adapter's `….present`. They are no devices, so the device detection
 * never sees them; this looks at the names.
 *
 * A boolean state counts when its last id segment is a presence word (`anwesend`, `present`,
 * `athome` …) or its name says so („… zu Hause“, „… anwesend“). Motion and presence
 * detectors (role sensor.motion, PRESENCE_DETECTION_*), switches, buttons, script flags and
 * the "someone is home" summary are left out. Pure.
 */
import { objectName, type DetectObject } from './deviceDetect';

export interface PresenceCandidate {
    id: string;
    /** The person: the folder above a generic leaf (`Hermann` of `…Hermann.anwesend`), or the name without „zu Hause“. */
    name: string;
    score: number;
}

const LEAF = /^(anwesend|anwesenheit|present|presence|athome|at_home|ishome|is_home|zuhause|zu_hause|daheim|home)$/i;
const NAME = /\b(zu ?hause|anwesend|daheim|at home|is home|present)\b/i;
/** A summary over everyone, not a person. */
const GROUP = /\b(jemand|niemand|alle|someone|anyone|nobody|everybody|everyone)\b|\s(oder|und|or|and)\s/i;
const SKIP_ID = /PRESENCE_DETECTION|RESET_PRESENCE|\.scriptEnabled\.|\.scriptProblem\.|\.Parameter\./i;

export function findPresence(objects: Record<string, DetectObject>, lang = 'de'): PresenceCandidate[] {
    const out: PresenceCandidate[] = [];
    for (const [id, obj] of Object.entries(objects)) {
        if (obj.type !== 'state' || obj.common?.type !== 'boolean') continue;
        if (SKIP_ID.test(id)) continue;
        const role = String(obj.common?.role ?? '');
        if (/^(sensor\.motion|button|switch|indicator\.(error|maintenance))/.test(role)) continue;
        const parts = id.split('.');
        const leaf = parts[parts.length - 1];
        const name = objectName(obj, lang) ?? '';
        const byLeaf = LEAF.test(leaf);
        if (!byLeaf && !NAME.test(name)) continue;
        if (GROUP.test(leaf) || GROUP.test(name)) continue;
        const person = byLeaf
            ? parts[parts.length - 2]
            : name
                  .replace(NAME, '')
                  .replace(/[\s:–-]+$/, '')
                  .trim() || leaf;
        if (!person || /^\d+$/.test(person)) continue;
        out.push({ id, name: person.replace(/_/g, ' '), score: byLeaf ? 10 : 8 });
    }
    return out.sort((a, b) => a.name.localeCompare(b.name));
}
