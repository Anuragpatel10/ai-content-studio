import { useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { RefreshCw } from 'lucide-react';
import { useAct } from './api.js';
import { Area, Btn, Field, Modal } from './ui.jsx';
import VoiceChoice, { useUsual } from './VoiceChoice.jsx';

/** The other versions of a video or film. Shown only when there is more than one. */
export function Versions({ list, id, to }) {
  if (!list?.length) return null;
  const now = list.find((v) => v._id === id);
  return (
    <nav className="card row wrap versions" aria-label="Versions">
      <b>Versions</b>
      {list.map((v) => <Link key={v._id} className={`btn ${v._id === id ? 'on' : ''}`} aria-current={v._id === id ? 'page' : undefined} to={to(v)} title={v.change || undefined}>{v.version === 1 ? '1, the first' : v.version}</Link>)}
      {now?.change && <span className="muted sm grow">What is different here: {now.change}</span>}
    </nav>
  );
}
export const VersionTag = ({ n }) => (n > 1 ? <span className="badge" style={{ '--t': 'var(--sec)' }}>Version {n}</span> : null);

/** A film that is being made now, or was never started, is not made a second time. */
export const canRepeat = (p) => ['paused', 'completed', 'failed', 'cancelled'].includes(p.status);

const Change = (p) => <Field label="What should be different?" hint="Optional. Without a note, the AI tells it in another way."><Area rows={3} maxLength={1000} placeholder="Make it funnier, and end with a song" {...p} /></Field>;

const PARTS = [['script', 'Script', 'The AI writes it again. You read it before anything else is made. Pictures and voices are then new too.'], ['pictures', 'Pictures', 'The AI draws every scene again.'], ['voices', 'Voices', 'Every scene is recorded again.']];
/** Regenerate a video. Without a new script, production starts at once. */
export function RegenerateVideo({ v, onClose }) {
  const [part, setPart] = useState({ script: false, pictures: true, voices: false });
  const [change, setChange] = useState('');
  const [feeling, setFeeling] = useState(v.setup?.speech === 'feeling');
  const usual = useUsual(); const [act, busy] = useAct(); const go = useNavigate();
  const on = (k) => part.script || part[k];
  const make = async () => {
    const x = await act(`/videos/${v._id}/version`, { body: { ...part, ...(part.script && change.trim() && { change: change.trim() }), ...(on('voices') && { speech: feeling ? 'feeling' : 'simple' }) } }, 'New version started');
    if (x) { onClose(); go(`/videos/${x._id}/${part.script ? 'writing' : 'producing'}`); }
  };
  return (
    <Modal title="Regenerate as a new version" onClose={onClose}>
      <p className="muted">This makes a new version. The one you have stays as it is.</p>
      <div className="field" role="group" aria-label="What to make new"><span>What to make new</span>
        <div className="stack tight">{PARTS.map(([k, name, sub]) => <label key={k} className={`choice ${on(k) ? 'on' : ''}`}><input type="checkbox" checked={on(k)} disabled={k !== 'script' && part.script} onChange={(e) => setPart((x) => ({ ...x, [k]: e.target.checked }))} /><span><b>{name}</b><small className="muted">{sub}</small></span></label>)}</div></div>
      {part.script && <Change value={change} onChange={setChange} />}
      {on('voices') && <VoiceChoice feeling={feeling} usual={usual} onChange={setFeeling} simple={v.setup?.speech === 'feeling' ? undefined : 'They sound the same each time.'} />}
      <p className="muted sm">{on('pictures') ? 'New scripts and pictures use your AI plan. A picture takes one to two minutes.' : 'This uses the pictures you have.'}</p>
      <div className="row"><Btn kind="primary" disabled={busy || !(on('pictures') || on('voices'))} onClick={make}><RefreshCw size={15} />{busy ? 'Starting…' : 'Make the new version'}</Btn><Btn onClick={onClose}>Close</Btn></div>
    </Modal>
  );
}

/** Regenerate a film of the AI studio: everything is made again with the same settings. */
export function RegenerateFilm({ p, onClose }) {
  const [change, setChange] = useState('');
  const [feeling, setFeeling] = useState(p.voice === 'ai-voice');
  const usual = useUsual(); const [act, busy] = useAct(); const go = useNavigate();
  const make = async () => { const x = await act(`/movies/${p._id}/version`, { body: { change: change.trim(), ...(feeling !== (p.voice === 'ai-voice') && { voice: feeling ? 'ai-voice' : 'studio' }) } }, 'New version started'); if (x) { onClose(); go(`/movies/${x._id}/overview`); } };
  return (
    <Modal title="Regenerate as a new version" onClose={onClose}>
      <p className="muted">The studio makes the whole film again with the same idea and settings. The one you have stays as it is.</p>
      <Change value={change} onChange={setChange} />
      <VoiceChoice feeling={feeling} usual={usual} onChange={setFeeling} />
      <p className="muted sm">It takes about as long as the first time and uses your AI plan again. Characters and places are designed again too, so they can look different. To keep them, save them to the Library and choose them in a new film.</p>
      <div className="row"><Btn kind="primary" disabled={busy} onClick={make}><RefreshCw size={15} />{busy ? 'Starting…' : 'Make the new version'}</Btn><Btn onClick={onClose}>Close</Btn></div>
    </Modal>
  );
}
