import { Check } from 'lucide-react';

const TYPES = ['Short story', 'Sleep and bedtime', 'Kids cartoon 3D', 'Horror and mystery', 'YouTube Short', 'Facts and explainers', 'Devotional', 'Relax and nature', 'Hand-drawn story'];
const ROWS = [
  ['type', 'Video type', TYPES, 'Used by the script writer'],
  ['style', 'Art style', ['Storybook', 'Gouache', '3D cartoon', 'Hand-drawn', 'Watercolour', 'Flat and simple'], 'Used for new pictures. Pictures you already have stay as they are.'],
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
    const choose = (o) => edit((x) => (top(key) ? { [key]: o } : { setup: { ...x.setup, [key]: o }, ...(key === 'voice' && { scenes: x.scenes.map((s) => (s.speaker === 'Narrator' ? { ...s, voice: o.split(' · ')[0] } : s)) }) }));
    return (
      <section key={key} className="card setup" role="group" aria-label={label}>
        <div><h3>{label}</h3><p className="muted sm">{hint}</p></div>
        <div className="grid close" style={{ '--n': Math.min(3, list.length) }}>
          {list.map(([o, text]) => (
            <button type="button" key={o} disabled={locked} className={`opt ${value === o ? 'on' : ''}`} style={{ padding: '10px 12px', minHeight: 42 }} aria-pressed={value === o} onClick={() => value !== o && choose(o)}>
              {text}{value === o && <Check size={16} />}
            </button>
          ))}
        </div>
      </section>
    );
  });
}
