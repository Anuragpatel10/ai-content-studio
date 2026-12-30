/** Pieces that several sections of the AI Voice Studio share. */
import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowDown, ArrowUp, ChevronDown, Pause, Play, Plus, RotateCcw, Trash2 } from 'lucide-react';
import { api, mmss, useAct, useGet } from '../../api.js';
import { Area, Badge, Bar, Btn, Field, Input, Modal, Select } from '../../ui.jsx';

export const VS = '/voice-studio';
export const useOptions = () => useGet(`${VS}/options`, { staleTime: Infinity }).data ?? { emotions: [], styles: [], starters: [], agents: [] };
export const useVoices = () => useGet(`${VS}/voices`, { refetchInterval: (q) => (q.state.data?.some((v) => v.status === 'making') ? 1500 : false) });
export const useModels = () => useGet(`${VS}/models`, { refetchInterval: (q) => (q.state.data?.some((m) => m.install?.running) ? 1500 : 15_000) });
export const useJob = (id) => useGet(id ? `${VS}/jobs/${id}` : null, { refetchInterval: (q) => (q.state.data?.open ? 900 : false) });
export const secs = (s) => (s == null ? '' : s < 60 ? `${s.toFixed(1)} s` : mmss(s));
const works = (m) => ['ready', 'loaded', 'busy'].includes(m?.health.state);

/** The chosen model with what it can do, and whether it can work now. */
export function useModel(id) {
  const { data: list } = useModels(); const { data: s } = useGet(`${VS}/settings`);
  const m = list?.find((x) => x.id === (id || s?.model));
  return { model: m, models: list ?? [], works: works(m), known: !!list };
}
export function NeedsModel({ model, known }) {
  if (!known || works(model)) return null;
  const busy = model?.health.state === 'installing';
  return <p className="note" role="status">{busy ? `${model.name} is being installed: ${model.install.step ?? ''}` : `${model?.name ?? 'The speech model'} is not installed yet.`} <Btn kind="link" className="inline" to={`${VS}/models`}>Open the Model Manager</Btn></p>;
}

let playing = null; // only one sound at a time in the whole studio
/** A sound with its shape. `src` and `shape` are addresses under /api; `version` changes when the file does. */
export function Sound({ src, shape, version = '', label = 'Play', small }) {
  const audio = useRef(null); const [on, setOn] = useState(false); const [at, setAt] = useState(0); const [bad, setBad] = useState(false);
  const { data: peaks } = useGet(shape ? `${shape}${shape.includes('?') ? '&' : '?'}v=${encodeURIComponent(version)}` : null, { staleTime: Infinity });
  const url = `/api${src}${src.includes('?') ? '&' : '?'}v=${encodeURIComponent(version)}`;
  useEffect(() => () => { audio.current?.pause(); }, []);
  useEffect(() => { setAt(0); setOn(false); setBad(false); }, [url]);
  const toggle = () => { const a = audio.current; if (on) { a.pause(); return; } if (playing && playing !== a) playing.pause(); playing = a; a.play().catch(() => setBad(true)); };
  const path = useMemo(() => (peaks ?? []).map((p, i) => { const h = Math.max(1, p * 0.48); return `M${i} ${50 - h}V${50 + h}`; }).join(''), [peaks]);
  const seek = (e) => { const a = audio.current; const r = e.currentTarget.getBoundingClientRect(); if (a.duration) { a.currentTime = ((e.clientX - r.left) / r.width) * a.duration; setAt(a.currentTime / a.duration); } };
  return (
    <div className={`vs-sound ${small ? 'small' : ''}`}>
      <Btn aria-label={on ? 'Pause' : label} title={on ? 'Pause' : label} onClick={toggle}>{on ? <Pause size={15} /> : <Play size={15} />}</Btn>
      {/* The buttons do the same for the keyboard. */}
      {shape && <svg viewBox={`0 0 ${Math.max(1, peaks?.length ?? 300)} 100`} preserveAspectRatio="none" onClick={seek} aria-hidden><path d={path} /><rect x="0" y="0" width={at * (peaks?.length ?? 300)} height="100" /></svg>}
      {bad && <span className="sm muted" role="alert">This sound could not be played.</span>}
      <audio ref={audio} src={url} preload="none" onPlay={() => setOn(true)} onPause={() => setOn(false)} onEnded={() => { setOn(false); setAt(0); }} onTimeUpdate={(e) => setAt(e.target.duration ? e.target.currentTime / e.target.duration : 0)} onError={() => { if (on) setBad(true); }} />
    </div>
  );
}
export const jobSound = (j, q = '') => ({ src: `${VS}/jobs/${j._id}/audio${q}`, shape: `${VS}/jobs/${j._id}/peaks${q}` });

