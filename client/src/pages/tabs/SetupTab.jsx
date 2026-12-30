import { Check } from 'lucide-react';
import { STYLES, TYPE_NAMES, stylePic, typePic } from '../../looks.js';
import { Art } from '../../ui.jsx';

const ROWS = [
  ['type', 'Video type', TYPE_NAMES, 'Used by the script writer'],
  ['style', 'Art style', STYLES, 'Used for new pictures. Pictures you already have stay as they are.'],
  ['voice', 'Narrator', ['Asha · Hindi', 'Mohan · Hindi', 'Neel · Hindi'], 'Changes every narrator scene'],
  ['captions', 'Captions', ['On', 'Off'], 'The narration, shown on the video'],
  ['format', 'Format', [['long', 'Landscape · 16:9'], ['short', 'Short · 9:16']], 'Pictures are cropped to fit'],
];

export default function SetupTab({ d, edit, locked }) {
  const top = (k) => k === 'type' || k === 'format';
  return ROWS.map(([key, label, options, hint]) => {
    const value = key === 'captions' ? (d.setup.captions === 'Off' ? 'Off' : 'On') : top(key) ? d[key] : d.setup[key];
    const known = options.map((o) => (Array.isArray(o) ? o : [o, o]));
    // A choice made on another screen still shows as the current one.
    const list = !value || known.some(([o]) => o === value) ? known : [[value, value], ...known];
    const pic = { type: typePic, style: stylePic }[key];
    const choose = (o) => edit((x) => (top(key) ? { [key]: o } : { setup: { ...x.setup, [key]: o }, ...(key === 'voice' && { scenes: x.scenes.map((s) => (s.speaker === 'Narrator' ? { ...s, voice: o.split(' · ')[0] } : s)) }) }));
    return (
      <section key={key} className="card setup" role="group" aria-label={label}>
        <div><h3>{label}</h3><p className="muted sm">{hint}</p></div>
        <div className={`grid close ${pic ? 'looks two-up' : ''}`} style={{ '--n': Math.min(3, list.length) }}>
          {list.map(([o, text]) => (
            <button type="button" key={o} disabled={locked} className={`opt ${pic ? 'tall' : ''} ${value === o ? 'on' : ''}`} style={pic ? undefined : { padding: '10px 12px', minHeight: 42 }} aria-pressed={value === o} onClick={() => value !== o && choose(o)}>
              {pic && <Art art={pic(o)} label={text} ratio="16/9" />}
              <span className="row grow">{text}{value === o && <Check size={16} />}</span>
            </button>
          ))}
        </div>
      </section>
    );
  });
}
