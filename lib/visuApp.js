'use strict';

/**
 * The QR code under "Web instance" in the instance settings: it sets up the
 * ioBroker Visu app (iOS, Android) with the address of the web instance, the
 * ioBroker.pro account and Aura as the application.
 *
 * It is the base64 of one line,
 * `iotConfig|port:..|ips:..|cu:..|cp:..|https:..|auth:..|app:aura`. admin, web,
 * iot and cloud write the same line without the application. `app` is known
 * since 3.3.3 (Android) and 2.5.2 (iOS), older versions ignore it:
 * https://github.com/ioBroker/Android-And-iPhone-Apps/issues/24
 */

const PRIVATE_IPV4 = /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/;
/** Networks that exist only inside the computer: containers and virtual machines (the list of ioBroker.admin) */
const INTERNAL_NETWORK = /^(docker|br-|veth|virbr|vmnet|vboxnet|cni|flannel)|vEthernet|VirtualBox|VMware/i;

/**
 * What this module needs of the adapter
 *
 * @typedef {object} VisuAppDeps
 * @property {(id: string) => Promise<any>} getObject reads an object
 * @property {(adapter: string) => Promise<any[]>} getInstances the instance objects of an adapter
 * @property {(instance: string) => Promise<boolean>} isAlive whether the instance, e.g. `cloud.0`, runs
 * @property {(instance: string, command: string, message: object) => Promise<unknown>} sendTo asks an instance
 * @property {(message: string) => void} debug writes to the log
 */

/**
 * The addresses of the web instance as `<ip>/<netmask>`. The iPhone app takes the
 * first one, the Android app the first one in its own network, so the most
 * probable address has to be the first.
 *
 * @param {Pick<VisuAppDeps, 'getObject'>} deps access to the objects
 * @param {any} web the instance object of the web instance
 * @returns {Promise<string[]>} the addresses
 */
async function getAddresses(deps, web) {
    const bind = web.native?.bind;
    if (bind && bind !== '0.0.0.0' && bind !== '::') {
        // nothing but this computer reaches a loopback address
        return ['127.0.0.1', '::1', 'localhost'].includes(bind) ? [] : [bind];
    }
    const host = await deps.getObject(`system.host.${web.common?.host}`);
    const interfaces = host?.native?.hardware?.networkInterfaces || {};
    const all = Object.keys(interfaces).flatMap((name) =>
        (interfaces[name] || [])
            .filter(({ family, internal }) => (family === 'IPv4' || family === 4) && !internal)
            .map(({ address, netmask }) => ({ name, address, text: netmask ? `${address}/${netmask}` : address })),
    );
    let useful = all.filter(({ name, address }) => !INTERNAL_NETWORK.test(name) && !address.startsWith('169.254.'));
    useful = useful.length ? useful : all;
    // sort() keeps the order of the equal ones
    useful.sort((a, b) => Number(PRIVATE_IPV4.test(b.address)) - Number(PRIVATE_IPV4.test(a.address)));
    return useful.map(({ text }) => text);
}

/**
 * The ioBroker.pro account. cloud and iot keep it to themselves
 * (`protectedNative`), but a running cloud instance answers `qrCode` with a whole
 * line, from which it is taken. iot has no such message.
 *
 * @param {VisuAppDeps} deps access to the instances
 * @param {string} webInstance the web instance, e.g. `web.0`
 * @returns {Promise<{ login: string, password: string } | null>} null without an account the app could use
 */
async function readAccount(deps, webInstance) {
    const clouds = (await deps.getInstances('cloud'))
        .filter((o) => o?.common?.enabled)
        .sort((a, b) => a._id.localeCompare(b._id, undefined, { numeric: true }));
    for (const cloud of clouds) {
        const { useCredentials, server, credentialType, credentialId } = cloud.native || {};
        // the app knows only iobroker.pro and signs in with login and password, not with the APP-KEY
        if (useCredentials === false || (server && server !== 'iobroker.pro')) {
            continue;
        }
        const id = cloud._id.slice('system.adapter.'.length);
        try {
            if (await deps.isAlive(id)) {
                const code = await deps.sendTo(id, 'qrCode', { instance: webInstance, credentialType, credentialId });
                // a problem is answered with `{ error }`; `btoa` of cloud writes one byte per character
                const line = typeof code === 'string' ? Buffer.from(code, 'base64').toString('latin1') : '';
                const parts = /\|cu:(.*)\|cp:(.*)\|https:(?:true|false)\|/s.exec(line);
                if (parts?.[1] && parts[2]) {
                    return { login: parts[1], password: parts[2] };
                }
            }
        } catch (e) {
            deps.debug(`aura: ${id} did not answer with its account: ${e?.message || e}`);
        }
    }
    return null;
}

/**
 * The text of the QR code. It may contain the ioBroker.pro password, and base64
 * is no encryption: only for the admin, and never for the log.
 *
 * @param {VisuAppDeps} deps access to objects and instances
 * @param {string} webInstance the web instance that serves Aura, e.g. `web.0`
 * @returns {Promise<string>} the text, empty without a web instance
 */
async function buildVisuAppCode(deps, webInstance) {
    const web = /^web\.\d+$/.test(webInstance) ? await deps.getObject(`system.adapter.${webInstance}`) : null;
    if (!web?.native) {
        return '';
    }
    const [addresses, account] = await Promise.all([getAddresses(deps, web), readAccount(deps, webInstance)]);
    const line =
        `iotConfig|port:${web.native.port || 8082}|ips:${addresses.join(',')}|cu:${account?.login || ''}` +
        `|cp:${account?.password || ''}|https:${!!web.native.secure}|auth:${!!web.native.auth}|app:aura`;
    return Buffer.from(line, 'utf8').toString('base64');
}

module.exports = { buildVisuAppCode, getAddresses };
