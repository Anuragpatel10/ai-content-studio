import { Check } from 'lucide-react';
import { useAct } from '../api.js';
import { choose, useTheme } from '../theme.js';
import { Page } from '../ui.jsx';

const THEMES = [['dark', 'Dark', 'Easy on the eyes at night', ['dark']], ['light', 'Light', 'Easy to read in a bright room', ['light']], ['auto', 'Same as this device', 'Changes when your computer or phone does', ['dark', 'light']]];
const COLOURS = [['blue', 'Blue'], ['violet', 'Violet'], ['teal', 'Teal'], ['pink', 'Pink'], ['orange', 'Orange']];

/** A small drawing of the studio in the real colours of that theme. */
const Mini = ({ theme, accent }) => (
  <span className="th-mini" data-theme={theme} data-accent={accent}><span className="th-top"><i /><b /></span><span className="th-side"><i /><i /><i /></span><span className="th-body"><b /><i /><span className="th-card"><i /><em /></span></span></span>
);

export default function Theme() {
  const { shown, ...now } = useTheme();
  const [act] = useAct();
  const use = (patch) => { const next = { ...now, ...patch }; choose(next); act('/settings', { method: 'PATCH', body: { appearance: next } }); };
  return (
    <Page crumb="Theme" eyebrow="Studio" title="Theme" sub="How the studio looks. A change shows at once.">
      <div className="stack th-page">
        <section className="stack tight"><h2>Light or dark</h2>
          <div className="grid">{THEMES.map(([k, name, sub, looks]) => (
            <button type="button" key={k} className={`pick ${now.theme === k ? 'on' : ''}`} aria-pressed={now.theme === k} onClick={() => use({ theme: k })}>
              <span className="th-pic" aria-hidden>{looks.map((t) => <Mini key={t} theme={t} accent={now.accent} />)}</span>
              <span className="row lbl"><span className="grow"><b>{name}</b><small>{sub}</small></span>{now.theme === k && <Check size={18} aria-hidden />}</span>
            </button>
          ))}</div>
        </section>
        <section className="card stack tight"><h2>Main colour</h2><p className="muted sm">Used for buttons, links and progress bars.</p>
          <div className="th-colours">{COLOURS.map(([k, name]) => <button type="button" key={k} className={now.accent === k ? 'on' : ''} aria-pressed={now.accent === k} onClick={() => use({ accent: k })}><span data-theme={shown} data-accent={k}>{now.accent === k && <Check size={20} aria-hidden />}</span>{name}</button>)}</div>
        </section>
        <p className="muted sm">Each browser remembers its own choice, and a new one starts with your last choice. For bigger text, press Ctrl and + on a computer.</p>
      </div>
    </Page>
  );
}
