import { Minus, Plus } from 'lucide-react';
import { useScaledPx } from '../../contexts/UiScaleContext';

/**
 * The +/− of a step button as an icon. The text glyphs sit on the font's math axis,
 * below the middle of their line box, so in a square button they read low — more so
 * the larger the font scale. `rem` is the button's edge; the sign takes half of it.
 */
export function StepSign({ dir, rem }: { dir: 1 | -1; rem: number }) {
    const size = useScaledPx(Math.round(rem * 8));
    const Icon = dir > 0 ? Plus : Minus;
    return <Icon size={size} strokeWidth={3} aria-hidden style={{ flexShrink: 0 }} />;
}
