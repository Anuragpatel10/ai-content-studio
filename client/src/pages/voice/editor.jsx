/** Audio Editor: cuts, pauses, volume, order, music and effects. The first recordings are never changed. */
import { useRef, useState } from 'react';
import { ArrowDown, ArrowUp, AudioLines } from 'lucide-react';
import { useParams } from 'react-router';
import { useAct, useGet, when } from '../../api.js';
import { Btn, Confirm, Empty, Field, Input, Load, Select, Text } from '../../ui.jsx';
import { Range, Sound, VS, forServer, jobSound, secs, useJob, useLines } from './parts.jsx';
import { Result } from './speak.jsx';

function Sounds() {
  const { data: list = [] } = useGet(`${VS}/sounds`); const [act, busy] = useAct(); const file = useRef(null); const [kind, setKind] = useState('music'); const [gone, setGone] = useState(null);
  const add = (f) => { if (!f) return; const form = new FormData(); form.append('name', f.name.replace(/\.\w+$/, '')); form.append('kind', kind); form.append('file', f); act(`${VS}/sounds`, { form }, 'Sound added'); };
  return (
    <details className="card"><summary>My sound files{list.length > 0 && ` · ${list.length}`}</summary><div className="stack tight" style={{ marginTop: 12 }}>
      <p className="muted sm">Add your own files, up to 20 MB. Use only music that you may publish.</p>
      <div className="row wrap"><Select className="btn" aria-label="Kind of sound" value={kind} onChange={setKind} options={[['music', 'Music'], ['effect', 'Effect']]} /><Btn disabled={busy} onClick={() => file.current.click()}>{busy ? 'Adding…' : 'Add a file'}</Btn><input ref={file} type="file" hidden accept="audio/*" aria-label="Sound file" onChange={(e) => { add(e.target.files[0]); e.target.value = ''; }} /></div>
      {list.map((s) => <div className="row wrap" key={s._id}><Sound src={`${VS}/sounds/${s._id}/audio`} version={s._id} label={`Play ${s.name}`} /><Text title={s.name} sub={`${s.kind === 'music' ? 'Music' : 'Effect'} · ${secs(s.sec)}`} /><Btn kind="link" onClick={() => setGone(s)}>Remove</Btn></div>)}
      {gone && <Confirm title="Remove this sound?" text={`“${gone.name}” is deleted, and recordings that use it lose it the next time they are joined.`} yes="Remove sound" busy={busy} onClose={() => setGone(null)} onYes={async () => { await act(`${VS}/sounds/${gone._id}`, { method: 'DELETE' }, 'Sound removed'); setGone(null); }} />}
    </div></details>
  );
}

