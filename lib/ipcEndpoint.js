'use strict';

/**
 * The local IPC endpoint between Aura's daemon and the web adapter extension
 * (lib/webExtension.js) - a Unix domain socket, on Windows a named pipe (#997).
 *
 * Aura listens there in addition to its TCP port; the extension prefers it and
 * falls back to TCP when it is missing (older Aura, Aura on another host, no
 * permission, Aura not started yet). No port, nothing reachable from outside.
 *
 * Both processes derive the path from the same inputs - the ioBroker data
 * directory and the instance namespace - so no setting and no state has to
 * carry it. An extension loaded from an older version may derive another path;
 * web (every version Aura supports) restarts when an update rewrites the
 * instance object, which loads the current one.
 *
 * The socket is NOT in the ioBroker data directory: the ioBroker backup copies
 * that directory as a whole and fails on a socket with ENXIO (#1141).
 */

const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

/** Unix socket paths are limited to 108 bytes on Linux and 104 on macOS - stay below both. */
const UNIX_PATH_MAX = 100;

/**
 * The ioBroker data directory (`…/iobroker-data`), or null when it cannot be found.
 *
 * @returns {string|null} the directory
 */
function defaultDataRoot() {
    try {
        const utils = require('@iobroker/adapter-core');
        const dir = typeof utils.getAbsoluteDefaultDataDir === 'function' ? utils.getAbsoluteDefaultDataDir() : '';
        return dir || null;
    } catch {
        return null;
    }
}

/**
 * Where an Aura instance listens locally.
 *
 * - Windows: `\\.\pipe\iobroker-<hash>-aura.0` - pipes share one namespace per
 *   machine, the hash of the data directory keeps two ioBroker installations apart.
 * - elsewhere: `<tmp>/iobroker-<hash>-aura.0.sock`, or in `/tmp` when the temp
 *   directory makes that path too long for a Unix socket.
 *
 * @param {string} namespace the instance, e.g. `aura.0`
 * @param {string|null} dataRoot the ioBroker data directory
 * @param {string} [platform] `process.platform`
 * @param {string} [tmpDir] the temp directory
 * @returns {string|null} the path, or null when it cannot be derived
 */
function ipcPath(namespace, dataRoot, platform = process.platform, tmpDir = os.tmpdir()) {
    const ns = String(namespace || '').trim();
    if (!/^[A-Za-z0-9._-]+$/.test(ns) || !dataRoot) {
        return null;
    }
    const p = platform === 'win32' ? path.win32 : path.posix;
    const root = p.resolve(String(dataRoot));
    const tag = crypto
        .createHash('sha1')
        .update(platform === 'win32' ? root.toLowerCase() : root)
        .digest('hex')
        .slice(0, 8);
    if (platform === 'win32') {
        return `\\\\.\\pipe\\iobroker-${tag}-${ns}`;
    }
    const name = `iobroker-${tag}-${ns}.sock`;
    const inTmp = p.join(tmpDir, name);
    return Buffer.byteLength(inTmp) <= UNIX_PATH_MAX ? inTmp : p.join('/tmp', name);
}

/**
 * Where Aura up to 1.28.3 had its socket: inside the data directory. A crash left
 * the file there, and it breaks every ioBroker backup until it is gone (#1141).
 *
 * @param {string} namespace the instance, e.g. `aura.0`
 * @param {string|null} dataRoot the ioBroker data directory
 * @param {string} [platform] `process.platform`
 * @returns {string|null} the old path, null on Windows (a pipe there)
 */
function legacySocketPath(namespace, dataRoot, platform = process.platform) {
    if (platform === 'win32' || !dataRoot || !ipcPath(namespace, dataRoot, platform)) {
        return null;
    }
    return path.posix.join(path.posix.resolve(String(dataRoot)), String(namespace).trim(), 'aura.sock');
}

/**
 * Whether the endpoint belongs to somebody else. Every local user may create
 * files in the temp directory, so the extension must not hand requests (logins
 * included) to a socket another user put there while Aura was down. A missing
 * file is not foreign - connecting to it simply fails.
 *
 * @param {string} socketPath the endpoint
 * @param {number} [uid] the own user, undefined on Windows
 * @returns {boolean} true when another user owns it
 */
function isForeignSocket(socketPath, uid = process.getuid?.()) {
    if (uid === undefined || isPipe(socketPath)) {
        return false;
    }
    try {
        return fs.lstatSync(socketPath).uid !== uid;
    } catch {
        return false;
    }
}

/**
 * Whether the endpoint is a Windows named pipe (no file, no modes, no directory).
 *
 * @param {string|null} socketPath the endpoint
 * @returns {boolean} true for `\\.\pipe\…`
 */
function isPipe(socketPath) {
    return typeof socketPath === 'string' && socketPath.startsWith('\\\\.\\pipe\\');
}

/**
 * Clears what a crashed daemon left behind: a socket file that nobody listens on
 * makes `listen` fail with EADDRINUSE. Only a socket is removed, never a file
 * that happens to have the name. Named pipes vanish with their process.
 *
 * @param {string} socketPath the endpoint
 */
function removeStaleSocket(socketPath) {
    if (!socketPath || isPipe(socketPath)) {
        return;
    }
    try {
        if (fs.lstatSync(socketPath).isSocket()) {
            fs.unlinkSync(socketPath);
        }
    } catch {
        /* not there */
    }
}

module.exports = {
    ipcPath,
    legacySocketPath,
    isForeignSocket,
    defaultDataRoot,
    removeStaleSocket,
    isPipe,
    UNIX_PATH_MAX,
};
