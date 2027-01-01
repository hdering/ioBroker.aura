/**
 * Cameras of the ioBroker.cameras adapter (#1089, camera recipe). The adapter keeps its
 * cameras in the instance configuration (`native.cameras`) and creates no device objects for
 * them, so the device detection never sees them. Each one is served by the adapter's web
 * extension on the configured web instance:
 *
 * - `/<instance>/<name>/stream.mjpeg`: a continuous MJPEG stream, when go2rtc is on and the
 *   camera has RTSP (cameras ≥ 3.6 with go2rtc);
 * - `/<instance>/<name>`: a fresh snapshot on every request otherwise.
 *
 * The URL needs the web instance's own port and protocol; the host is the one the dashboard
 * runs on. Pure.
 */
import type { DetectObject } from './deviceDetect';

export interface AdapterCamera {
    /** `cameras.0/Haustuer`: unique, no state id. */
    id: string;
    instance: string;
    /** The camera's name in the adapter: also its path. */
    name: string;
    /** Its description, or the name. */
    label: string;
    /** The adapter's camera type (`unifi`, `eufy`, `url` …). */
    type: string;
    url: string;
    /** A continuous stream; otherwise a snapshot to refresh. */
    live: boolean;
}

interface CameraConfig {
    name?: string;
    desc?: string;
    type?: string;
    rtsp?: boolean;
    enabled?: boolean;
}

/** The web instance that serves the adapter: the configured one, else the first enabled one. */
function webInstance(
    objects: Record<string, DetectObject>,
    wanted: string | undefined,
): { port: number; secure: boolean } | null {
    const read = (id: string) => {
        const obj = objects[`system.adapter.${id}`];
        if (obj?.type !== 'instance' || obj.common?.enabled === false) return null;
        const native = (obj.native ?? {}) as { port?: number | string; secure?: boolean };
        const port = Number(native.port);
        return port ? { port, secure: !!native.secure } : null;
    };
    if (wanted && /^web\.\d+$/.test(wanted)) {
        const w = read(wanted);
        if (w) return w;
    }
    const first = Object.keys(objects)
        .filter((id) => /^system\.adapter\.web\.\d+$/.test(id))
        .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))
        .map((id) => read(id.slice('system.adapter.'.length)))
        .find(Boolean);
    return first ?? null;
}

export function findAdapterCameras(objects: Record<string, DetectObject>, host = 'localhost'): AdapterCamera[] {
    const out: AdapterCamera[] = [];
    for (const [id, obj] of Object.entries(objects)) {
        const m = /^system\.adapter\.(cameras\.\d+)$/.exec(id);
        if (!m || obj.type !== 'instance' || obj.common?.enabled === false) continue;
        const native = (obj.native ?? {}) as { cameras?: CameraConfig[]; webInstance?: string; useGo2rtc?: boolean };
        const web = webInstance(objects, native.webInstance);
        if (!web) continue;
        const base = `${web.secure ? 'https' : 'http'}://${host}:${web.port}/${m[1]}/`;
        for (const cam of native.cameras ?? []) {
            if (!cam?.name || cam.enabled === false) continue;
            const live = !!native.useGo2rtc && cam.rtsp !== false;
            const path = encodeURIComponent(cam.name);
            out.push({
                id: `${m[1]}/${cam.name}`,
                instance: m[1],
                name: cam.name,
                label: (cam.desc || cam.name).trim(),
                type: String(cam.type ?? ''),
                url: live ? `${base}${path}/stream.mjpeg` : `${base}${path}`,
                live,
            });
        }
    }
    return out.sort((a, b) => a.label.localeCompare(b.label));
}
