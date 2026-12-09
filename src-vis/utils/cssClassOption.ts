/**
 * Own CSS class names of a widget card (#1083): `options.cssClass`, written by the
 * user in the edit dialog ("Erweitert"). Several names separated by spaces or commas;
 * anything that is not a valid class name is dropped, so a typo can never break the
 * card's own classes.
 */
const CLASS_NAME = /^-?[_a-zA-Z][_a-zA-Z0-9-]*$/;

export function parseCssClasses(raw: unknown): string[] {
    if (typeof raw !== 'string') return [];
    const out: string[] = [];
    for (const token of raw.split(/[\s,]+/)) {
        const name = token.replace(/^\./, '');
        if (name && CLASS_NAME.test(name) && !out.includes(name)) out.push(name);
    }
    return out;
}

/** Tokens the user typed that are not usable as a class name (for the editor hint). */
export function invalidCssClasses(raw: unknown): string[] {
    if (typeof raw !== 'string') return [];
    return raw
        .split(/[\s,]+/)
        .map((tok) => tok.replace(/^\./, ''))
        .filter((name) => name && !CLASS_NAME.test(name));
}
