import { useState } from 'react';
import { ChevronDown, ChevronRight, Plus } from 'lucide-react';
import { CopyButton } from './MessageSnippets';
import { useT, type TranslationKey } from '../../i18n';

/**
 * Ready-made snippets for the HTML widget's write API (issue #649).
 *
 * Bindings are the read half and are documented right above in the panel; this is
 * the half that puts a value back. Nobody guesses `aura.setState` from an empty
 * textarea, so the panel offers the four shapes people actually build — switch,
 * toggle, slider, list of scenes — as one click each.
 */

interface Example {
    titleKey: TranslationKey;
    hintKey: TranslationKey;
    code: string;
}

const EXAMPLES: Example[] = [
    {
        titleKey: 'cfg.html.ex.switchTitle',
        hintKey: 'cfg.html.ex.switchHint',
        code: `<button onclick="aura.setState('0_userdata.0.Licht', true)">An</button>
<button onclick="aura.setState('0_userdata.0.Licht', false)">Aus</button>`,
    },
    {
        titleKey: 'cfg.html.ex.toggleTitle',
        hintKey: 'cfg.html.ex.toggleHint',
        code: `<button onclick="aura.toggle('0_userdata.0.Licht')">
  Licht ist {{ 0_userdata.0.Licht ? 'an' : 'aus' }}
</button>`,
    },
    {
        titleKey: 'cfg.html.ex.sliderTitle',
        hintKey: 'cfg.html.ex.sliderHint',
        code: `<input type="range" min="0" max="100" value="{0_userdata.0.Dimmer}"
       onchange="aura.setState('0_userdata.0.Dimmer', Number(this.value))">
<span>{0_userdata.0.Dimmer} %</span>`,
    },
    {
        titleKey: 'cfg.html.ex.scenesTitle',
        hintKey: 'cfg.html.ex.scenesHint',
        code: `<div onclick="if (event.target.dataset.v) aura.setState('0_userdata.0.Szene', event.target.dataset.v)">
  <button data-v="morgen">Morgen</button>
  <button data-v="abend">Abend</button>
  <button data-v="nacht">Nacht</button>
</div>`,
    },
    {
        titleKey: 'cfg.html.ex.liveTitle',
        hintKey: 'cfg.html.ex.liveHint',
        code: `<span id="t">–</span> °C
<script>
  aura.subscribe('0_userdata.0.Temperatur', function (val) {
    document.getElementById('t').textContent = val;
  });
</script>`,
    },
];

export function HtmlApiExamples({ onInsert }: { onInsert: (code: string) => void }) {
    const t = useT();
    const [open, setOpen] = useState(false);
    return (
        <div>
            <button
                type="button"
                onClick={() => setOpen(!open)}
                className="flex items-center gap-1 text-[11px]"
                style={{ color: 'var(--text-secondary)' }}
            >
                {open ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
                {t('cfg.html.ex.toggleOpen')}
            </button>
            {open && (
                <div className="mt-1.5 space-y-2">
                    {EXAMPLES.map((ex) => (
                        <div key={ex.titleKey}>
                            <div className="flex items-center justify-between gap-2 mb-1">
                                <span className="text-[11px] font-medium" style={{ color: 'var(--text-primary)' }}>
                                    {t(ex.titleKey)}
                                </span>
                                <div className="flex items-center gap-1 shrink-0">
                                    <button
                                        type="button"
                                        onClick={() => onInsert(ex.code)}
                                        className="flex items-center gap-1 text-[10px] px-2 py-0.5 rounded-full"
                                        style={{
                                            background: 'var(--app-bg)',
                                            color: 'var(--text-secondary)',
                                            border: '1px solid var(--app-border)',
                                        }}
                                    >
                                        <Plus size={11} />
                                        {t('preset.insert.submit')}
                                    </button>
                                    <CopyButton text={ex.code} />
                                </div>
                            </div>
                            <p className="text-[10px] mb-1 opacity-70" style={{ color: 'var(--text-secondary)' }}>
                                {t(ex.hintKey)}
                            </p>
                            <pre
                                className="text-[10px] font-mono rounded-lg p-2 overflow-auto whitespace-pre"
                                style={{
                                    background: 'var(--app-bg)',
                                    color: 'var(--text-primary)',
                                    border: '1px solid var(--app-border)',
                                    maxHeight: 160,
                                }}
                            >
                                {ex.code}
                            </pre>
                        </div>
                    ))}
                </div>
            )}
        </div>
    );
}