const TONE = { completed: 'ok', failed: 'bad', cancelled: 'wait', queued: 'wait' };
const STATE = { queued: 'Waiting', preparing: 'Preparing', 'loading model': 'Loading model', generating: 'Speaking', 'processing audio': 'Joining sound', completed: 'Ready', failed: 'Failed', cancelled: 'Stopped' };
export const State = ({ s }) => <span className="badge" style={{ '--t': `var(--${TONE[s] ?? 'work'})` }}>{STATE[s] ?? s}</span>;

/** Where a job is, with the button that fits. Lines give real progress; the rest is told in words. */
export function Progress({ job }) {
  const [act, busy] = useAct();
  if (job.state === 'completed') return null;
  return (
    <div className="stack tight" role="status">
      <div className="row wrap"><State s={job.state} /><span className="grow sm muted">{job.error || (job.hold ? `Paused: ${job.hold}` : job.note) || (job.open ? 'It starts in a moment' : '')}</span>
        {job.open ? <Btn disabled={busy} onClick={() => act(`${VS}/jobs/${job._id}/cancel`)}>Stop</Btn> : <Btn disabled={busy} onClick={() => act(`${VS}/jobs/${job._id}/retry`)}>{job.done ? 'Continue' : 'Try again'}</Btn>}
      </div>
      {job.open && job.total > 1 && <Bar v={(job.done / job.total) * 100} label="Lines spoken" />}
    </div>
  );
}

/** Ways to download, for the whole recording or one line. */
export function Download({ job, q = '' }) {
  const [open, setOpen] = useState(false); const [f, setF] = useState({ format: 'mp3', rate: 48000, channels: 1 });
  const set = (k) => (v) => setF((x) => ({ ...x, [k]: v }));
  const href = `/api${VS}/jobs/${job._id}/download?${new URLSearchParams(f)}${q.replace('?', '&')}`;
  return <><Btn onClick={() => setOpen(true)}>Download</Btn>{open && <Modal title="Download the sound" onClose={() => setOpen(false)}>
    <div className="grid" style={{ '--n': 3 }}><Field label="Format"><Select value={f.format} onChange={set('format')} options={[['mp3', 'MP3, small'], ['wav', 'WAV, best quality']]} /></Field><Field label="Sample rate"><Select value={f.rate} onChange={set('rate')} options={[[48000, '48 kHz, for video'], [44100, '44.1 kHz'], [24000, '24 kHz']]} /></Field><Field label="Channels"><Select value={f.channels} onChange={set('channels')} options={[[1, 'Mono'], [2, 'Stereo']]} /></Field></div>
    <div className="row wrap"><a className="btn primary" href={href} onClick={() => setOpen(false)}>Download</a><a className="btn" href={`/api${VS}/jobs/${job._id}/subtitles${q}`} onClick={() => setOpen(false)}>Subtitles (SRT)</a></div>
  </Modal>}</>;
}

const Range = ({ label, value, onChange, min = 0, max = 100, step = 1, show, hint }) => <label className="field"><span className="row between">{label}<b className="mono sm muted">{show ? show(value) : value}</b></span><input type="range" min={min} max={max} step={step} value={value} onChange={(e) => onChange(Number(e.target.value))} />{hint && <small>{hint}</small>}</label>;
export { Range };
export const DEFAULTS = { emotion: 'neutral', intensity: 50, style: 'normal', speed: 1, pitch: 0, energy: 50, strictness: 50, acting: 'voice', accent: '', instructions: '' };

