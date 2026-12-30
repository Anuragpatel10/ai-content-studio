import { Check } from 'lucide-react';
import { NARRATORS, STYLES, TYPE_NAMES, stylePic, typePic } from '../../looks.js';
import { Art } from '../../ui.jsx';
import Grade, { moods } from '../../Grade.jsx';
import VoiceChoice, { useUsual } from '../../VoiceChoice.jsx';

const ROWS = [
  ['type', 'Video type', TYPE_NAMES, 'Used by the script writer'],
  ['style', 'Art style', STYLES, 'Used for new pictures. Pictures you already have stay as they are.'],
  ['voice', 'Narrator', NARRATORS, 'Changes every narrator scene'],
  ['grade', 'Colour mood', moods.map((m) => [m.id, m.name]), 'One mood for the whole video. Your pictures and thumbnails are not changed.'],
  ['captions', 'Captions', ['On', 'Off'], 'The narration, shown on the video'],
  ['format', 'Format', [['long', 'Landscape · 16:9'], ['short', 'Short · 9:16']], 'Pictures are cropped to fit'],
];

/** Going back to simple voices also takes the recordings out of the scenes; otherwise they would still be heard. */
const speechOf = (feeling) => (x) => ({ setup: { ...x.setup, speech: feeling ? 'feeling' : 'simple' }, ...(!feeling && { scenes: x.scenes.map((s) => ({ ...s, take: '', takeText: '' })) }) });

export default function SetupTab({ d, edit, locked }) {
  const sample = d.scenes.find((s) => s.art?.startsWith('/uploads/'))?.art;
  const usual = useUsual(); const feeling = d.setup.speech === 'feeling';
  const top = (k) => k === 'type' || k === 'format';
  const voices = <section key="speech" className="card setup"><div><h3>Voices</h3><p className="muted sm">{feeling ? 'Producing the video records every scene that has no recording yet' : 'Scenes you recorded in the AI Voice Studio keep their recording'}</p></div><VoiceChoice label="" feeling={feeling} usual={usual} disabled={locked} simple="Quick and clear. Recordings from the AI Voice Studio are taken out of the scenes." onChange={(x) => x !== feeling && edit(speechOf(x))} /></section>;
  const rows = ROWS.filter(([k]) => !(feeling && k === 'voice')).map(([key, label, options, hint]) => {
    const value = key === 'captions' ? (d.setup.captions === 'Off' ? 'Off' : 'On') : top(key) ? d[key] : d.setup[key] ?? (key === 'grade' ? 'none' : undefined);
    const known = options.map((o) => (Array.isArray(o) ? o : [o, o]));
    // A choice made on another screen still shows as the current one.
    const list = !value || known.some(([o]) => o === value) ? known : [[value, value], ...known];
    const pic = { type: typePic, style: stylePic, grade: sample && (() => sample) }[key];
    const choose = (o) => edit((x) => (top(key) ? { [key]: o } : { setup: { ...x.setup, [key]: o }, ...(key === 'voice' && { scenes: x.scenes.map((s) => (s.speaker === 'Narrator' ? { ...s, voice: o.split(' · ')[0] } : s)) }) }));
    return (
      <section key={key} className="card setup" role="group" aria-label={label}>
        <div><h3>{label}</h3><p className="muted sm">{hint}</p></div>
        <div className={`grid close ${pic ? 'looks two-up' : ''}`} style={{ '--n': Math.min(3, list.length) }}>
          {list.map(([o, text]) => (
            <button type="button" key={o} disabled={locked} className={`opt ${pic ? 'tall' : ''} ${value === o ? 'on' : ''}`} style={pic ? undefined : { padding: '10px 12px', minHeight: 42 }} aria-pressed={value === o} onClick={() => value !== o && choose(o)}>
              {pic && <Grade id={`grade-${o}`} mood={key === 'grade' ? o : 'none'}>{(look) => <Art art={pic(o)} label={text} ratio="16/9" style={look} />}</Grade>}
              <span className="row grow">{text}{value === o && <Check size={16} />}</span>
            </button>
          ))}
        </div>
      </section>
    );
  });
  return rows.toSpliced(2, 0, voices);
}
