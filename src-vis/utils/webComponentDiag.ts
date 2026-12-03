/**
 * What the diagnostics report (?diag=1) says about the web components on the page.
 *
 * A component that is loaded and draws but stays invisible (Visu app 1.4.2 on iOS 15,
 * forum: shown via the old port's hand-over, empty when opened on <web>/aura/ directly)
 * cannot be inspected on such a device: no console, no Web Inspector before iOS 16.4.
 * So the report names what the element looked like when it was mounted and what it
 * looks like now - size, visibility, content - next to what the browser supports.
 */

interface MountSnapshot {
    /** ms since page load */
    at: number;
    /** the element's box when it got ready, and one frame later */
    rect: string;
    nextFrame: string;
    /** the window at that moment - an app's web view may still be 0 wide */
    viewport: string;
}

const mounts = new WeakMap<Element, MountSnapshot>();

function box(el: Element): string {
    const r = el.getBoundingClientRect();
    return `${Math.round(r.width)}x${Math.round(r.height)}`;
}

/** Remember the element's box at the moment it got ready (and one frame later). */
export function recordWebComponentMount(el: Element): void {
    const snap: MountSnapshot = {
        at: Math.round(performance.now()),
        rect: box(el),
        nextFrame: '?',
        viewport: `${innerWidth}x${innerHeight}`,
    };
    mounts.set(el, snap);
    requestAnimationFrame(() => {
        snap.nextFrame = box(el);
    });
}

function supports(decl: string): string {
    try {
        return CSS.supports(decl) ? 'yes' : 'NO';
    } catch {
        return '?';
    }
}

function style(el: Element): string {
    const cs = getComputedStyle(el);
    return `display ${cs.display}, visibility ${cs.visibility}, opacity ${cs.opacity}, overflow ${cs.overflow}`;
}

function text(node: ParentNode | null): string {
    const t = (node?.textContent || '').replace(/\s+/g, ' ').trim();
    return t ? `"${t.slice(0, 80)}"` : '(none)';
}

/** The report section: one block per web component element in a widget. */
export function collectWebComponents(): string[] {
    const out: string[] = [];
    out.push(
        `CSS: container-type ${supports('container-type: size')}, cqmin ${supports('width: 1cqmin')}, ` +
            `:has ${supports('selector(:has(a))')}`,
    );
    out.push(
        `viewport now: ${innerWidth}x${innerHeight}, visualViewport ${
            window.visualViewport
                ? `${Math.round(window.visualViewport.width)}x${Math.round(window.visualViewport.height)}`
                : 'none'
        }`,
    );
    const hosts = [...document.querySelectorAll('.aura-widget-value')];
    const elements = hosts
        .map((h) => [...h.children].find((c) => c.localName.includes('-')))
        .filter((el): el is Element => !!el);
    out.push(`web component elements: ${elements.length}`);
    elements.slice(0, 8).forEach((el) => {
        const card = el.closest('[data-aura-widget]');
        const id = card?.getAttribute('data-aura-widget') ?? '?';
        const shadow = (el as HTMLElement).shadowRoot;
        const content: ParentNode = shadow ?? el;
        const first = content.firstElementChild;
        const mount = mounts.get(el);
        out.push(`  <${el.localName}> #${id} defined ${customElements.get(el.localName) ? 'yes' : 'NO'}`);
        out.push(`    box now ${box(el)}, host ${el.parentElement ? box(el.parentElement) : '?'}, ${style(el)}`);
        out.push(
            mount
                ? `    at mount (+${mount.at} ms): box ${mount.rect}, next frame ${mount.nextFrame}, viewport ${mount.viewport}`
                : '    at mount: not recorded',
        );
        out.push(
            `    ${shadow ? 'shadow root' : 'light DOM'}: ${content.childNodes.length} nodes, ` +
                `${content.querySelectorAll('*').length} elements, text ${text(content)}`,
        );
        if (first) out.push(`    first child <${first.localName}> box ${box(first)}, ${style(first)}`);
        const sock = (el as { socket?: unknown }).socket;
        out.push(`    socket set: ${sock ? 'yes' : 'NO'}`);
    });
    return out;
}

/** Errors and warnings since page load - on a device without a console the report is the only place to see them. */
const MAX_LOGGED = 30;
const logged: string[] = [];

function note(kind: string, args: unknown[]): void {
    const msg = args
        .map((a) => (a instanceof Error ? `${a.name}: ${a.message}` : typeof a === 'string' ? a : safeJson(a)))
        .join(' ')
        .replace(/\s+/g, ' ')
        .slice(0, 200);
    logged.push(`+${Math.round(performance.now())} ms ${kind} ${msg}`);
    if (logged.length > MAX_LOGGED) logged.shift();
}

function safeJson(v: unknown): string {
    try {
        return JSON.stringify(v) ?? String(v);
    } catch {
        return String(v);
    }
}

/** Start keeping errors and warnings (once, at startup). */
export function installDiagErrorLog(): void {
    const origError = console.error.bind(console);
    const origWarn = console.warn.bind(console);
    console.error = (...args: unknown[]) => {
        note('error', args);
        origError(...args);
    };
    console.warn = (...args: unknown[]) => {
        note('warn', args);
        origWarn(...args);
    };
    addEventListener('error', (e) => note('uncaught', [e.error ?? e.message]));
    addEventListener('unhandledrejection', (e) => note('rejection', [e.reason]));
}

/** The report section with the kept errors and warnings. */
export function collectErrorLog(): string[] {
    return logged.length ? [...logged] : ['none'];
}