/** Which voice speaks: a saved one, or one of the fixed voices when the model has them. */
export function VoiceSelect({ value, voice, onChange, model, label = 'Voice', none = 'Narrator voice' }) {
  const { data: voices = [] } = useVoices();
  if (model?.voices) return <Field label={label}><Select value={voice || model.voices[0]} onChange={(v) => onChange({ voice: v })} options={model.voices} /></Field>;
  return <Field label={label}><Select value={value ?? ''} onChange={(v) => onChange({ profile: v || undefined })} options={[['', none], ...voices.filter((v) => v.playable).map((v) => [v._id, v.name])]} /></Field>;
}
export const Acting = ({ v, set, model }) => (model?.acting ? <Field label="More important" hint={v.acting === 'feeling' ? 'The feeling is much clearer, but it can sound like another person.' : 'Feelings are gentle, and the voice stays the same.'}><Select value={v.acting ?? 'voice'} onChange={set('acting')} options={[['voice', 'The same voice'], ['feeling', 'A stronger feeling']]} /></Field> : null);
export function Feeling({ v, set, model }) {
  const o = useOptions();
  if (model && !model.emotions) return <p className="muted sm">{model.name} cannot show feelings. Choose VoxCPM2 for that.</p>;
  return (
    <div className="grid" style={{ '--n': 3 }}>
      <Field label="Feeling"><Select value={v.emotion} onChange={set('emotion')} options={o.emotions.map((e) => [e.id, e.name])} /></Field>
      <Range label="How strong" value={v.intensity} onChange={set('intensity')} show={(x) => (x < 34 ? 'Light' : x < 67 ? 'Medium' : 'Strong')} />
      <Field label="Style"><Select value={v.style} onChange={set('style')} options={o.styles.map((s) => [s.id, s.loose ? `${s.name} (not always clear)` : s.name])} /></Field>
      <Acting v={v} set={set} model={model} />
    </div>
  );
}
/** The finer controls. Speed and pitch are applied to the finished sound, so every model has them. */
export function Tuning({ v, set, model }) {
  return (
    <div className="grid" style={{ '--n': 3 }}>
      <Range label="Speed" value={v.speed} onChange={set('speed')} min={0.6} max={1.6} step={0.05} show={(x) => `${x.toFixed(2)}×`} />
      <Range label="Pitch" value={v.pitch} onChange={set('pitch')} min={-6} max={6} step={0.5} show={(x) => `${x > 0 ? '+' : ''}${x}`} />
      {model?.instructions !== false && <Range label="Energy" value={v.energy} onChange={set('energy')} show={(x) => (x <= 30 ? 'Low' : x >= 70 ? 'High' : 'Normal')} />}
      {model?.strictness !== false && <Range label="Follow the voice and feeling" value={v.strictness} onChange={set('strictness')} show={(x) => (x < 34 ? 'Freely' : x < 67 ? 'Normal' : 'Closely')} hint="Lower is freer and steadier. Higher follows more closely, but can sound strained." />}
      {model?.instructions !== false && <Field label="Accent"><Input value={v.accent ?? ''} onChange={set('accent')} maxLength={80} placeholder="Indian English accent" /></Field>}
      {model?.instructions !== false && <Field label="Extra instruction" hint="In English, a few words."><Input value={v.instructions ?? ''} onChange={set('instructions')} maxLength={200} placeholder="as if telling a secret" /></Field>}
    </div>
  );
}

/** Text from a file: plain text, or subtitles without their numbers and times. */
export function TextFile({ onText, children = 'Open a text file' }) {
  const file = useRef(null);
  const read = async (f) => { if (!f) return; const t = await f.text(); onText(/\.(srt|vtt)$/i.test(f.name) ? t.replace(/^WEBVTT.*$/m, '').split(/\r?\n/).filter((l) => !/^\d+$/.test(l.trim()) && !/-->/.test(l)).join('\n').trim() : t); };
  return <><Btn onClick={() => file.current.click()}>{children}</Btn><input ref={file} type="file" hidden accept=".txt,.md,.srt,.vtt,text/plain" aria-label="Text file" onChange={(e) => { read(e.target.files[0]); e.target.value = ''; }} /></>;
}

let next = 0;
export const newLine = (x = {}) => ({ ...DEFAULTS, speaker: 'Narrator', text: '', pauseBefore: 0, pauseAfter: 0.35, ...x, key: `n${++next}` });
export const withKeys = (lines) => lines.map((l) => newLine(l));
export const forServer = (lines) => lines.map(({ key: _, number: __, ...l }) => l);

