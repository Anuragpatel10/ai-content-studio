import { useState } from 'react';
import { Link } from 'react-router';
import { Check, Plus, Trash2 } from 'lucide-react';
import { useAct, useGet } from '../../api.js';
import { Area, Btn, Field, Input, Modal, Select } from '../../ui.jsx';
import { OFFERED, modeName, nice } from './shared.jsx';

const SPECIES = ['rabbit', 'bear', 'cat', 'fox', 'dog', 'mouse', 'lion', 'elephant', 'monkey', 'bird', 'tiger', 'cow', 'tortoise', 'crocodile', 'child', 'adult'];
const VOICES = [['Asha', 'Asha (f)'], ['Neel', 'Neel (m)'], ['Mohan', 'Mohan (m)']];
const MUSIC = { calm: 'Calm music box', wonder: 'Livelier music box', none: 'No music' };
const solid = (b) => b.mode === 'animation-3d';

/** The names of the library items in a brief. One that was removed since has no name any more. */
function useKept(ids) {
  const q = useGet(ids.length ? '/movies/library' : null);
  return ids.map((id) => q.data?.items.find((x) => x._id === id)?.name ?? (q.data ? 'No longer in the library' : 'Loading…'));
}

/** A brief to read. `feeling`: the voices come from the AI Voice Studio, so the simple ones in the brief are not used. */
export function BriefView({ b, feeling }) {
  const kept = useKept(b.reuse);
  const facts = [['Kind of film', modeName(b.mode)], ['Why', b.reason], ['Length', b.seconds && `${b.seconds} seconds, decided from the story`], ['For', b.audience], ['Look', b.look], ['Narrator', feeling ? 'From the AI Voice Studio' : b.narrator], ['Music', MUSIC[b.music] ?? nice(b.music)], ['From the library', kept.join(', ')]].filter(([, v]) => v);
  return (
    <div className="stack script">
      <dl className="facts sm">{facts.map(([k, v]) => [<dt key={k}>{k}</dt>, <dd key={`${k}v`}>{v}</dd>])}</dl>
      <div><h3>Scenes</h3><ol className="list last">{b.scenes.map((s, i) => <li key={i}><h3>{i + 1}. {s.title}</h3><p className="muted sm">{s.what}</p></li>)}</ol></div>
      {b.characters.length > 0 && <div><h3>Characters</h3><ul className="list last">{b.characters.map((c) => <li key={c.id}><h3>{c.name}{c.species && <span className="muted sm"> · {c.species}</span>}</h3><p className="muted sm">{c.look}</p>{c.manner && <p className="muted sm">Manner: {c.manner}</p>}{c.record && <p className="sm">One of <Link className="lnk" to={`/characters/${c.record}`}>your characters</Link></p>}{solid(b) && !feeling && <p className="muted sm">Voice: {c.voice}</p>}</li>)}</ul></div>}
      {b.checks.length > 0 && <div><h3>Must be right</h3><ul className="dots sm">{b.checks.map((x) => <li key={x}>{x}</li>)}</ul></div>}
      {b.lessons?.length > 0 && <div><h3>Lessons from your channel</h3><p className="muted sm">These only shape details; your request comes first.</p><ul className="dots sm">{b.lessons.map((x) => <li key={x.key}>{x.text}{x.sure === 'hint' && <span className="muted"> · only a hint</span>}</li>)}</ul></div>}
    </div>
  );
}

/** Every row needs a key that stays when another row is removed. */
let n = 0;
const rows = (list) => list.map((x) => ({ ...x, k: ++n }));
const plain = (list) => list.map(({ k: _, ...x }) => x);
function newId(name, taken) {
  const base = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 30) || 'character';
  for (let i = 1; ; i++) { const id = i === 1 ? base : `${base}-${i}`; if (!taken.has(id)) return id; }
}

