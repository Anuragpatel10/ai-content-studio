import { useEffect, useRef, useState } from 'react';
import { Check, Cpu, UserRound } from 'lucide-react';
import { api, mmss, two, useGet } from '../../api.js';
import { Area, Art, Btn, Field, Input, Text, toast } from '../../ui.jsx';
import Player from '../../Player.jsx';

const words = (s = '') => s.trim().split(/\s+/).filter(Boolean).length;
/** Opens the form for a new character with what this video says about them. */
function asCharacter(name, d, design) {
  const voice = d.scenes.find((x) => x.speaker?.trim().toLowerCase() === name.toLowerCase())?.voice;
  const about = (design ?? '').split(/(?<=[.;।])\s+/).filter((t) => t.toLowerCase().includes(name.toLowerCase())).join(' ').slice(0, 600);
  return `/characters/new?${new URLSearchParams({ name: name.slice(0, 60), ...(voice && { voice }), ...(about && { look: about }) })}`;
}
const uniq = (l) => [...new Set(l.map((x) => x.trim()).filter(Boolean))];

/** One text box that edits two values written as "First · Second". */
function Pair({ a, b, onChange, ...p }) {
  const join = (x, y) => [x, y].filter(Boolean).join(' · ');
  const parse = (t) => { const [x, ...y] = t.split('·'); return [x.trim(), y.join('·').trim()]; };
  const [text, setText] = useState(join(a, b));
  useEffect(() => { setText((t) => { const [x, y] = parse(t); return x === (a ?? '') && y === (b ?? '') ? t : join(a, b); }); }, [a, b]);
  return <Input value={text} onChange={(t) => { setText(t); onChange(...parse(t)); }} {...p} />;
}

