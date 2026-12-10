'use strict';

/**
 * The content of the adapter repositories, wherever js-controller keeps it.
 *
 * Up to js-controller 7 each entry of `system.repositories` carries the whole
 * repository in `json`. From js-controller 8 on, `json` is null and the content
 * lies gzipped in the file storage of the meta object `system.repositories.files`,
 * named in `entry.file` (`beta.json.gz`). Reading only `json` then finds no
 * repository at all: no update offers, no web components of adapters that are
 * not installed.
 *
 * The parsed content is cached per file and hash: it is several MB and changes
 * only when admin or the CLI refreshes the repository.
 */

const zlib = require('node:zlib');
const { promisify } = require('node:util');

const gunzip = promisify(zlib.gunzip);

const REPOSITORY_FILES_ID = 'system.repositories.files';

/** @type {Map<string, { key: string, json: Record<string, any> }>} */
const cache = new Map();

/**
 * @param {any} entry one entry of system.repositories.native.repositories
 */
function cacheKey(entry) {
    return `${entry.file}|${entry.hash || ''}|${entry.time || ''}`;
}

/**
 * `system.repositories.native.repositories` with `json` filled in for every
 * repository whose content lies in a file. Entries that still carry `json`
 * (js-controller up to 7) stay as they are; a file that cannot be read leaves
 * `json` null, as if the repository had never been fetched.
 *
 * @param {{ getForeignObjectAsync: (id: string) => Promise<any>, readFileAsync: (id: string, file: string) => Promise<{ file: string | Buffer }>, log?: { debug: (msg: string) => void } }} adapter
 * @returns {Promise<Record<string, any>>}
 */
async function readRepositories(adapter) {
    const obj = await adapter.getForeignObjectAsync('system.repositories');
    const repos = obj?.native?.repositories;
    if (!repos || typeof repos !== 'object') {
        return {};
    }
    /** @type {Record<string, any>} */
    const out = {};
    for (const [name, entry] of Object.entries(repos)) {
        if (!entry || typeof entry !== 'object' || entry.json || typeof entry.file !== 'string' || !entry.file) {
            out[name] = entry;
            continue;
        }
        const key = cacheKey(entry);
        const hit = cache.get(name);
        if (hit && hit.key === key) {
            out[name] = { ...entry, json: hit.json };
            continue;
        }
        try {
            const { file } = await adapter.readFileAsync(REPOSITORY_FILES_ID, entry.file);
            const buffer = typeof file === 'string' ? Buffer.from(file, 'binary') : file;
            const json = JSON.parse((await gunzip(buffer)).toString('utf8'));
            cache.set(name, { key, json });
            out[name] = { ...entry, json };
        } catch (e) {
            adapter.log?.debug(`[repos] cannot read ${REPOSITORY_FILES_ID}/${entry.file}: ${e?.message || e}`);
            out[name] = entry;
        }
    }
    return out;
}

module.exports = { readRepositories, REPOSITORY_FILES_ID };
