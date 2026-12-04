'use strict';

/**
 * Aura's server as a speaker on the network reaches it (#1068).
 *
 * Sonos plays a file, not a text: an announcement to `sonos.N.root.<ip>.tts`
 * becomes the URL of Aura's online voice (`/speech/tts.mp3`, lib/ttsProxy.js),
 * which the speaker fetches itself. That needs plain HTTP (the speaker refuses a
 * self-signed certificate), no login in between, and an address the speaker can
 * reach — the interface in the speaker's subnet, or the bind address.
 *
 * Way in, in this order: Aura's own port, else the web adapter extension
 * (`<web>/aura/`) when that web instance runs on this host without a login.
 */

const os = require('os');
const { isLoopbackOnly, listenAddress } = require('./serverBind');

const IPV4_RE = /^\d{1,3}(?:\.\d{1,3}){3}$/;
const toInt = (ip) => ip.split('.').reduce((n, p) => ((n << 8) | (Number(p) & 255)) >>> 0, 0);

/**
 * This host's IPv4 address the speaker reaches: the bind address, else the
 * interface in the speaker's subnet, else the first external one.
 *
 * @param {unknown} bind the server's bind address
 * @param {string|null|undefined} speakerIp the speaker's IPv4 address
 * @param {Record<string, any[]|undefined>} interfaces os.networkInterfaces()
 */
function hostAddress(bind, speakerIp, interfaces) {
    const bound = listenAddress(bind);
    if (bound && IPV4_RE.test(bound)) {
        return bound;
    }
    const v4 = [];
    for (const list of Object.values(interfaces)) {
        for (const a of list || []) {
            if ((a.family === 'IPv4' || a.family === 4) && !a.internal) {
                v4.push(a);
            }
        }
    }
    const speaker = speakerIp && IPV4_RE.test(speakerIp) ? toInt(speakerIp) : null;
    const same =
        speaker !== null && v4.find((a) => (toInt(a.address) & toInt(a.netmask)) === (speaker & toInt(a.netmask)));
    return (same || v4[0])?.address || null;
}

/**
 * @param {object} o the situation
 * @param {string|null} [o.speakerIp] the speaker's IPv4 address, if known
 * @param {boolean} [o.onlineTts] false = the online voice is switched off
 * @param {{ port: number, https?: boolean, bind?: unknown } | null} [o.own] Aura's own server, null = no own port
 * @param {{ id: string, port: number, secure?: boolean, auth?: boolean, bind?: unknown, sameHost?: boolean } | null} [o.web] web instance of the extension
 * @param {Record<string, any[]|undefined>} [o.interfaces] os.networkInterfaces() (tests)
 * @returns {{ base: string } | { reason: string }} the base URL, or why there is none
 */
function speechBaseFor(o) {
    if (o.onlineTts === false) {
        return { reason: 'the online voice is switched off (instance option "Online voice")' };
    }
    const interfaces = o.interfaces || os.networkInterfaces();
    const own = o.own;
    if (own && !own.https && !isLoopbackOnly(own.bind)) {
        const ip = hostAddress(own.bind, o.speakerIp, interfaces);
        if (ip) {
            return { base: `http://${ip}:${own.port}` };
        }
    }
    const web = o.web;
    if (web && web.sameHost !== false && !web.secure && !web.auth && !isLoopbackOnly(web.bind)) {
        const ip = hostAddress(web.bind, o.speakerIp, interfaces);
        if (ip) {
            return { base: `http://${ip}:${web.port}/aura` };
        }
    }
    const why = [];
    if (!own) {
        why.push('Aura has no port of its own');
    } else if (own.https) {
        why.push("Aura's port uses HTTPS");
    } else if (isLoopbackOnly(own.bind)) {
        why.push("Aura's port only listens on this machine");
    }
    if (web) {
        if (web.sameHost === false) {
            why.push(`${web.id} runs on another host`);
        } else if (web.secure) {
            why.push(`${web.id} uses HTTPS`);
        } else if (web.auth) {
            why.push(`${web.id} asks for a login`);
        }
    }
    if (!why.length) {
        why.push('no IPv4 address of this host found');
    }
    return {
        reason: `the speaker cannot fetch the MP3 from Aura (${why.join(', ')}) — let SayIt speak it instead`,
    };
}

module.exports = { speechBaseFor };