/** Lines that can be changed: who speaks, how, what and in which order. `job` adds the recording of each line. */
export function Lines({ lines, onChange, model, job, fixed }) {
  const o = useOptions(); const [open, setOpen] = useState(null); const [act, busy] = useAct();
  const put = (i, patch) => onChange(lines.map((l, k) => (k === i ? { ...l, ...patch } : l)));
  const move = (i, by) => { const l = [...lines]; [l[i], l[i + by]] = [l[i + by], l[i]]; onChange(l); };
  const byId = new Map((job?.lines ?? []).map((l) => [l._id, l])); const locked = !!job?.open;
  return (
    <ol className="stack tight">
      {lines.map((l, i) => {
        const rec = byId.get(l._id); const more = open === l.key; const set = (k) => (x) => put(i, { [k]: x, ...(k !== 'text' && k !== 'speaker' && { by: 'you' }) });
        const scene = l.number && l.number !== lines[i - 1]?.number;
        return (
          <li key={l.key} className="stack tight">
            {scene && <h3 className="muted">Scene {l.number}</h3>}
            <div className="card stack tight vs-line">
              <div className="vs-who">
                <span className="mono muted">{String(i + 1).padStart(2, '0')}</span>
                <Input aria-label={`Speaker of line ${i + 1}`} value={l.speaker} disabled={locked} maxLength={60} onChange={set('speaker')} />
                <VoiceIn l={l} model={model} disabled={locked} onChange={(p) => put(i, p)} n={i + 1} />
                {model?.emotions !== false && <Select aria-label={`Feeling of line ${i + 1}`} value={l.emotion} disabled={locked} onChange={set('emotion')} options={o.emotions.map((e) => [e.id, e.name])} />}
                <div className="row vs-tools">
                  <Btn kind="link" aria-label={`More for line ${i + 1}`} aria-expanded={more} title="More" onClick={() => setOpen(more ? null : l.key)}><ChevronDown size={15} style={{ rotate: more ? '180deg' : undefined }} /></Btn>
                  {!fixed && <><Btn kind="link" aria-label={`Move line ${i + 1} up`} disabled={locked || !i} onClick={() => move(i, -1)}><ArrowUp size={15} /></Btn><Btn kind="link" aria-label={`Move line ${i + 1} down`} disabled={locked || i === lines.length - 1} onClick={() => move(i, 1)}><ArrowDown size={15} /></Btn><Btn kind="link" aria-label={`Remove line ${i + 1}`} disabled={locked || lines.length === 1} onClick={() => onChange(lines.filter((_, k) => k !== i))}><Trash2 size={15} /></Btn></>}
                </div>
              </div>
              <Area aria-label={`Words of line ${i + 1}`} value={l.text} disabled={locked} rows={1} onChange={set('text')} placeholder="What is said" />
              {rec && (rec.status === 'done' ? <div className="row"><div className="grow"><Sound {...jobSound(job, `?line=${rec._id}`)} version={rec.file} label={`Play line ${i + 1}`} small /></div><span className="mono sm muted">{secs(rec.sec)}</span><Btn kind="link" disabled={locked || busy} title="Speak this line again. The others stay." onClick={() => act(`${VS}/jobs/${job._id}/lines/${rec._id}/again`, { body: forServer([l])[0] })}><RotateCcw size={14} />Again</Btn></div> : rec.error && <p className="sm warn" role="alert">{rec.error}</p>)}
              {rec?.quality?.issues?.length > 0 && <p className="sm warn">Listen to this line: it may be {rec.quality.issues.join(', ')}.</p>}
              {more && <div className="stack tight vs-more"><Feeling v={l} set={set} model={model} /><Tuning v={l} set={set} model={model} /><div className="grid" style={{ '--n': 3 }}><Range label="Pause before" value={l.pauseBefore} onChange={set('pauseBefore')} max={5} step={0.05} show={(x) => `${x.toFixed(2)} s`} /><Range label="Pause after" value={l.pauseAfter} onChange={set('pauseAfter')} max={5} step={0.05} show={(x) => `${x.toFixed(2)} s`} /></div></div>}
            </div>
          </li>
        );
      })}
      {!fixed && <li><Btn disabled={locked} onClick={() => onChange([...lines, newLine({ speaker: lines.at(-1)?.speaker })])}><Plus size={15} />Add a line</Btn></li>}
    </ol>
  );
}
function VoiceIn({ l, model, onChange, n, disabled }) {
  const { data: voices = [] } = useVoices();
  if (model?.voices) return <Select aria-label={`Voice of line ${n}`} disabled={disabled} value={l.voice || model.voices[0]} onChange={(voice) => onChange({ voice })} options={model.voices} />;
  return <Select aria-label={`Voice of line ${n}`} disabled={disabled} value={l.profile ?? ''} onChange={(profile) => onChange({ profile: profile || undefined })} options={[['', 'Narrator voice'], ...voices.filter((v) => v.playable).map((v) => [v._id, v.name])]} />;
}

/** Edits that are kept until they are saved, and start again when the job itself changed. */
export function useLines(job) {
  const [edit, setEdit] = useState(null); const stamp = job && `${job._id} ${job.updatedAt} ${job.open}`; const seen = useRef(stamp);
  const base = useMemo(() => (job ? job.lines.map((l) => ({ ...l, key: l._id, number: job.scenes?.find((s) => s.scene === l.scene)?.number })) : []), [job]);
  useEffect(() => { if (seen.current !== stamp && !job?.open) setEdit(null); seen.current = stamp; }, [stamp, job?.open]);
  return [edit ?? base, setEdit, !!edit];
}
export const post = (path, body) => api(`${VS}${path}`, { method: 'POST', body });
export { Badge };
