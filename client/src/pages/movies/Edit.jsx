import { useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { useBlocker } from 'react-router';
import { ArrowLeft, ArrowRight, Download, Plus, Redo2, Scissors, Undo2 } from 'lucide-react';
import { mmss, useAct, useGet, when } from '../../api.js';
import { Area, Bar, Btn, Confirm, Empty, Field, Input, Load, Select } from '../../ui.jsx';
import { State, latest } from './shared.jsx';
import { moods } from '../../Grade.jsx';
import EditStage from './EditStage.jsx';
import EditTracks from './EditTracks.jsx';
import { SHAPES, SHORTEST, clamp, clipAt, cueSpan, history, keyed, layout, open, plain, r3, start, toFilm } from './timeline.js';

/** A number that can be typed freely. Values in range count at once; anything else is put right on leaving the field. */
function Sec({ label, value, min = 0, max, step = 0.1, set, done, disabled, hint }) {
  const [text, setText] = useState(null);
  const say = (v) => String(Math.round(v * 100) / 100);
  const change = (s) => { setText(s); const v = parseFloat(s); if (v >= min - 1e-6 && v <= max + 1e-6) set(clamp(v, min, max)); };
  const leave = () => { const v = parseFloat(text); if (text !== null && Number.isFinite(v)) { const w = clamp(v, min, max); if (Math.abs(w - value) > 0.006) set(w); } setText(null); done(); };
  return <Field label={label} hint={hint}><Input type="number" inputMode="decimal" min={r3(min)} max={r3(max)} step={step} disabled={disabled} value={text ?? say(value)} onChange={change} onBlur={leave} onKeyDown={(e) => { if (e.key === 'Enter') leave(); }} /></Field>;
}
const Volume = ({ label, value, set, done, hint }) => (
  <Field label={<>{label} <span className="mono muted">{Math.round(value * 100)}%</span></>} hint={hint}><input type="range" min={0} max={2} step={0.05} value={value} aria-label={label} aria-valuetext={`${Math.round(value * 100)}%`} onChange={(e) => set(+e.target.value)} onBlur={done} onPointerUp={done} /></Field>
);

function ClipCard({ c, i, n, change, trim, move, drop, done }) {
  const longest = Math.min(2, Math.floor(c.len * 50) / 100);
  const fade = c.transition;
  return (
    <section className="card stack"><div><p className="eyebrow sec">Clip {i + 1} of {n}</p><h2>{c.scene.title}</h2><p className="muted sm">Uses {c.len.toFixed(2)} of {c.scene.duration.toFixed(2)} seconds.</p></div>
      <div className="grid two-up" style={{ '--n': 2 }}>
        <Sec label="Start, seconds" value={c.from} min={0} max={c.to - SHORTEST} set={(v) => trim(c.k, 'from', v, `from${c.k}`)} done={done} />
        <Sec label="End, seconds" value={c.to} min={c.from + SHORTEST} max={c.scene.duration} set={(v) => trim(c.k, 'to', v, `to${c.k}`)} done={done} />
        <Field label="Begins with"><Select options={[['cut', 'A cut'], ['fade', i ? 'A fade over the clip before' : 'A fade from black']]} value={fade.type} onChange={(type) => change(c.k, { transition: { type, duration: type === 'fade' ? Math.min(0.5, longest) : 0 } })} /></Field>
        <Sec label="Fade length, seconds" value={fade.type === 'fade' ? fade.duration : 0} max={longest} disabled={fade.type !== 'fade'} set={(v) => change(c.k, { transition: { type: 'fade', duration: r3(v) } }, `fade${c.k}`)} done={done} />
      </div>
      <Volume label="Volume of this clip" value={c.gain} set={(gain) => change(c.k, { gain }, `gain${c.k}`)} done={done} />
      <div className="row wrap"><Btn disabled={i === 0} onClick={() => move(c.k, i - 1)}><ArrowLeft size={15} />Earlier</Btn><Btn disabled={i === n - 1} onClick={() => move(c.k, i + 1)}>Later<ArrowRight size={15} /></Btn><Btn kind="danger" disabled={n === 1} title={n === 1 ? 'A film needs at least one clip' : undefined} onClick={() => drop(c.k)}><Scissors size={15} />Leave out</Btn></div>
    </section>
  );
}

function Subtitles({ film, lay, edit, cues, cue, setCue, setCues, set, seek, t, done }) {
  const list = useRef(null);
  useEffect(() => { if (cue != null) list.current?.querySelector(`[data-cue="${cue}"]`)?.scrollIntoView({ block: 'nearest' }); }, [cue]);
  const patch = (i, x, key) => setCues((l) => l.map((c, j) => (j === i ? { ...c, ...x } : c)), key);
  const add = () => {
    const c = clipAt(lay, t); const from = Math.min(toFilm(lay, t, c), c.scene.start + c.to - 0.5); const stop = c.scene.start + c.to;
    const x = { start: r3(Math.max(c.scene.start + c.from, from)), end: r3(Math.min(stop, from + 2)), text: 'New subtitle' };
    const at = cues.findIndex((y) => y.start > x.start); const i = at < 0 ? cues.length : at;
    setCues((l) => l.toSpliced(i, 0, x)); setCue(i);
  };
  return (
    <section className="card stack">
      <div className="row between wrap"><h2>Subtitles</h2><div className="row wrap">{edit.subtitles.cues && <Btn onClick={() => { set((e) => ({ ...e, subtitles: { ...e.subtitles, cues: null } })); setCue(null); }}>Use the original ones</Btn>}<Btn onClick={add}><Plus size={15} />Add at {t.toFixed(1)} s</Btn></div></div>
      <label className="row tick"><input type="checkbox" checked={edit.subtitles.show} onChange={(e) => set((x) => ({ ...x, subtitles: { ...x.subtitles, show: e.target.checked } }))} /><span><b>Show subtitles</b><small className="muted">Drawn into the picture of the exported film.</small></span></label>
      {cues.length ? <ol className="list last cues" ref={list}>{cues.map((c, i) => {
        const s = cueSpan(lay, c);
        // The fields show the time in this version; the saved time is that of the original film, so a cue moves with its scene.
        const shift = s ? s.clip.at - s.clip.scene.start - s.clip.from : 0;
        return (
          <li key={i} data-cue={i} className={`cue ${cue === i ? 'on' : ''}`} onFocus={() => setCue(i)}>
            {s ? <><Sec label="From" value={s.start} min={s.clip.at} max={s.end - 0.1} set={(v) => { patch(i, { start: r3(v - shift) }, `cs${i}`); seek(v + 0.01); }} done={done} /><Sec label="To" value={s.end} min={s.start + 0.1} max={s.clip.end} set={(v) => patch(i, { end: r3(v - shift) }, `ce${i}`)} done={done} /></> : <p className="muted sm cue-out">Not in this version: its part of the film is left out.</p>}
            <Field label="Text"><Area rows={1} value={c.text} maxLength={300} onChange={(text) => patch(i, { text }, `ct${i}`)} onBlur={done} /></Field>
            <Btn kind="danger" aria-label={`Remove subtitle ${i + 1}`} onClick={() => { setCues((l) => l.toSpliced(i, 1)); setCue(null); }}>Remove</Btn>
          </li>
        );
      })}</ol> : <p className="muted">{film.subtitles?.length ? 'All subtitles are removed.' : 'This film has no subtitles.'}</p>}
    </section>
  );
}

const OPEN = ['pending', 'queued', 'running'];
function Exports({ d, list, busy, run, dirty }) {
  const task = d.tasks.findLast((t) => t.action === 'export' || t.taskId === 'export' || /\.export(-\d+)?$/.test(t.taskId) || /^export-/.test(t.action));
  const going = task && OPEN.includes(task.status);
  return (
    <section className="card stack"><div className="row between wrap"><div><h2>Exports</h2><p className="muted sm">Every export is a new MP4 next to the original film.</p></div><Btn kind="primary" disabled={busy || going} onClick={run}>{going ? 'Exporting…' : dirty ? 'Save and export' : 'Export this version'}</Btn></div>
      <div aria-live="polite">{task && task.status !== 'completed' && <div className="stack tight"><div className="row between"><State s={task.status} /><span className="mono sm muted">{Math.round((task.progress ?? 0) * 100)}%</span></div>{going && <Bar v={(task.progress ?? 0) * 100} label="Export" />}{task.error && <p className="err sm">{task.error}</p>}{going && task.note && <p className="muted sm">{task.note}</p>}</div>}</div>
      {list.length ? <ul className="art-grid">{list.toSorted((a, b) => b.version - a.version).map((x) => <li key={`${x.version}${x.url}`} className="asset"><video controls preload="metadata" src={x.url} aria-label={`Export of version ${x.version}`} /><div className="row between"><h3>Version {x.version}</h3><span className="mono sm muted">{x.sec != null && mmss(x.sec)}</span></div><div className="row between"><span className="muted sm">{when(x.createdAt, true)}</span><a className="lnk" href={x.url} download aria-label={`Download version ${x.version}`}><Download size={15} /></a></div>{x.notes?.map((n) => <p key={n} className="muted sm">{n}</p>)}</li>)}</ul> : <p className="muted">Nothing exported yet.</p>}
    </section>
  );
}

function Editor({ data, d, p }) {
  const { film } = data;
  const [h, send] = useReducer(history, null, () => start(open(film, data.edit)));
  const [saved, setSaved] = useState(() => JSON.stringify(plain(h.now)));
  const [act, busy] = useAct();
  const [t, setT] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [pick, setPick] = useState(null);
  const [cue, setCue] = useState(null);
  const [zoom, setZoom] = useState(1);
  const edit = h.now;
  const lay = useMemo(() => layout(film, edit), [film, edit]);
  const cues = edit.subtitles.cues ?? film.subtitles ?? [];
  const dirty = JSON.stringify(plain(edit)) !== saved;
  const never = !data.version;
  const chosen = lay.clips.findIndex((c) => c.k === pick);
  const i = chosen < 0 ? lay.clips.indexOf(clipAt(lay, Math.min(t, lay.total))) : chosen;
  const out = film.scenes.filter((s) => !edit.clips.some((c) => c.sceneId === s.sceneId));

  const set = (change, key) => { setPlaying(false); send({ type: 'set', change, key }); };
  const done = () => send({ type: 'break' });
  const step = (type) => { setPlaying(false); send({ type }); };
  const seek = (v) => { setPlaying(false); setT(v); };
  const change = (k, x, key) => set((e) => ({ ...e, clips: e.clips.map((c) => (c.k === k ? { ...c, ...x } : c)) }), key);
  const trim = (k, side, v, key) => {
    const c = lay.clips.find((x) => x.k === k); if (!c) return;
    const snap = (n) => r3(Math.round(n * film.fps) / film.fps);
    const next = side === 'from' ? clamp(snap(v), 0, c.to - SHORTEST) : clamp(Math.min(snap(v), c.scene.duration), c.from + SHORTEST, c.scene.duration);
    if (Math.abs(next - c[side]) < 1e-4) return;
    const len = side === 'from' ? c.to - next : next - c.from;
    change(k, { [side]: r3(next), transition: { ...c.transition, duration: Math.min(c.transition.duration, r3(len / 2)) } }, key);
    setPick(k); setT(side === 'from' ? c.at : Math.max(0, c.at + len - 1 / film.fps)); // show the frame at the new edge
  };
  const move = (k, to, key) => { set((e) => { const c = e.clips.find((x) => x.k === k); return { ...e, clips: e.clips.filter((x) => x.k !== k).toSpliced(to, 0, c) }; }, key); setPick(k); };
  const drop = (k) => { set((e) => ({ ...e, clips: e.clips.filter((c) => c.k !== k) })); setPick(null); };
  const putBack = (s) => { const c = keyed({ sceneId: s.sceneId, from: 0, to: r3(s.duration), gain: 1, transition: { type: 'cut', duration: 0 } }); set((e) => { const order = film.scenes.map((x) => x.sceneId); const at = e.clips.findIndex((x) => order.indexOf(x.sceneId) > order.indexOf(s.sceneId)); return { ...e, clips: e.clips.toSpliced(at < 0 ? e.clips.length : at, 0, c) }; }); setPick(c.k); };
  const setCues = (f, key) => set((e) => ({ ...e, subtitles: { ...e.subtitles, cues: f(e.subtitles.cues ?? film.subtitles ?? []) } }), key);

  const save = async (say = 'Saved as a new version') => { const body = plain(edit); done(); if (!(await act(`/movies/${p._id}/edit`, { method: 'PUT', body }, say))) return false; setSaved(JSON.stringify(body)); return true; };
  const box = useRef(null);
  const run = async () => { if ((dirty || never) && !(await save('Saved'))) return; await act(`/movies/${p._id}/edit/export`, undefined, 'Export started'); };

  // Trimming can make the film shorter than where the playhead was.
  useEffect(() => { if (t > lay.total) setT(lay.total); }, [t, lay.total]);
  const blocker = useBlocker(({ currentLocation: a, nextLocation: b }) => dirty && a.pathname !== b.pathname);
  useEffect(() => {
    if (!dirty) return undefined;
    const ask = (e) => e.preventDefault();
    addEventListener('beforeunload', ask);
    return () => removeEventListener('beforeunload', ask);
  }, [dirty]);

  const key = (e) => {
    const typing = /^(TEXTAREA|SELECT)$/.test(e.target.tagName) || (e.target.tagName === 'INPUT' && !['range', 'checkbox'].includes(e.target.type));
    const k = e.key.toLowerCase();
    if ((e.ctrlKey || e.metaKey) && ['z', 'y'].includes(k)) { if (typing && e.target.tagName !== 'INPUT') return; e.preventDefault(); if (typing) e.target.blur(); step(k === 'y' || e.shiftKey ? 'redo' : 'undo'); return; }
    if (typing || e.ctrlKey || e.metaKey || e.altKey) return;
    const f = { k: () => setPlaying(!playing), ',': () => seek(clamp(t - 1 / film.fps, 0, lay.total)), '.': () => seek(clamp(t + 1 / film.fps, 0, lay.total)) }[k];
    if (f) { e.preventDefault(); if (k === 'k' && !playing && t >= lay.total - 0.05) setT(0); f(); }
  };

  // The film's own sound and picture. An export is a video too, but it is already cut.
  const own = latest(d.artifacts);
  const mine = new Set((data.exports ?? []).map((x) => x.url));
  const sound = own.find((a) => a.kind === 'audio' && (a.meta?.role === 'mix' || a.name === 'mix'))?.url;
  const whole = d.artifacts.filter((a) => a.kind === 'video' && !mine.has(a.url) && !a.meta?.edit).sort((a, b) => b.version - a.version)[0];
  const stamp = encodeURIComponent(whole?.createdAt ?? data.version ?? '');
  const frames = useMemo(() => (n) => `/movie-files/${p.slug}/renders/frames/f${String(n).padStart(6, '0')}.png?v=${stamp}`, [p.slug, stamp]);
  const now = toFilm(lay, t);
  const line = edit.subtitles.show ? cues.find((c) => now >= c.start && now < c.end)?.text : '';

  return (
    // Shortcuts belong to the whole editor; every one of them also has a button.
    <div className="stack editor" onKeyDown={key}>
      <p className="note">Your original film is never changed. Saving makes a new version of this edit, and exporting makes a new video file.</p>
      <div className="row wrap between edit-bar">
        <div className="row"><Btn aria-label="Undo" title="Undo (Ctrl+Z)" disabled={!h.past.length} onClick={() => step('undo')}><Undo2 size={15} /></Btn><Btn aria-label="Redo" title="Redo (Ctrl+Shift+Z)" disabled={!h.next.length} onClick={() => step('redo')}><Redo2 size={15} /></Btn>
          <span className="sm muted" role="status">{dirty ? 'Changes not saved' : never ? 'No saved version yet' : `Version ${data.version} saved`}</span></div>
        <div className="row wrap"><Btn onClick={() => box.current?.scrollIntoView({ behavior: 'smooth' })}><Download size={15} />Go to exports</Btn><Btn kind={dirty ? 'primary' : ''} disabled={busy || (!dirty && !never)} onClick={() => save()}>Save as new version</Btn></div>
      </div>
      <EditStage film={film} lay={lay} edit={edit} t={t} setT={setT} playing={playing} setPlaying={setPlaying} frames={frames} sound={sound} video={whole?.url} cue={line} />
      <section className="card stack tight">
        <div className="row between wrap"><h2>Timeline</h2><Select className="btn" aria-label="Zoom" options={[[1, 'Fit the whole film'], [2, 'Zoom 2×'], [4, 'Zoom 4×'], [8, 'Zoom 8×']]} value={zoom} onChange={(v) => setZoom(+v)} /></div>
        <EditTracks film={film} lay={lay} edit={edit} cues={cues} t={t} seek={seek} playing={playing} pick={lay.clips[i]?.k} setPick={setPick} cue={cue} setCue={setCue} trim={trim} move={move} done={done} zoom={zoom} thumb={(c) => frames(c.scene.first + Math.floor(c.scene.count / 3))} />
        {out.length > 0 && <div className="row wrap left-out"><span className="muted sm">Left out:</span>{out.map((s) => <Btn key={s.sceneId} onClick={() => putBack(s)}><Plus size={14} />{s.title}</Btn>)}</div>}
        <details className="sm"><summary>Keyboard and mouse</summary><ul className="dots"><li>Drag a clip to reorder it. Drag its edges to trim it.</li><li>On a clip: Alt and the left or right arrow move it.</li><li>On an edge: arrows trim by one frame, with Shift by one second.</li><li>K plays and pauses. Comma and full stop go one frame back and forward.</li><li>Ctrl+Z undoes, Ctrl+Shift+Z does it again.</li></ul></details>
      </section>
      <div className="split collapse">
        <ClipCard key={lay.clips[i].k} c={lay.clips[i]} i={i} n={lay.clips.length} change={change} trim={trim} move={move} drop={drop} done={done} />
        <section className="card stack"><h2>Whole film</h2>
          <Field label="Shape"><Select options={SHAPES} value={edit.shape} onChange={(shape) => set((e) => ({ ...e, shape }))} /></Field>
          <Field label="Colour mood" hint="For every scene, also for text that is part of a picture. Subtitles keep their colours."><Select options={moods.map((m) => [m.id, `${m.name}. ${m.hint}`])} value={edit.grade.mood} onChange={(mood) => set((e) => ({ ...e, grade: { ...e.grade, mood } }))} /></Field>
          {edit.grade.mood !== 'none' && <Field label={<>Strength of the mood <span className="mono muted">{Math.round(edit.grade.amount * 100)}%</span></>}><input type="range" min={0} max={1} step={0.05} value={edit.grade.amount} aria-label="Strength of the mood" aria-valuetext={`${Math.round(edit.grade.amount * 100)}%`} onChange={(ev) => { const amount = +ev.target.value; set((e) => ({ ...e, grade: { ...e.grade, amount } }), 'grade'); }} onBlur={done} onPointerUp={done} /></Field>}
          <Volume label="Music volume" hint="You hear this only in the exported film. The preview plays the finished mix." value={edit.music.gain} set={(gain) => set((e) => ({ ...e, music: { gain } }), 'music')} done={done} />
          <Field label="Note for this version"><Input value={edit.note} maxLength={300} onChange={(note) => set((e) => ({ ...e, note }), 'note')} onBlur={done} placeholder="Shorter, for Reels" /></Field>
        </section>
      </div>
      <Subtitles film={film} lay={lay} edit={edit} cues={cues} cue={cue} setCue={setCue} setCues={setCues} set={set} seek={seek} t={t} done={done} />
      <div ref={box}><Exports d={d} list={data.exports ?? []} busy={busy} run={run} dirty={dirty || never} /></div>
      {blocker.state === 'blocked' && <Confirm title="Leave without saving?" text="Your changes to this edit are not saved. The original film is not affected." yes="Leave" onYes={() => blocker.proceed()} onClose={() => blocker.reset()} />}
    </div>
  );
}

export default function Edit({ d, p }) {
  const made = p.video || d.artifacts.some((a) => a.kind === 'video');
  // Asked again when the task list changes, so a finished export shows up.
  const q = useGet(made && `/movies/${p._id}/edit`, { retry: false, refetchInterval: 5000 });
  if (!made || [404, 409].includes(q.error?.status) && !q.data) return <Empty icon={Scissors} title="The editor opens when the film is finished" sub={q.error?.message ?? 'You can then trim, reorder, change the sound and the subtitles, and export new versions. The original film stays as it is.'} />;
  return <Load q={q}>{(data) => (data.film?.scenes?.length ? <Editor data={data} d={d} p={p} /> : <Empty icon={Scissors} title="Nothing to edit yet" sub="This film has no scenes." />)}</Load>;
}