export default function ScriptTab({ v, d, edit, scene, setScene, locked, dirty, suggest, draw }) {
  const [open, setOpen] = useState(null);
  const [player, setPlayer] = useState(null);
  const [busy, setBusy] = useState(false);
  const file = useRef(null);
  const saved = useGet('/characters').data;
  const known = new Set((saved ?? []).flatMap((c) => [c.name, ...(c.aka ?? '').split(',')]).map((x) => x.trim().toLowerCase()));
  const s = d.scenes[scene];
  if (!s) return <section className="card"><Text title="No scenes yet" sub="The script appears here when it is written." /></section>;

  const set = (patch, key) => edit((x) => ({ scenes: x.scenes.map((y, i) => (i === scene ? { ...y, ...patch } : y)) }), `${scene}-${key}`);
  const bind = (k) => ({ value: s[k] ?? '', onChange: (x) => set({ [k]: x }, k), disabled: locked });
  const run = async (action) => {
    setBusy(action);
    const out = await suggest(action, s);
    if (out) {
      // The answer can take a few seconds, so only use it if this line is still the one that was sent.
      edit((x) => (x.scenes[scene]?.narration === s.narration ? { scenes: x.scenes.map((y, i) => (i === scene ? { ...y, ...out } : y)) } : {}));
      if (out.voice) toast(`Voice changed to ${out.voice}`); }
    setBusy(false);
  };
  const redraw = async () => {
    setBusy('picture');
    const out = await draw(s);
    // The drawing takes a while, so find the scene again: it may have moved or gone.
    if (out) edit((x) => ({ scenes: x.scenes.map((y) => (y._id === s._id ? { ...y, art: out.art } : y)) }));
    setBusy(false);
  };
  const upload = async (f) => {
    if (!f) return;
    setBusy('upload');
    try { const form = new FormData(); form.append('file', f); set({ art: (await api('/uploads', { method: 'POST', form })).url }, ''); } catch (e) { toast(e.message, true); }
    setBusy(false);
  };

  const fast = d.scenes.map((x, i) => [i, words(x.narration) / x.durationSec]).filter(([, r]) => r > 2.3);
  const claims = d.scenes.map((x, i) => [i, x.narration.match(/[\d०-९][\d०-९,.]*/g)]).filter(([, m]) => m);
  const cast = uniq(d.scenes.flatMap((x) => (x.cast ?? '').split(',')));
  const places = uniq(d.scenes.map((x) => x.place ?? ''));
  const n = (c, w) => `${c} ${w}${c === 1 ? '' : 's'}`;
  const checks = [
    ['Check & fix', Check, fast.length ? n(fast.length, 'pacing suggestion') : 'Pacing looks good', fast.map(([i, r]) => [i, `${r.toFixed(1)} words a second is fast. Shorten the line or add ${Math.max(1, Math.ceil(words(d.scenes[i].narration) / 2.2 - d.scenes[i].durationSec))} seconds.`])],
    ['Fact check', Cpu, claims.length ? `${n(claims.length, 'number')} to verify` : 'No claims to verify', claims.map(([i, m]) => [i, `Check ${m.join(', ')} against a source.`])],
    ['Cast & places', UserRound, `${n(cast.length, 'character')} · ${n(places.length, 'place')}`, [...(cast.length ? [] : [[null, 'Characters: none named']]), [null, `Places: ${places.join(', ') || 'none named'}`]]],
  ];
  const addScene = () => { edit((x) => ({ scenes: [...x.scenes, { title: 'नया दृश्य', narration: '', speaker: 'Narrator', voice: 'Asha', art: '', shows: '', cast: '', place: '', sound: '', camera: '', durationSec: 10 }] })); setScene(d.scenes.length); };
  const remove = () => { edit((x) => ({ scenes: x.scenes.filter((_, i) => i !== scene) })); setScene(Math.max(0, scene - 1)); };

  return (
    <>
      <div className="stack tight">
        <div className="grid close collapse">
          {checks.map(([t, I, sub], i) => <button type="button" key={t} className="card check" aria-expanded={open === i} onClick={() => setOpen(open === i ? null : i)}><I size={16} /><Text title={t} sub={sub} /></button>)}
        </div>
        {open !== null && (
          <section className="card stack tight" aria-label={checks[open][0]}>
            {checks[open][3].length ? checks[open][3].map(([i, t]) => <div className="row between" key={`${i}${t}`}><p>{i !== null && <b>Scene {two(i + 1)} · </b>}{t}</p>{i !== null && <Btn kind="link" onClick={() => setScene(i)}>Open scene</Btn>}</div>) : <p className="muted">Nothing to fix.</p>}
            {open === 2 && cast.map((name) => <div className="row between" key={name}><p>{name}</p>{known.has(name.toLowerCase()) ? <span className="muted sm">Saved</span> : saved && <Btn kind="link" aria-label={`Save ${name} as a character`} to={asCharacter(name, d, v.design)}>Save as character</Btn>}</div>)}
          </section>
        )}
      </div>
      <div className="split collapse" style={{ '--cols': '400px minmax(0, 1fr)' }}>
        <section className="card" style={{ padding: 13 }}>
          <div className="row between" style={{ marginBottom: 8 }}><h2>Storyboard</h2><Btn kind="link" onClick={() => setPlayer({ start: 0 })}>Play all</Btn></div>
          <div className="board">
            {d.scenes.map((x, i) => (
              <button type="button" key={x._id ?? i} className={`scene ${i === scene ? 'on' : ''}`} aria-pressed={i === scene} onClick={() => setScene(i)}>
                <span className="mono">{two(i + 1)}</span><Art art={x.art} />
                <span className="grow"><b className="trunc h3" style={{ display: 'block', fontSize: 13 }}>{x.title}</b><span className="muted trunc" style={{ display: 'block', fontSize: 10.5 }}>{x.speaker} · {x.narration}</span></span>
                <span className="mono">{mmss(x.durationSec)}</span>
              </button>
            ))}
          </div>
          {!locked && <Btn kind="link" style={{ marginTop: 8 }} onClick={addScene}>Add scene</Btn>}
        </section>
        <section className="card stack tight" style={{ padding: 13 }}>
          <div className="row between"><h2 className="grow trunc">Scene {two(scene + 1)} · {s.title}</h2><Btn disabled={locked || !!busy} onClick={() => file.current.click()}>Upload</Btn><input ref={file} type="file" hidden accept="image/png,image/jpeg,image/webp" aria-label="Scene picture" onChange={(e) => { upload(e.target.files[0]); e.target.value = ''; }} /></div>
          <Art art={s.art} h="clamp(160px, 14vw, 220px)" alt={s.shows} onPlay={() => setPlayer({ start: scene, only: true })} playLabel="Play this scene" />
          <div className="split collapse" style={{ gap: 10 }}>
            <div className="stack tight">
              <Field label="Narration"><Area {...bind('narration')} disabled={locked || busy === 'rewrite'} /></Field>
              <Field label="Speaker"><Pair a={s.speaker} b={s.voice} disabled={locked} onChange={(speaker, voice) => set({ speaker, voice }, 'speaker')} /></Field>
            </div>
            <div className="stack tight">
              <Field label="What the picture shows"><Area {...bind('shows')} /></Field>
              <Field label="Characters · Place"><Pair a={s.cast} b={s.place} disabled={locked} onChange={(c, p) => set({ cast: c, place: p }, 'cast')} /></Field>
              <Field label="Camera"><Input {...bind('camera')} /></Field>
            </div>
          </div>
          <div className="row wrap" style={{ gap: 7 }}>
            <Btn disabled={locked || !!busy} onClick={() => run('rewrite')}>{busy === 'rewrite' ? 'Rewriting…' : 'Rewrite'}</Btn><Btn disabled={locked || !!busy} onClick={() => run('voice')}>New voice</Btn><Btn disabled={locked || !!busy || dirty || !s._id} title={dirty || !s._id ? 'Save your changes first' : 'The AI draws it from “What the picture shows”'} onClick={redraw}>{busy === 'picture' ? 'Drawing…' : s.art ? 'New picture' : 'Draw picture'}</Btn>
            {d.scenes.length > 1 && <Btn kind="danger" disabled={locked || !!busy} onClick={remove}>Remove scene</Btn>}
          </div>
          {busy === 'picture' ? <p className="muted sm" role="status">The AI is drawing this scene. It takes about a minute.</p> : !s.art && <p className="muted sm">No picture yet. Producing the video draws the missing ones, or upload your own.</p>}
        </section>
      </div>
      {player && <Player volume={d.mix.voice / 100} title={d.title} scenes={d.scenes} format={d.format} captions={d.setup.captions !== 'Off'} {...player} onClose={() => setPlayer(null)} />}
    </>
  );
}