function List({ title, hint, list, onChange, max, min = 0, add, blank, children }) {
  return (
    <div className="stack tight" role="group" aria-label={title}><div><h3>{title}</h3>{hint && <p className="muted sm">{hint}</p>}</div>
      {list.map((x, i) => (
        <div key={x.k} className="brief-row">
          <div className="stack tight grow">{children(x, (more) => onChange(list.map((y) => (y.k === x.k ? { ...y, ...more } : y))), i)}</div>
          <Btn disabled={list.length <= min} aria-label={`Remove ${title.toLowerCase()} ${i + 1}`} onClick={() => onChange(list.filter((y) => y.k !== x.k))}><Trash2 size={15} /></Btn>
        </div>
      ))}
      {list.length < max && <div><Btn onClick={() => onChange([...list, ...rows([blank])])}><Plus size={15} />{add}</Btn></div>}
    </div>
  );
}

/** Change the brief yourself. The server checks it, saves it as a new version and approves it in one step. */
export function BriefForm({ b, p, busy, onSave, onClose }) {
  const [f, setF] = useState(() => ({ ...b, scenes: rows(b.scenes), characters: rows(b.characters), checks: rows(b.checks.map((text) => ({ text }))) }));
  const set = (k) => (v) => setF((x) => ({ ...x, [k]: v }));
  const kept = useKept(f.reuse);
  const feeling = p.voice === 'ai-voice';
  const three = solid(f); const anime = f.mode === 'anime-3d'; const acts = three || anime; // somebody is seen and speaks
  const save = (e) => {
    e.preventDefault();
    const taken = new Set(f.characters.map((c) => c.id).filter(Boolean));
    const characters = plain(f.characters).map((c) => { if (c.id) return { ...c, species: c.species || null }; const id = newId(c.name, taken); taken.add(id); return { ...c, id, species: c.species || null }; });
    onSave({ ...f, scenes: plain(f.scenes), characters, checks: f.checks.map((c) => c.text), reuse: three ? f.reuse : [] });
  };
  const sec = p.autoLength ? f.seconds || 0 : p.durationSec; // empty while it is being typed
  const most = Math.max(1, Math.min(three ? 40 : 30, Math.floor(sec / 2)));
  return (
    <form className="stack" onSubmit={save}>
      <div className="grid two-up" style={{ '--n': 2 }}>
        <Field label="Kind of film"><Select value={f.mode} options={OFFERED.some(([k]) => k === b.mode) ? OFFERED : [[b.mode, modeName(b.mode)], ...OFFERED]} onChange={set('mode')} /></Field>
        <Field label="Who is it for?"><Input required maxLength={200} value={f.audience} onChange={set('audience')} /></Field>
      </div>
      {p.autoLength && <Field label="Length in seconds" hint="Decided from the story. 4 to 600."><Input type="number" required min={4} max={600} step={1} value={f.seconds ?? ''} onChange={(x) => set('seconds')(x === '' ? null : +x)} /></Field>}
      <Field label="Look" hint="Style, colours and light of the whole film."><Area rows={2} required maxLength={500} value={f.look} onChange={set('look')} /></Field>
      <List title="Scenes" hint={`In playing order, at most ${most} for ${sec} seconds.`} list={f.scenes} min={1} max={most} add="Add a scene" blank={{ title: '', what: '' }} onChange={set('scenes')}>
        {(s, change, i) => <><Field label={`Scene ${i + 1}`}><Input required maxLength={80} value={s.title} onChange={(title) => change({ title })} /></Field><Field label="What happens"><Area rows={2} required maxLength={500} value={s.what} onChange={(what) => change({ what })} /></Field></>}
      </List>
      <List title="Characters" hint={anime ? 'Each one is built for this film from its look: an animal, a bird or a person. Say its colours, hair, clothes and size.' : three ? 'A 3D film needs at least one.' : 'Leave this empty when nobody appears.'} list={f.characters} min={acts ? 1 : 0} max={6} add="Add a character" blank={{ id: '', name: '', species: three ? 'child' : null, look: '', voice: 'Asha' }} onChange={set('characters')}>
        {(c, change) => (c.record ? <><b>{c.name}</b><p className="muted sm">{c.look}</p><p className="sm">Name, looks and voice come from <Link className="lnk" to={`/characters/${c.record}`} target="_blank">Characters</Link>.</p>{three && !c.species && <Field label="Figure"><Select required value="" options={[['', 'Choose one'], ...SPECIES.map((s) => [s, nice(s)])]} onChange={(species) => change({ species })} /></Field>}<div><Btn onClick={() => change({ record: null })}>Change only for this film</Btn></div></> : <><div className="grid two-up" style={{ '--n': three ? (feeling ? 2 : 3) : 1 }}><Field label="Name"><Input required maxLength={60} value={c.name} onChange={(name) => change({ name })} /></Field>
          {three && <Field label="Figure"><Select required value={c.species} options={[...(c.species ? [] : [['', 'Choose one']]), ...SPECIES.map((s) => [s, nice(s)])]} onChange={(species) => change({ species })} /></Field>}
          {acts && !feeling && <Field label="Voice"><Select value={c.voice} options={VOICES} onChange={(voice) => change({ voice })} /></Field>}</div>
          <Field label="How it looks"><Area rows={2} required maxLength={2000} value={c.look} onChange={(look) => change({ look })} /></Field></>)}
      </List>
      <div className="grid two-up" style={{ '--n': 2 }}>
        {!feeling && <Field label="Narrator"><Select value={f.narrator} options={VOICES} onChange={set('narrator')} /></Field>}
        <Field label="Music"><Select value={f.music} options={Object.entries(MUSIC)} onChange={set('music')} /></Field>
      </div>
      {f.reuse.length > 0 && <div className="stack tight"><h3>From the library</h3>{three ? <ul className="list last">{f.reuse.map((id, i) => <li key={id} className="row between"><span>{kept[i]}</span><Btn onClick={() => set('reuse')(f.reuse.filter((x) => x !== id))}>Do not use</Btn></li>)}</ul> : <p className="muted sm">Only 3D films can use the library, so nothing is taken from it.</p>}</div>}
      <List title="Must be right" hint="The writer keeps to these, and you see them again with the finished film." list={f.checks} max={8} add="Add a point" blank={{ text: '' }} onChange={set('checks')}>
        {(c, change, i) => <Input required maxLength={200} aria-label={`Point ${i + 1}`} value={c.text} onChange={(text) => change({ text })} />}
      </List>
      {b.lessons?.length > 0 && <div className="stack tight" role="group" aria-label="Lessons from your channel"><div><h3>Lessons from your channel</h3><p className="muted sm">The script writer is told these too. One you remove stays out of this film and of new versions of it. What it already changed above stays until you change it.</p></div>
        {f.lessons.length ? <ul className="list last">{f.lessons.map((x) => <li key={x.key} className="row between"><span>{x.text}{x.sure === 'hint' && <span className="muted sm"> · only a hint</span>}</span><Btn aria-label={`Do not use: ${x.text}`} onClick={() => set('lessons')(f.lessons.filter((y) => y.key !== x.key))}>Do not use</Btn></li>)}</ul> : <p className="muted sm">None are used.</p>}</div>}
      <div className="row wrap"><Btn type="submit" kind="primary" disabled={busy}><Check size={15} />Approve with my changes</Btn><Btn onClick={onClose}>Close without saving</Btn></div>
    </form>
  );
}

/** The button that opens the form. `b` is missing while the brief loads. */
export function ChangeBrief({ a, b, p }) {
  const [act, busy] = useAct();
  const [open, setOpen] = useState(false);
  const save = async (brief) => { if (await act(`/movies/${p._id}/approvals/${a._id}`, { body: { approve: true, brief } }, 'Approved with your changes')) setOpen(false); };
  return <><Btn disabled={!b} onClick={() => setOpen(true)}>Change it myself</Btn>{open && <Modal wide title="Change the brief" onClose={() => setOpen(false)}><BriefForm b={b} p={p} busy={busy} onSave={save} onClose={() => setOpen(false)} /></Modal>}</>;
}
