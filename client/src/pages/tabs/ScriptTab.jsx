import { useRef, useState } from 'react';
import { ArrowDown, ArrowUp, Hash, Images, Link2, ListChecks, Play, UserRound, Volume2 } from 'lucide-react';
import { api, mmss, say, two, useAct, useGet } from '../../api.js';
import { NARRATORS } from '../../looks.js';
import { Area, Art, Btn, Field, Input, Select, Text, toast } from '../../ui.jsx';
import Player from '../../Player.jsx';

/** Opens the form for a new character with what this video says about them. */
function asCharacter(name, d, design) {
  const voice = d.scenes.find((x) => x.speaker?.trim().toLowerCase() === name.toLowerCase())?.voice;
  const about = (design ?? '').split(/(?<=[.;।])\s+/).filter((t) => t.toLowerCase().includes(name.toLowerCase())).join(' ').slice(0, 600);
  return `/characters/new?${new URLSearchParams({ name: name.slice(0, 60), ...(voice && { voice }), ...(about && { look: about }) })}`;
}
const uniq = (l) => [...new Set(l.map((x) => x.trim()).filter(Boolean))];

const VOICES = NARRATORS.map((x) => x.split(' · ')[0]);
const MAX_SHORT = 180;
const n = (c, w) => `${c} ${w}${c === 1 ? '' : 's'}`;

/** A length from 1 to 600. The box may be empty while the user types. */
function Seconds({ value, onChange, ...p }) {
  const [text, setText] = useState(null);
  const type = (t) => { setText(t); const x = Math.round(Number(t)); if (x >= 1 && x <= 600) onChange(x); };
  return <Input type="number" min={1} max={600} value={text ?? value} onChange={type} onBlur={() => setText(null)} {...p} />;
}

/** The whole script as one text, to read it from start to end. Every line can be corrected here. */
function WholeScript({ d, edit, locked, onOpen }) {
  const say = (i, narration) => edit((x) => ({ scenes: x.scenes.map((y, k) => (k === i ? { ...y, narration } : y)) }), `${i}-narration`);
  return (
    <section className="card whole">
      {d.scenes.map((s, i) => (
        <div className="line" key={s._id ?? i}>
          <button type="button" onClick={() => onOpen(i)} aria-label={`Open scene ${i + 1}`}><Art art={s.art} label={s.title} ratio="16/9" /></button>
          <div className="grow">
            <div className="row between"><b className="trunc">{two(i + 1)} · {s.title}</b><span className="muted sm">{s.speaker || 'Narrator'}, {mmss(s.durationSec)}</span></div>
            <Area aria-label={`Words of scene ${i + 1}`} value={s.narration} disabled={locked} onChange={(t) => say(i, t)} placeholder="Nothing is said here" />
          </div>
        </div>
      ))}
    </section>
  );
}

