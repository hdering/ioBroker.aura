'use strict';

/**
 * The user's own icons (#1064).
 *
 * Files the user uploads in the icon picker (or drops into the ioBroker file
 * manager) live in this instance's meta storage `<ns>.icons`, e.g.
 * `aura.0.icons/meltem/stufe-1.svg`. lib/adapterIcons.js offers that storage as
 * one more icon set, `aura`, so the id is `iob:aura/meltem/stufe-1.svg` and
 * everything an adapter icon can do — tinting, `#original`, the picker, the MCP
 * lookup — works for them unchanged.
 *
 * Writing goes through `sendTo <ns> customIcons` instead of the socket's own
 * writeFile: the adapter checks name, type and size, and bumps the revision the
 * set listing is cached by, so a fresh upload shows up at once.
 *
 *     { action: 'put', path, data: <base64>, overwrite? } → { ok, path } | { ok: false, error: 'exists' | … }
 *     { action: 'delete', path }                         → { ok }
 */

const path = require('node:path');

/** Set id of the own icons — the `<adapter>` part of `iob:<adapter>/<path>`. */
const CUSTOM_ICON_SET = 'aura';
/** Sub-object of the instance whose file storage holds them. */
const CUSTOM_ICON_DIR = 'icons';

const MIME = { '.svg': 'image/svg+xml', '.png': 'image/png', '.gif': 'image/gif', '.webp': 'image/webp' };
/** Same limit as an adapter set's file — the picker shows hundreds at once. */
const MAX_BYTES = 512 * 1024;
/** `folder/sub/file.svg` at most. */
const MAX_SEGMENTS = 3;
const SEGMENT_RE = /^[A-Za-z0-9äöüÄÖÜß _().+-]+$/;

/**
 * @param {string} ns instance namespace (`aura.0`)
 * @returns {string} meta object holding the files (`aura.0.icons`)
 */
function customIconsNamespace(ns) {
    return `${ns}.${CUSTOM_ICON_DIR}`;
}

/**
 * A storage path the user may write: up to three plain segments, an image
 * extension, nothing hidden, no traversal.
 *
 * @param {unknown} p path below `<ns>.icons`
 * @returns {string|null} the normalised path, or null when it is not allowed
 */
function cleanIconPath(p) {
    if (typeof p !== 'string') {
        return null;
    }
    const parts = p
        .replace(/\\/g, '/')
        .split('/')
        .map((s) => s.trim())
        .filter(Boolean);
    if (!parts.length || parts.length > MAX_SEGMENTS) {
        return null;
    }
    if (parts.some((s) => s.startsWith('.') || !SEGMENT_RE.test(s) || s.length > 120)) {
        return null;
    }
    const out = parts.join('/');
    return MIME[path.extname(out).toLowerCase()] ? out : null;
}

/**
 * Whether the bytes are what the extension says — an upload named `.svg` that
 * is not an SVG would only ever render as a blank tile.
 *
 * @param {Buffer} buf file content
 * @param {string} ext lower-case extension with the dot
 */
function looksLike(buf, ext) {
    if (ext === '.png') {
        return buf.length > 8 && buf.readUInt32BE(0) === 0x89504e47;
    }
    if (ext === '.gif') {
        return buf.subarray(0, 4).toString('latin1') === 'GIF8';
    }
    if (ext === '.webp') {
        return buf.subarray(0, 4).toString('latin1') === 'RIFF' && buf.subarray(8, 12).toString('latin1') === 'WEBP';
    }
    // SVG: text with an <svg root somewhere in the first KBs (after an XML
    // declaration, comments or a doctype).
    return /<svg[\s>]/i.test(buf.subarray(0, 4096).toString('utf8'));
}

/**
 * @param {object} opts
 * @param {object} opts.adapter running adapter (namespace, writeFileAsync, delFileAsync, readDirAsync)
 */
function createCustomIcons({ adapter }) {
    const ns = customIconsNamespace(adapter.namespace);
    const bump = () => {
        adapter._customIconsRev = (adapter._customIconsRev || 0) + 1;
    };

    async function exists(file) {
        const slash = file.lastIndexOf('/');
        const dir = slash > 0 ? file.slice(0, slash) : '';
        const name = file.slice(slash + 1);
        try {
            const entries = (await adapter.readDirAsync(ns, dir)) || [];
            return entries.some((e) => !e.isDir && e.file === name);
        } catch {
            return false;
        }
    }

    async function put(m) {
        const file = cleanIconPath(m.path);
        if (!file) {
            return { ok: false, error: 'invalid path' };
        }
        if (typeof m.data !== 'string' || !m.data) {
            return { ok: false, error: 'no data' };
        }
        const buf = Buffer.from(m.data.replace(/^data:[^,]*,/, ''), 'base64');
        if (!buf.length) {
            return { ok: false, error: 'no data' };
        }
        if (buf.length > MAX_BYTES) {
            return { ok: false, error: 'too large', max: MAX_BYTES };
        }
        if (!looksLike(buf, path.extname(file).toLowerCase())) {
            return { ok: false, error: 'not an image' };
        }
        if (!m.overwrite && (await exists(file))) {
            return { ok: false, error: 'exists', path: file };
        }
        await adapter.writeFileAsync(ns, file, buf);
        bump();
        return { ok: true, path: file };
    }

    async function remove(m) {
        const file = cleanIconPath(m.path);
        if (!file) {
            return { ok: false, error: 'invalid path' };
        }
        try {
            await adapter.delFileAsync(ns, file);
        } catch (e) {
            if (!/not exist|not found|ENOENT/i.test(String(e && e.message))) {
                throw e;
            }
        }
        bump();
        return { ok: true };
    }

    return {
        /**
         * @param {object} m message of `sendTo <ns> customIcons`
         * @returns {Promise<object>} the answer
         */
        async handleMessage(m) {
            const msg = m || {};
            if (msg.action === 'put') {
                return put(msg);
            }
            if (msg.action === 'delete') {
                return remove(msg);
            }
            return { ok: false, error: 'unknown action' };
        },
    };
}

module.exports = {
    CUSTOM_ICON_SET,
    CUSTOM_ICON_DIR,
    customIconsNamespace,
    cleanIconPath,
    createCustomIcons,
};
