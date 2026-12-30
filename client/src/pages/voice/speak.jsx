/** Text to Speech and the Emotional Voice Studio: one text at a time. */
import { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { useAct, useGet } from '../../api.js';
import { Area, Btn, Empty, Field, Modal, Opt, Select } from '../../ui.jsx';
import { Acting, DEFAULTS, Download, Feeling, Lines, NeedsModel, Progress, Sound, TextFile, Tuning, VS, VoiceSelect, jobSound, secs, useJob, useLines, useModel, useOptions } from './parts.jsx';

/** Put a finished recording into one of the user's videos. */
function Place({ job }) {
  const [open, setOpen] = useState(false); const [video, setVideo] = useState(''); const [scene, setScene] = useState(''); const [act, busy] = useAct(); const go = useNavigate();
  const { data: list } = useGet(open ? '/videos' : null); const { data: v } = useGet(video ? `/videos/${video}` : null);
  const save = async () => { const r = await act(`${VS}/jobs/${job._id}/place`, { body: { video, scene: scene || undefined } }, 'The voice is in your video'); if (r) go(`/videos/${video}/script`); };
  return <><Btn onClick={() => setOpen(true)}>Use in a video</Btn>{open && <Modal title="Use this voice in a video" onClose={() => setOpen(false)}>
    <Field label="Video"><Select value={video} onChange={(x) => { setVideo(x); setScene(''); }} options={[['', 'Choose a video'], ...(list?.items ?? []).map((x) => [x._id, x.title])]} /></Field>
    {v && <Field label="Scene" hint={scene ? 'The words of this scene are replaced by the spoken ones.' : 'A new scene is added at the end, with the spoken words.'}><Select value={scene} onChange={setScene} options={[['', 'New scene at the end'], ...v.scenes.map((s, i) => [s._id, `${i + 1}. ${s.title || s.narration.slice(0, 40)}`])]} /></Field>}
    <div className="row"><Btn kind="primary" disabled={!v || busy || !!v.job} onClick={save}>Put it in the video</Btn>{v?.job && <span className="muted sm">The studio is working on this video.</span>}</div>
  </Modal>}</>;
}

/** A finished recording with everything that can be done with it. */
export function Result({ job, editing, children }) {
  return (
    <section className="card stack tight">
      <div className="row"><h2 className="grow trunc">{job.title}</h2>{job.output?.sec && <span className="mono sm muted">{secs(job.output.sec)}</span>}</div>
      <Progress job={job} />
      {job.output?.file && !job.open && <><Sound {...jobSound(job)} version={job.output.file} /><div className="row wrap"><Download job={job} />{job.state === 'completed' && job.kind !== 'video' && job.kind !== 'preview' && <Place job={job} />}{!editing && <Btn to={`${VS}/editor/${job._id}`}>Edit the sound</Btn>}{children}</div></>}
      {job.stats && !job.open && <p className="muted sm">Spoken in {secs(job.stats.tookSec)}{job.stats.rtf ? `, ${job.stats.rtf} seconds of work for each second of sound` : ''}.</p>}
    </section>
  );
}

export function Speak() {
  const [params, setParams] = useSearchParams(); const [act, busy] = useAct();
  const [text, setText] = useState(''); const [v, setV] = useState({ ...DEFAULTS, profile: params.get('voice') ?? undefined }); const [chosen, setChosen] = useState('');
  const { model, models, works, known } = useModel(chosen); const id = params.get('job'); const { data: job } = useJob(id);
  const set = (k) => (x) => setV((o) => ({ ...o, [k]: x }));
  const n = [...text.trim()].length; const parts = Math.max(1, Math.ceil(n / (model?.maxChars ?? 260)));
  const make = async (preview) => { const j = await act(`${VS}/speech`, { body: { text, ...v, model: model?.id, preview } }); if (j) setParams({ job: j._id }, { replace: true }); };
  const again = () => act(`${VS}/jobs/${job._id}/lines/${job.lines[0]._id}/again`, { body: {} });
  return (
    <div className="stack">
      <NeedsModel model={model} known={known} />
      <section className="card stack tight">
        <Field label="Text" hint={n ? `${n} characters${parts > 1 ? `, spoken in about ${parts} parts and joined` : ''}. The language is found by itself: Hindi, English or both.` : 'Type or paste Hindi, English or both.'}><Area rows={5} value={text} maxLength={20000} onChange={setText} placeholder="नमस्ते! आज मैं आपको एक कहानी सुनाता हूँ।" className="input vs-text" /></Field>
        <div className="row wrap"><TextFile onText={(t) => setText(t.slice(0, 20000))} />{text && <Btn kind="link" onClick={() => setText('')}>Clear</Btn>}</div>
        <div className="grid" style={{ '--n': 2 }}>
          <VoiceSelect value={v.profile} voice={v.voice} model={model} onChange={(p) => setV((o) => ({ ...o, ...p }))} />
          <Field label="Model"><Select value={model?.id ?? ''} onChange={setChosen} options={models.map((m) => [m.id, `${m.name}${m.device === 'cpu' ? ', on the processor' : ''}`])} /></Field>
        </div>
        <Feeling v={v} set={set} model={model} />
        <details><summary>Speed, pitch and more</summary><div style={{ marginTop: 12 }}><Tuning v={v} set={set} model={model} /></div></details>
        <div className="row wrap"><Btn kind="primary" disabled={!n || busy || !works} onClick={() => make(false)}>Speak all of it</Btn><Btn disabled={!n || busy || !works} onClick={() => make(true)} title="Only the beginning, before everything else that waits">Try the beginning</Btn></div>
      </section>
      {job && <Result job={job}><Btn disabled={busy} onClick={again}>Speak it again</Btn></Result>}
    </div>
  );
}

const MOST = 6;
/** The same words in several feelings, to compare them. */
export function Emotions() {
  const o = useOptions(); const [params, setParams] = useSearchParams(); const [act, busy] = useAct();
  const [text, setText] = useState(''); const [v, setV] = useState(DEFAULTS); const [on, setOn] = useState(['happy', 'sad', 'angry']);
  const { model, works, known } = useModel('voxcpm2'); const { data: job } = useJob(params.get('job')); const [lines, setLines] = useLines(job);
  const set = (k) => (x) => setV((p) => ({ ...p, [k]: x }));
  const flip = (id) => setOn((l) => (l.includes(id) ? l.filter((x) => x !== id) : l.length < MOST ? [...l, id] : l));
  const make = async () => { const j = await act(`${VS}/dialogue`, { body: { title: `Feelings: ${text.trim().slice(0, 40)}`, model: 'voxcpm2', lines: on.map((id) => ({ ...v, text, emotion: id, speaker: o.emotions.find((e) => e.id === id)?.name, pauseAfter: 0.8 })) } }); if (j) setParams({ job: j._id }, { replace: true }); };
  return (
    <div className="stack">
      <NeedsModel model={model} known={known} />
      <section className="card stack tight">
        <Field label="A line to try"><Area rows={2} value={text} maxLength={400} onChange={setText} placeholder="तुम वापस आ गए! मुझे यकीन नहीं हो रहा।" className="input vs-text" /></Field>
        <h3>Feelings <span className="muted sm">Choose up to {MOST} to compare</span></h3>
        <div className="vs-feelings">{o.emotions.map((e) => <button type="button" key={e.id} className={`opt ${on.includes(e.id) ? 'on' : ''}`} style={{ '--c': `var(--${e.tone})` }} aria-pressed={on.includes(e.id)} disabled={!on.includes(e.id) && on.length >= MOST} onClick={() => flip(e.id)}><i />{e.name}</button>)}</div>
        <div className="grid" style={{ '--n': 2 }}><VoiceSelect value={v.profile} model={model} onChange={(p) => setV((x) => ({ ...x, ...p }))} /><Field label="Style"><Select value={v.style} onChange={set('style')} options={o.styles.map((s) => [s.id, s.loose ? `${s.name} (not always clear)` : s.name])} /></Field><Acting v={v} set={set} model={model} /></div>
        <div className="vs-opts">{[[20, 'Light'], [50, 'Medium'], [85, 'Strong']].map(([n, name]) => <Opt key={n} on={v.intensity === n} title={name} onClick={() => set('intensity')(n)} />)}</div>
        <details><summary>Speed, pitch and more</summary><div style={{ marginTop: 12 }}><Tuning v={v} set={set} model={model} /></div></details>
        <div className="row wrap"><Btn kind="primary" disabled={!text.trim() || !on.length || busy || !works} onClick={make}>Hear {on.length === 1 ? 'it' : `all ${on.length}`}</Btn><span className="muted sm">The model is told the feeling in words, so each try is a little different.</span></div>
      </section>
      {job ? <Result job={job} /> : <Empty title="Compare before you choose" sub="Each feeling becomes a line that you can play, download or speak again." />}
      {job && <Lines lines={lines} onChange={setLines} model={model} job={job} fixed />}
    </div>
  );
}