function Edit({ job }) {
  const [lines, setLines, dirtyLines] = useLines(job); const { data: sounds = [] } = useGet(`${VS}/sounds`); const [act, busy] = useAct();
  const [mixEdit, setMix] = useState(null); const mix = mixEdit ?? { music: job.mix?.music ?? {}, effects: job.mix?.effects ?? [], normalise: job.mix?.normalise !== false };
  const [on, setOn] = useState(0); const i = Math.min(on, lines.length - 1); const l = lines[i]; const dirty = dirtyLines || !!mixEdit;
  const put = (patch) => setLines(lines.map((x, k) => (k === i ? { ...x, ...patch } : x))); const set = (k) => (x) => put({ [k]: x });
  const move = (by) => { const n = [...lines]; [n[i], n[i + by]] = [n[i + by], n[i]]; setLines(n); setOn(i + by); };
  const total = lines.reduce((a, x) => a + (x.sec ?? 1) + x.pauseBefore + x.pauseAfter, 0) || 1; const s = (x) => `${x.toFixed(2)} s`;
  const save = async () => { if (await act(`${VS}/jobs/${job._id}`, { method: 'PATCH', body: { ...(dirtyLines && { lines: forServer(lines) }), ...(mixEdit && { mix }) } })) setMix(null); };
  const effect = (k, patch) => setMix({ ...mix, effects: mix.effects.map((e, n) => (n === k ? { ...e, ...patch } : e)) });
  return (
    <div className="stack">
      <Result job={job} editing />
      <fieldset disabled={job.open} className="stack vs-plain">
        <section className="card stack tight">
          <h2>Lines</h2>
          <div className="vs-track" role="group" aria-label="Lines in order">{lines.map((x, k) => <button type="button" key={x.key} className={k === i ? 'on' : ''} aria-pressed={k === i} style={{ flexGrow: ((x.sec ?? 1) / total) * 100, marginLeft: `${(x.pauseBefore / total) * 100}%`, marginRight: `${(x.pauseAfter / total) * 100}%` }} title={x.text} onClick={() => setOn(k)}>{k + 1}</button>)}</div>
          <div className="row"><Text title={`${i + 1}. ${l.speaker}`} sub={l.text} /><Btn aria-label="Move earlier" disabled={!i} onClick={() => move(-1)}><ArrowUp size={15} /></Btn><Btn aria-label="Move later" disabled={i === lines.length - 1} onClick={() => move(1)}><ArrowDown size={15} /></Btn></div>
          {l.file && <Sound {...jobSound(job, `?line=${l._id}`)} version={l.file} label="Play this line" />}
          <div className="grid" style={{ '--n': 3 }}>
            <Range label="Cut from the start" value={l.trimStart} onChange={set('trimStart')} max={Math.max(0.1, (l.rawSec ?? 1) - l.trimEnd - 0.1)} step={0.05} show={s} /><Range label="Cut from the end" value={l.trimEnd} onChange={set('trimEnd')} max={Math.max(0.1, (l.rawSec ?? 1) - l.trimStart - 0.1)} step={0.05} show={s} /><Range label="Volume" value={l.gain} onChange={set('gain')} min={-20} max={12} step={0.5} show={(x) => `${x > 0 ? '+' : ''}${x} dB`} />
            <Range label="Speed" value={l.speed} onChange={set('speed')} min={0.6} max={1.6} step={0.05} show={(x) => `${x.toFixed(2)}×`} /><Range label="Pitch" value={l.pitch} onChange={set('pitch')} min={-6} max={6} step={0.5} /><Range label="Fade in" value={l.fadeIn} onChange={set('fadeIn')} max={3} step={0.05} show={s} />
            <Range label="Pause before" value={l.pauseBefore} onChange={set('pauseBefore')} max={10} step={0.05} show={s} /><Range label="Pause after" value={l.pauseAfter} onChange={set('pauseAfter')} max={10} step={0.05} show={s} /><Range label="Fade out" value={l.fadeOut} onChange={set('fadeOut')} max={3} step={0.05} show={s} />
          </div>
        </section>
        <section className="card stack tight">
          <Text title="Music and effects" sub={job.kind === 'video' ? 'They are only in the sound you download here. The scenes of the video get the voices alone.' : 'They are laid under the finished speech.'} />
          <div className="grid" style={{ '--n': 3 }}>
            <Field label="Music"><Select value={mix.music?.sound ?? ''} onChange={(x) => setMix({ ...mix, music: { volume: 25, duck: true, ...mix.music, sound: x || undefined } })} options={[['', 'No music'], ...sounds.filter((x) => x.kind === 'music').map((x) => [x._id, x.name])]} /></Field>
            {mix.music?.sound && <Range label="Music volume" value={mix.music.volume ?? 25} onChange={(volume) => setMix({ ...mix, music: { ...mix.music, volume } })} show={(x) => `${x}%`} />}
            {mix.music?.sound && <label className="row sm"><input type="checkbox" checked={mix.music.duck !== false} onChange={(e) => setMix({ ...mix, music: { ...mix.music, duck: e.target.checked } })} />Quieter while someone speaks</label>}
          </div>
          {mix.effects.map((e, k) => <div className="row wrap" key={k}><Select aria-label={`Effect ${k + 1}`} className="btn" value={e.sound} onChange={(sound) => effect(k, { sound })} options={sounds.map((x) => [x._id, x.name])} /><label className="row sm">at<Input type="number" min={0} step={0.1} style={{ width: 90 }} value={e.at} onChange={(x) => effect(k, { at: Math.max(0, Number(x) || 0) })} />seconds</label><div className="grow"><Range label="Volume" value={e.volume ?? 60} onChange={(volume) => effect(k, { volume })} show={(x) => `${x}%`} /></div><Btn kind="link" onClick={() => setMix({ ...mix, effects: mix.effects.filter((_, n) => n !== k) })}>Remove</Btn></div>)}
          <div><Btn disabled={!sounds.length} title={sounds.length ? undefined : 'Add a sound file first'} onClick={() => setMix({ ...mix, effects: [...mix.effects, { sound: sounds.find((x) => x.kind === 'effect')?._id ?? sounds[0]._id, at: 0, volume: 60 }] })}>Add an effect</Btn></div>
        </section>
      </fieldset>
      <Sounds />
      {dirty && <section className="card save sticky keep"><div className="grow" role="status"><h3>Not saved yet</h3><p className="muted sm">Cuts, pauses and music need no new speech, so this is quick.</p></div><Btn onClick={() => { setLines(null); setMix(null); }}>Undo</Btn><Btn kind="primary" disabled={busy || job.open} onClick={save}>Apply</Btn></section>}
    </div>
  );
}

export function Editor() {
  const { id } = useParams(); const q = useJob(id); const list = useGet(id ? null : `${VS}/jobs?limit=30`);
  if (id) return <Load q={q}>{(job) => <Edit key={job._id} job={job} />}</Load>;
  return <div className="stack"><Load q={list}>{(jobs) => { const ready = jobs.filter((j) => j.output?.file && !j.open); return ready.length ? <section className="card list last">{ready.map((j) => <div className="row wrap" key={j._id}><Text title={j.title} sub={`${j.total} ${j.total === 1 ? 'line' : 'lines'} · ${secs(j.output.sec)} · ${when(j.createdAt)}`} /><Btn to={`${VS}/editor/${j._id}`}>Edit</Btn></div>)}</section> : <Empty icon={AudioLines} title="Nothing to edit yet" sub="Speak a text first. Then you can cut it, change the pauses and add music here."><Btn kind="primary" to={`${VS}/speech`}>Speak a text</Btn></Empty>; }}</Load><Sounds /></div>;
}