export default function ScriptTab({ v, d, edit, scene, setScene, locked, dirty, suggest, draw }) {
  const [open, setOpen] = useState(null);
  const [player, setPlayer] = useState(null);
  const [whole, setWhole] = useState(false);
  const [busy, setBusy] = useState(false);
  const [act, checking] = useAct();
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
    }
    setBusy(false);
  };
  const ownVoice = !!s?.take && s.takeText?.trim() === s.narration.trim();
  const hear = async () => { setBusy('voice'); try { await say(s.narration.trim(), s.voice, { take: s.take, takeText: s.takeText }); } catch (e) { toast(e.message, true); } setBusy(false); };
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

  const total = d.scenes.reduce((sum, x) => sum + x.durationSec, 0);
  const silent = d.scenes.map((x, i) => [i, x.narration?.trim()]).filter(([, t]) => !t);
  const bare = d.scenes.map((x, i) => [i, x.art || x.shows?.trim() || x.narration?.trim()]).filter(([, t]) => !t);
  const claims = d.scenes.map((x, i) => [i, x.narration.match(/[\d०-९][\d०-९,.]*/g)]).filter(([, m]) => m);
  const cast = uniq(d.scenes.flatMap((x) => (x.cast ?? '').split(',')));
  const places = uniq(d.scenes.map((x) => x.place ?? ''));
  const issues = [
    ...(d.format === 'short' && total > MAX_SHORT ? [[null, `This Short is ${mmss(total)} long. YouTube allows up to 3 minutes. Remove a scene, or choose Landscape under Setup.`]] : []),
    ...silent.map(([i]) => [i, 'Nothing is said here. The scene stays silent.']), ...bare.map(([i]) => [i, 'Say what the picture shows, so the AI can draw it.']),
  ];
  // A scene that was removed since is left out. Without any scene of it, the finding is gone too.
  const left = (v.continuity?.found ?? []).map((x) => [x.scenes.map((id) => d.scenes.findIndex((y) => y._id === id)).filter((i) => i >= 0), x]).filter(([at]) => at.length).map(([at, x]) => [at.at(-1), `${at.length > 1 ? `With scene ${at.slice(0, -1).map((i) => two(i + 1)).join(', ')}: ` : ''}${x.earlier ? 'Earlier episode: ' : ''}${x.problem}`]);
  const looks = v.likeness; const at = (id) => d.scenes.findIndex((y) => y._id === id);
  const odd = (looks?.people ?? []).flatMap((p) => p.scenes.filter((x) => x.off || x.seen !== 'yes').map((x) => [at(x.scene), x.off ? `${p.name} looks different (${x.score} of 100). ${x.note ?? ''}` : x.seen === 'no' ? `${p.name} was not found in this picture.` : `${p.name} could not be judged in this picture.`])).filter(([i]) => i >= 0);
  const lowest = Math.min(...(looks?.people ?? []).flatMap((p) => p.score ?? []));
  const checks = [
    ['Before you produce', ListChecks, issues.length ? `${n(issues.length, 'thing')} to look at` : 'Nothing is missing', issues],
    ['Numbers to check', Hash, claims.length ? `In ${n(claims.length, 'scene')}` : 'No numbers in the script', claims.map(([i, m]) => [i, `Check ${m.map((x) => x.replace(/[.,]+$/, '')).join(', ')} against a source. AI can be wrong.`])],
    ['Characters and places', UserRound, `${n(cast.length, 'character')}, ${n(places.length, 'place')}`, [...(cast.length ? [] : [[null, 'No character is named.']]), [null, `Places: ${places.join(', ') || 'none named'}`]]],
    ['Story', Link2, !v.continuity ? 'Not checked' : v.continuity.old ? 'Changed since the check' : left.length ? n(left.length, 'contradiction') : 'No contradictions', left],
    ['Same looks', Images, !looks ? 'Not compared' : looks.old ? 'Changed since the check' : Number.isFinite(lowest) ? `Lowest score ${lowest} of 100` : 'Could not be judged', odd],
  ];
  const addScene = () => {
    const at = scene + 1;
    edit((x) => ({ scenes: x.scenes.toSpliced(at, 0, { title: 'नया दृश्य', narration: '', speaker: 'Narrator', voice: (x.setup?.voice ?? NARRATORS[0]).split(' · ')[0], art: '', shows: '', cast: '', place: '', sound: '', camera: '', durationSec: 10 }) }));
    setScene(at);
  };
  const move = (by) => { const to = scene + by; edit((x) => { const l = [...x.scenes]; [l[scene], l[to]] = [l[to], l[scene]]; return { scenes: l }; }); setScene(to); };
  const remove = () => { edit((x) => ({ scenes: x.scenes.filter((_, i) => i !== scene) })); setScene(Math.max(0, scene - 1)); };
  const show = (i) => { setWhole(false); setScene(i); };

  return (
    <>
      <div className="stack tight">
        <div className="grid close collapse" style={{ '--n': 5 }}>
          {checks.map(([t, I, sub], i) => <button type="button" key={t} className="card check" aria-expanded={open === i} onClick={() => setOpen(open === i ? null : i)}><I size={16} /><Text title={t} sub={sub} /></button>)}
        </div>
        {open !== null && (
          <section className="card stack tight" aria-label={checks[open][0]}>
            {checks[open][3].length ? checks[open][3].map(([i, t]) => <div className="row between" key={`${i}${t}`}><p>{i !== null && <b>Scene {two(i + 1)} · </b>}{t}</p>{i !== null && <Btn kind="link" onClick={() => show(i)}>Open scene</Btn>}</div>) : <p className="muted">{open === 3 && !v.continuity ? 'This script was not checked for contradictions.' : open === 4 && !looks ? 'The characters in the pictures were not compared.' : open === 4 ? 'No picture stands out.' : 'Nothing to fix.'}</p>}
            {open === 3 && <div className="row wrap"><Btn disabled={checking || locked || dirty} title={dirty ? 'Save your changes first' : undefined} onClick={() => act(`/videos/${v._id}/continuity`, {}, 'Story checked')}>{checking ? 'Reading the story…' : v.continuity ? 'Check again' : 'Check the story'}</Btn><span className="muted sm">The AI compares the scenes{v.series ? ' and the earlier episodes' : ''}. It changes nothing.</span></div>}
            {open === 4 && looks && <p>{looks.people.map((p) => `${p.name}: ${p.score == null ? 'could not be judged' : `${p.score} of 100`}`).join(', ')}. <span className="muted">Judged by {looks.by}. Scores from different AIs cannot be compared.{looks.skipped ? ` ${n(looks.skipped, 'scene')} left out, because the video is long.` : ''}</span></p>}
            {open === 4 && <div className="row wrap"><Btn disabled={checking || locked || dirty || !d.scenes.some((x) => x.art?.startsWith('/uploads/'))} title={dirty ? 'Save your changes first' : undefined} onClick={() => act(`/videos/${v._id}/likeness`, {}, 'Pictures compared')}>{checking ? 'Comparing the pictures…' : looks ? 'Compare again' : 'Compare the pictures'}</Btn><span className="muted sm">Sends small copies of the scene pictures and of your characters’ own pictures to {v.illustrator}, also those you uploaded. It changes nothing.</span></div>}
            {open === 2 && cast.map((name) => <div className="row between" key={name}><p>{name}</p>{known.has(name.toLowerCase()) ? <span className="muted sm">Saved</span> : saved && <Btn kind="link" aria-label={`Save ${name} as a character`} to={asCharacter(name, d, v.design)}>Save as character</Btn>}</div>)}
          </section>
        )}
      </div>
      <div className="row wrap between">
        <div className="row" role="group" aria-label="How to read the script" style={{ gap: 6 }}><Btn className={whole ? '' : 'on'} aria-pressed={!whole} onClick={() => setWhole(false)}>Scene by scene</Btn><Btn className={whole ? 'on' : ''} aria-pressed={whole} onClick={() => setWhole(true)}>Whole script</Btn></div>
        <div className="row"><span className="muted sm">{n(d.scenes.length, 'scene')}, {mmss(total)}</span><Btn onClick={() => setPlayer({ start: 0 })}><Play size={14} />Play storyboard</Btn></div>
      </div>
      {whole ? <WholeScript d={d} edit={edit} locked={locked} onOpen={show} /> : <div className="split collapse" style={{ '--cols': '360px minmax(0, 1fr)' }}>
        <section className="card" style={{ padding: 13 }}>
          <h2 style={{ marginBottom: 8 }}>Scenes</h2>
          <div className="board">
            {d.scenes.map((x, i) => (
              <button type="button" key={x._id ?? i} className={`scene ${i === scene ? 'on' : ''}`} aria-pressed={i === scene} onClick={() => setScene(i)}>
                <span className="mono">{two(i + 1)}</span><Art art={x.art} label={x.title} />
                <span className="grow"><b className="trunc h3" style={{ display: 'block', fontSize: 13 }}>{x.title}</b><span className="muted trunc" style={{ display: 'block', fontSize: 10.5 }}>{x.speaker} · {x.narration}</span></span>
                <span className="mono">{mmss(x.durationSec)}</span>
              </button>
            ))}
          </div>
          {!locked && <Btn kind="link" style={{ marginTop: 8 }} onClick={addScene}>Add a scene after {two(scene + 1)}</Btn>}
        </section>
        <section className="card stack tight" style={{ padding: 13 }}>
          <div className="row"><h2 className="grow trunc">Scene {two(scene + 1)}</h2>
            <Btn aria-label="Move this scene up" title="Move up" disabled={locked || !!busy || scene === 0} onClick={() => move(-1)}><ArrowUp size={15} /></Btn><Btn aria-label="Move this scene down" title="Move down" disabled={locked || !!busy || scene === d.scenes.length - 1} onClick={() => move(1)}><ArrowDown size={15} /></Btn>
          </div>
          <Art art={s.art} label={s.title} ratio={d.format === 'short' ? '9/16' : '16/9'} style={d.format === 'short' ? { width: 190, margin: '0 auto' } : { maxWidth: 480 }} alt={s.shows} onPlay={() => setPlayer({ start: scene, only: true })} playLabel="Play this scene" />
          <div className="row wrap" style={{ gap: 7 }}>
            <Btn disabled={locked || !!busy || dirty || !s._id} title={dirty || !s._id ? 'Save your changes first' : 'The AI draws it from “What the picture shows”'} onClick={redraw}>{busy === 'picture' ? 'Drawing…' : s.art ? 'Draw a new picture' : 'Draw the picture'}</Btn>
            <Btn disabled={locked || !!busy} onClick={() => file.current.click()}>{busy === 'upload' ? 'Uploading…' : 'Upload a picture'}</Btn><input ref={file} type="file" hidden accept="image/png,image/jpeg,image/webp" aria-label="Scene picture" onChange={(e) => { upload(e.target.files[0]); e.target.value = ''; }} />
          </div>
          <p className="muted sm" role="status">{busy === 'picture' ? 'The AI is drawing this scene. It takes about a minute.' : dirty && !locked ? 'Save your changes before you draw a picture.' : s.art ? '' : 'No picture yet. Producing the video draws the missing ones.'}</p>
          <Field label="What is said"><Area {...bind('narration')} rows={3} disabled={locked || busy === 'rewrite'} /></Field>
          <div className="row wrap" style={{ gap: 7 }}><Btn disabled={locked || !!busy || !s.narration.trim()} onClick={() => run('rewrite')}>{busy === 'rewrite' ? 'Rewriting…' : 'Rewrite with AI'}</Btn><Btn disabled={!!busy || !s.narration.trim()} onClick={hear}><Volume2 size={15} />{busy === 'voice' ? 'Getting the voice…' : 'Listen'}</Btn></div>
          <div className="split" style={{ '--cols': 'minmax(0, 1fr) minmax(0, 1fr)', gap: 10 }}>
            <Field label="Who speaks"><Input {...bind('speaker')} placeholder="Narrator" /></Field>
            <Field label="Voice" hint={ownVoice ? `Recorded in the AI Voice Studio. If you change the words, ${d.setup.speech === 'feeling' ? 'producing the video records them again' : 'the studio voice is used until you record again'}.` : d.setup.speech === 'feeling' ? 'Only for listening now. Producing the video records this scene with feeling.' : undefined}>{ownVoice ? <Select value="own" disabled={locked} onChange={(voice) => set({ voice, take: '', takeText: '' })} options={[['own', 'AI Voice Studio'], ...VOICES]} /> : <Select {...bind('voice')} options={[...new Set([...VOICES, s.voice].filter(Boolean))]} />}</Field>
          </div>
          <Field label="Length in seconds" hint={v.output?.file ? 'The scene is made longer if its words need more time.' : 'A guess for now. Producing the video fits it to the voice.'}><Seconds value={s.durationSec} disabled={locked} onChange={(durationSec) => set({ durationSec }, 'length')} /></Field>
          <Field label="What the picture shows" hint="The AI draws the picture from this. It does not change a picture you already have."><Area {...bind('shows')} rows={2} /></Field>
          <div className="split" style={{ '--cols': 'minmax(0, 1fr) minmax(0, 1fr)', gap: 10 }}>
            <Field label="Characters" hint="Separate names with a comma."><Input {...bind('cast')} /></Field>
            <Field label="Place"><Input {...bind('place')} /></Field>
            <Field label="Camera"><Input {...bind('camera')} /></Field>
            <Field label="Scene title" hint="Only for you. It is not shown in the video."><Input {...bind('title')} maxLength={120} /></Field>
          </div>
          {d.scenes.length > 1 && !locked && <div><Btn kind="danger" disabled={!!busy} onClick={remove}>Remove this scene</Btn></div>}
        </section>
      </div>}
      {player && <Player volume={d.mix.voice / 100} title={d.title} scenes={d.scenes} format={d.format} captions={d.setup.captions !== 'Off'} grade={d.setup.grade} {...player} onClose={() => setPlayer(null)} />}
    </>
  );
}
