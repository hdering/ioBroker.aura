import { useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import * as SunCalc from 'suncalc';
import { weatherScene, type WeatherScene } from '../../utils/weatherScene';

/**
 * The weather widget's layout „Effekte“: the widget's content on an animated sky — rain, snow,
 * sunshine, clouds, fog, lightning, at night moon and stars.
 *
 * One canvas and one loop, limited to 30 frames a second. The loop stands still while the widget
 * is out of view (visited tabs stay mounted), in a hidden browser tab, with „reduced motion“ and
 * with the animation switched off; then a single still frame is drawn.
 */

const FRAME_MS = 1000 / 30;
const TAU = Math.PI * 2;
const rnd = (a: number, b: number) => a + Math.random() * (b - a);

interface Drop {
    x: number;
    y: number;
    /** Depth 0 (far) – 1 (near): size, speed and opacity follow it. */
    z: number;
}
interface Flake extends Drop {
    phase: number;
}
interface Splash {
    x: number;
    y: number;
    age: number;
}
interface Puff {
    x: number;
    y: number;
    size: number;
    speed: number;
    alpha: number;
    sprite: HTMLCanvasElement;
}
interface Star {
    x: number;
    y: number;
    r: number;
    phase: number;
}
interface Bolt {
    points: [number, number][];
    age: number;
}

/** A soft cloud, painted once and then only moved. */
function cloudSprite(rgb: string): HTMLCanvasElement {
    const c = document.createElement('canvas');
    c.width = 256;
    c.height = 128;
    const g = c.getContext('2d');
    if (!g) return c;
    for (let i = 0; i < 16; i++) {
        // Large puffs in the middle, small ones towards the ends; all fade out inside the sprite.
        const at = (i + 0.5) / 16;
        const r = 20 + 30 * Math.sin(at * Math.PI) * rnd(0.7, 1);
        const x = 24 + at * 208;
        const y = 74 - Math.sin(at * Math.PI) * rnd(4, 24);
        const rad = Math.min(r, x, 256 - x, y, 128 - y);
        const grad = g.createRadialGradient(x, y, 0, x, y, rad);
        grad.addColorStop(0, `rgba(${rgb},0.55)`);
        grad.addColorStop(0.5, `rgba(${rgb},0.3)`);
        grad.addColorStop(1, `rgba(${rgb},0)`);
        g.fillStyle = grad;
        g.fillRect(0, 0, 256, 128);
    }
    return c;
}

class SceneRenderer {
    private w = 0;
    private h = 0;
    private time = 0;
    private drops: Drop[] = [];
    private flakes: Flake[] = [];
    private splashes: Splash[] = [];
    private puffs: Puff[] = [];
    private stars: Star[] = [];
    private bolt: Bolt | null = null;
    private nextBolt = rnd(2, 5);

    constructor(
        private g: CanvasRenderingContext2D,
        private s: WeatherScene,
    ) {}

    resize(w: number, h: number, dpr: number) {
        this.w = w;
        this.h = h;
        this.g.setTransform(dpr, 0, 0, dpr, 0, 0);
        this.populate();
    }

    private populate() {
        const { w, h, s } = this;
        // By area, with a cap: a full-screen widget must not cost a wall tablet its frame rate.
        const area = (w * h) / 10_000;
        const count = (perArea: number, max: number) => Math.round(Math.min(max, Math.max(6, area * perArea)));
        const drop = () => ({ x: rnd(0, w), y: rnd(0, h), z: Math.random() });
        this.drops = s.rain > 0 ? Array.from({ length: count(6 + 22 * s.rain, 420) }, drop) : [];
        this.flakes =
            s.snow > 0
                ? Array.from({ length: count(5 + 14 * s.snow, 260) }, () => ({ ...drop(), phase: rnd(0, TAU) }))
                : [];
        this.splashes = [];
        this.bolt = null;
        this.stars =
            s.night && s.light > 0.5
                ? Array.from({ length: count(7, 120) }, () => ({
                      x: rnd(0, w),
                      y: rnd(0, h * 0.85),
                      r: rnd(0.4, 1.3),
                      phase: rnd(0, TAU),
                  }))
                : [];

        const dark = s.kind === 'rain' || s.kind === 'thunder';
        const rgb = s.bright
            ? dark
                ? '178,194,213'
                : '255,255,255'
            : s.night || s.dark
              ? '120,135,165'
              : dark
                ? '165,178,194'
                : '255,255,255';
        const sprites = s.clouds > 0 || s.fog > 0 ? [cloudSprite(rgb), cloudSprite(rgb), cloudSprite(rgb)] : [];
        const clouds = s.clouds > 0 ? Math.round(1 + s.clouds * 6) : 0;
        this.puffs = Array.from({ length: clouds }, (_, i) => {
            const size = Math.max(110, Math.min(w, 520) * rnd(0.5, 0.8));
            return {
                // Spread evenly, then jittered: never all of them on one side.
                x: ((i + rnd(0.1, 0.9)) / clouds) * (w + size) - size,
                y: rnd(-0.22, 0.12) * Math.min(h, size),
                size,
                speed: rnd(3, 7) + s.wind * 22,
                alpha: rnd(0.5, 0.85),
                sprite: sprites[i % sprites.length],
            };
        });
        if (s.fog > 0) {
            for (let i = 0; i < 7; i++) {
                const size = Math.max(w, 260) * rnd(1, 1.6);
                this.puffs.push({
                    x: rnd(-size * 0.6, w * 0.6),
                    y: h * (0.1 + (i / 7) * 0.8) - size * 0.2,
                    size,
                    speed: rnd(4, 11) * (i % 2 ? 1 : -1),
                    alpha: rnd(0.45, 0.7),
                    sprite: sprites[i % sprites.length],
                });
            }
        }
    }

    step(dt: number) {
        const { w, h, s } = this;
        this.time += dt;
        for (const p of this.puffs) {
            p.x += p.speed * dt;
            if (p.speed > 0 && p.x > w) p.x = -p.size;
            if (p.speed < 0 && p.x < -p.size) p.x = w;
        }
        const slant = this.slant();
        for (const d of this.drops) {
            const v = 260 + 380 * d.z;
            d.y += v * dt;
            d.x += v * slant * dt;
            if (d.y > h) {
                if (d.z > 0.55 && this.splashes.length < 40) this.splashes.push({ x: d.x, y: h - rnd(1, 5), age: 0 });
                d.y = rnd(-30, 0);
                // Slanted rain also enters from the side the wind comes from.
                d.x = rnd(-h * slant, w);
            }
        }
        for (const p of this.splashes) p.age += dt;
        this.splashes = this.splashes.filter((p) => p.age < 0.28);
        for (const f of this.flakes) {
            f.y += (14 + 34 * f.z) * dt;
            f.x += (Math.sin(this.time * 0.9 + f.phase) * 10 + s.wind * 70 * (0.4 + f.z)) * dt;
            if (f.y > h + 5) {
                f.y = -5;
                f.x = rnd(0, w);
            }
            if (f.x > w + 5) f.x = -5;
            if (f.x < -5) f.x = w + 5;
        }
        if (s.thunder) {
            if (this.bolt) {
                this.bolt.age += dt;
                if (this.bolt.age > 0.7) this.bolt = null;
            } else if (this.time > this.nextBolt) {
                this.bolt = { points: this.boltPath(), age: 0 };
                // Seconds apart, one soft flash each: far below what flickering is defined as.
                this.nextBolt = this.time + rnd(6, 14);
            }
        }
    }

    private slant() {
        return 0.06 + this.s.wind * 0.5;
    }

    private boltPath(): [number, number][] {
        const { w, h } = this;
        let x = rnd(w * 0.45, w * 0.9);
        const points: [number, number][] = [[x, 0]];
        const end = h * rnd(0.55, 0.85);
        for (let y = 0; y < end; ) {
            y += rnd(8, 20);
            x += rnd(-13, 13);
            points.push([x, y]);
        }
        return points;
    }

    draw() {
        const { g, w, h, s } = this;
        g.clearRect(0, 0, w, h);
        this.drawStars();
        if (s.light > 0) {
            if (s.night) this.drawMoon();
            else this.drawSun();
        }
        for (const p of this.puffs) {
            g.globalAlpha = p.alpha;
            g.drawImage(p.sprite, p.x, p.y, p.size, p.size / 2);
        }
        g.globalAlpha = 1;
        this.drawRain();
        this.drawSnow();
        this.drawBolt();
    }

    private drawStars() {
        const { g } = this;
        g.fillStyle = '#fff';
        for (const st of this.stars) {
            g.globalAlpha = 0.45 + 0.4 * Math.sin(this.time * 1.4 + st.phase);
            g.beginPath();
            g.arc(st.x, st.y, st.r, 0, TAU);
            g.fill();
        }
        g.globalAlpha = 1;
    }

    /** Where sun and moon sit: top right, away from the text. */
    private lightSpot() {
        const r = Math.max(13, Math.min(46, Math.min(this.w, this.h) * 0.13));
        return { x: this.w - r * 1.9, y: r * 1.8, r };
    }

    private drawSun() {
        const { g, w, h, s } = this;
        const { x, y, r } = this.lightSpot();
        const reach = Math.hypot(w, h);
        const pulse = 1 + 0.05 * Math.sin(this.time * 0.8);
        g.globalCompositeOperation = 'lighter';
        // Rays: soft wedges turning slowly around the sun, each breathing on its own.
        const rays = 11;
        for (let i = 0; i < rays; i++) {
            const a = (i / rays) * TAU + this.time * 0.035;
            const half = 0.07 + 0.05 * Math.sin(i * 2.4 + this.time * 0.3);
            const alpha = s.light * (0.13 + 0.07 * Math.sin(i * 1.7 + this.time * 0.6));
            const grad = g.createRadialGradient(x, y, r, x, y, reach * 0.8);
            grad.addColorStop(0, `rgba(255,232,160,${alpha})`);
            grad.addColorStop(1, 'rgba(255,232,160,0)');
            g.fillStyle = grad;
            g.beginPath();
            g.moveTo(x, y);
            g.arc(x, y, reach, a - half, a + half);
            g.closePath();
            g.fill();
        }
        const glow = g.createRadialGradient(x, y, 0, x, y, r * 4.2 * pulse);
        glow.addColorStop(0, `rgba(255,214,110,${0.75 * s.light})`);
        glow.addColorStop(0.35, `rgba(255,196,84,${0.28 * s.light})`);
        glow.addColorStop(1, 'rgba(255,196,84,0)');
        g.fillStyle = glow;
        g.fillRect(0, 0, w, h);
        g.globalCompositeOperation = 'source-over';
        g.globalAlpha = Math.min(1, s.light * 1.3);
        const disc = g.createRadialGradient(x, y, 0, x, y, r);
        disc.addColorStop(0, '#fffbe6');
        disc.addColorStop(0.75, '#ffe07a');
        disc.addColorStop(1, 'rgba(255,205,90,0)');
        g.fillStyle = disc;
        g.beginPath();
        g.arc(x, y, r, 0, TAU);
        g.fill();
        g.globalAlpha = 1;
    }

    private drawMoon() {
        const { g, w, h, s } = this;
        const { x, y, r: size } = this.lightSpot();
        const r = size * 0.75;
        const glow = g.createRadialGradient(x, y, r * 0.5, x, y, r * 4.5);
        glow.addColorStop(0, `rgba(200,215,255,${0.35 * s.light})`);
        glow.addColorStop(1, 'rgba(200,215,255,0)');
        g.fillStyle = glow;
        g.fillRect(0, 0, w, h);
        g.globalAlpha = Math.min(1, s.light * 1.2);
        g.fillStyle = '#f2f0e0';
        // A crescent: the outer half circle, back along a flatter curve.
        g.beginPath();
        g.arc(x, y, r, -Math.PI * 0.62, Math.PI * 0.62);
        g.arc(x - r * 0.55, y, r * 0.95, Math.PI * 0.42, -Math.PI * 0.42, true);
        g.closePath();
        g.fill();
        g.globalAlpha = 1;
    }

    private drawRain() {
        const { g, h } = this;
        if (!this.drops.length) return;
        const slant = this.slant();
        g.lineCap = 'round';
        g.strokeStyle = this.s.bright ? '#6b8cab' : '#d6e8fa';
        // Three depths, one path each, instead of a stroke per drop.
        for (let layer = 0; layer < 3; layer++) {
            const lo = layer / 3;
            g.globalAlpha = 0.22 + 0.17 * layer;
            g.lineWidth = 0.7 + 0.45 * layer;
            const len = 8 + 6 * layer;
            g.beginPath();
            for (const d of this.drops) {
                if (d.z < lo || d.z >= lo + 1 / 3) continue;
                g.moveTo(d.x, d.y);
                g.lineTo(d.x - len * slant, d.y - len);
            }
            g.stroke();
        }
        g.lineWidth = 0.9;
        for (const p of this.splashes) {
            const t = p.age / 0.28;
            g.globalAlpha = 0.5 * (1 - t);
            g.beginPath();
            g.ellipse(p.x, Math.min(p.y, h - 1), 1 + 5 * t, 0.5 + 1.6 * t, 0, Math.PI, TAU);
            g.stroke();
        }
        g.globalAlpha = 1;
    }

    private drawSnow() {
        const { g } = this;
        g.fillStyle = '#fff';
        for (const f of this.flakes) {
            g.globalAlpha = 0.45 + 0.5 * f.z;
            g.beginPath();
            g.arc(f.x, f.y, 0.8 + 2 * f.z, 0, TAU);
            g.fill();
        }
        g.globalAlpha = 1;
    }

    private drawBolt() {
        const { g, w, h, s, bolt } = this;
        if (!bolt) return;
        const fade = 1 - bolt.age / 0.7;
        g.fillStyle = `rgba(220,228,255,${0.28 * fade * fade})`;
        g.fillRect(0, 0, w, h);
        g.lineJoin = 'round';
        for (const [width, alpha] of [
            [6, 0.2],
            [1.8, 0.95],
        ]) {
            // A white bolt would vanish in the bright sky.
            g.strokeStyle = `rgba(${s.bright ? '108,78,190' : '235,240,255'},${alpha * fade})`;
            g.lineWidth = width;
            g.beginPath();
            bolt.points.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
            g.stroke();
        }
    }
}

const reducedMotion = () =>
    typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

function SceneCanvas({ scene, animate }: { scene: WeatherScene; animate: boolean }) {
    const ref = useRef<HTMLCanvasElement>(null);
    useEffect(() => {
        const canvas = ref.current;
        const g = canvas?.getContext('2d');
        if (!canvas || !g) return;
        const renderer = new SceneRenderer(g, scene);
        const moving = animate && !reducedMotion();
        let raf = 0;
        let last = 0;
        let inView = typeof IntersectionObserver === 'undefined';
        let sized = false;

        const loop = (now: number) => {
            raf = requestAnimationFrame(loop);
            const elapsed = now - last;
            // Half a display frame of tolerance, otherwise 60 Hz lands on every third frame.
            if (elapsed < FRAME_MS - 8) return;
            last = now;
            renderer.step(Math.min(elapsed, 100) / 1000);
            renderer.draw();
        };
        const update = () => {
            const run = moving && sized && inView && !document.hidden;
            if (run && !raf) {
                last = performance.now();
                raf = requestAnimationFrame(loop);
            } else if (!run && raf) {
                cancelAnimationFrame(raf);
                raf = 0;
            }
            canvas.dataset.running = String(run);
        };
        const ro = new ResizeObserver(([entry]) => {
            const { width, height } = entry.contentRect;
            sized = width > 0 && height > 0;
            if (sized) {
                const dpr = Math.min(window.devicePixelRatio || 1, 2);
                canvas.width = Math.round(width * dpr);
                canvas.height = Math.round(height * dpr);
                renderer.resize(width, height, dpr);
                renderer.draw();
            }
            update();
        });
        ro.observe(canvas);
        let io: IntersectionObserver | undefined;
        if (typeof IntersectionObserver !== 'undefined') {
            io = new IntersectionObserver((entries) => {
                inView = entries[entries.length - 1].isIntersecting;
                update();
            });
            io.observe(canvas);
        }
        document.addEventListener('visibilitychange', update);
        return () => {
            cancelAnimationFrame(raf);
            ro.disconnect();
            io?.disconnect();
            document.removeEventListener('visibilitychange', update);
        };
    }, [scene, animate]);
    return <canvas ref={ref} className="absolute inset-0 w-full h-full" />;
}

/** Sun below the horizon at this place? Follows the clock, not only the weather refresh. */
export function useNight(lat: number, lon: number, enabled: boolean): boolean {
    const [now, setNow] = useState(() => Date.now());
    useEffect(() => {
        if (!enabled) return;
        const id = setInterval(() => setNow(Date.now()), 60_000);
        return () => clearInterval(id);
    }, [enabled]);
    // Degrees since suncalc 2; -0.8 = the upper edge of the sun touches the horizon.
    return enabled && SunCalc.getPosition(new Date(now), lat, lon).altitude < -0.8;
}

// On a natural or dark sky: light text, whatever the theme.
const ON_SKY = {
    '--text-primary': '#ffffff',
    '--text-secondary': 'rgba(255,255,255,0.92)',
    '--accent': '#ffe08a',
    textShadow: '0 1px 2px rgba(0,20,50,0.6), 0 0 6px rgba(0,20,50,0.4)',
} as CSSProperties;

// On the pastel sky: dark text, whatever the theme.
const ON_BRIGHT_SKY = {
    '--text-primary': '#14263a',
    '--text-secondary': '#30455b',
    '--accent': '#8a4200',
    textShadow: '0 0 4px rgba(255,255,255,0.55)',
} as CSSProperties;

export function WeatherEffects({
    code,
    precipitation,
    cloudCover,
    windSpeed,
    night,
    bright,
    dark,
    animate,
    children,
}: {
    code: number;
    precipitation?: number;
    cloudCover?: number;
    windSpeed?: number;
    night: boolean;
    bright: boolean;
    dark: boolean;
    animate: boolean;
    children: ReactNode;
}) {
    const scene = useMemo(
        () => weatherScene({ code, precipitation, cloudCover, windSpeed, night, bright, dark }),
        [code, precipitation, cloudCover, windSpeed, night, bright, dark],
    );
    return (
        <div
            className="relative w-full h-full"
            style={{ isolation: 'isolate', ...(scene.bright ? ON_BRIGHT_SKY : ON_SKY) }}
        >
            <div
                aria-hidden
                data-aura-weather-scene={scene.kind}
                data-night={scene.night}
                data-bright={scene.bright}
                data-dark={scene.dark}
                className="aura-weather-sky absolute overflow-hidden pointer-events-none"
                style={{
                    // Out over the card's padding, up to its border.
                    inset: 'calc(-1 * var(--aura-widget-pad-y, 16px)) calc(-1 * var(--aura-widget-pad, 16px))',
                    zIndex: -1,
                    borderRadius: 'max(0px, calc(var(--widget-radius, 0px) - var(--widget-border-width, 0px)))',
                    background: `linear-gradient(to bottom, ${scene.sky[0]}, ${scene.sky[1]})`,
                }}
            >
                <SceneCanvas scene={scene} animate={animate} />
                {/* Keeps the text readable where a cloud or the sun is behind it. */}
                <div
                    className="absolute inset-0"
                    style={{
                        background: `linear-gradient(to right, rgba(8,18,34,${scene.veil[0]}), rgba(8,18,34,${scene.veil[1]}))`,
                    }}
                />
            </div>
            {children}
        </div>
    );
}
