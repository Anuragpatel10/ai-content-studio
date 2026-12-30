/** Multi-Speaker Dialogue, Script to Voice and the Scene Audio Manager: many lines at a time. */
import { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { Clapperboard } from 'lucide-react';
import { api, useAct, useGet } from '../../api.js';
import { Area, Btn, Empty, Field, Input, Load, Select, Text, Thumb, toast } from '../../ui.jsx';
import { Lines, NeedsModel, Progress, Sound, State, TextFile, VS, forServer, jobSound, newLine, secs, useJob, useLines, useModel, withKeys } from './parts.jsx';
import { Result } from './speak.jsx';

const Notes = ({ notes, unknown }) => (notes?.length || unknown?.length ? <div className="note" role="status">{notes?.map((n) => <p key={n}>{n}.</p>)}{unknown?.length > 0 && <p>Choose a voice below, or <Btn kind="link" className="inline" to={`${VS}/characters`}>give the character one</Btn> for good.</p>}</div> : null);
const ModelIn = ({ m }) => <Field label="Model"><Select value={m.model?.id ?? ''} onChange={m.choose} options={m.models.map((x) => [x.id, `${x.name}${x.device === 'cpu' ? ', on the processor' : ''}`])} /></Field>;
const useChosen = () => { const [id, choose] = useState(''); return { ...useModel(id), choose }; };

/** A job with its lines, which can be changed and spoken again one by one. */
export function JobLines({ job, m, children }) {
  const [lines, setLines, dirty] = useLines(job); const [act, busy] = useAct(); const model = m.models.find((x) => x.id === job.model);
  return (
    <>
      <Result job={job}>{children}</Result>
      <Lines lines={lines} onChange={setLines} model={model} job={job} />
      {dirty && <section className="card save sticky keep"><div className="grow" role="status"><h3>Not saved yet</h3><p className="muted sm">Only changed lines are spoken again.</p></div><Btn onClick={() => setLines(null)}>Undo</Btn><Btn kind="primary" disabled={busy || job.open || lines.some((l) => !l.text.trim())} onClick={() => act(`${VS}/jobs/${job._id}`, { method: 'PATCH', body: { lines: forServer(lines) } })}>Save and speak</Btn></section>}
    </>
  );
}

const EXAMPLE = 'Narrator: रात बहुत अंधेरी थी।\nMohan (scared): कौन है वहाँ?\nMeera: डरो मत, मैं हूँ!';
export function Dialogue() {
  const [params, setParams] = useSearchParams(); const { data: job } = useJob(params.get('job')); const m = useChosen(); const [act, busy] = useAct();
  const [script, setScript] = useState(''); const [lines, setLines] = useState([]); const [found, setFound] = useState(null); const [title, setTitle] = useState('');
  const read = async () => { const r = await act(`${VS}/analyse`, { body: { script, ai: false } }); if (r) { setLines(withKeys(r.lines)); setFound(r); } };
  const make = async () => { const j = await act(`${VS}/dialogue`, { body: { title, model: m.model?.id, lines: forServer(lines) } }); if (j) { setParams({ job: j._id }, { replace: true }); setLines([]); setFound(null); setScript(''); } };
  if (job) return <div className="stack"><div><Btn onClick={() => setParams({}, { replace: true })}>New dialogue</Btn></div><JobLines job={job} m={m} /></div>;
  return (
    <div className="stack">
      <NeedsModel model={m.model} known={m.known} />
      <section className="card stack tight">
        <Field label="Dialogue" hint="One line for each speaker, as “Name: words”. A feeling can stand in brackets after the name."><Area rows={5} value={script} onChange={setScript} maxLength={60000} placeholder={EXAMPLE} className="input vs-text" /></Field>
        <div className="row wrap"><Btn kind="primary" disabled={!script.trim() || busy} onClick={read}>Find the lines</Btn><TextFile onText={setScript} />{!script && <Btn kind="link" onClick={() => setScript(EXAMPLE)}>Use the example</Btn>}{!lines.length && <Btn kind="link" onClick={() => setLines([newLine(), newLine({ speaker: 'Second speaker' })])}>Start with empty lines</Btn>}</div>
      </section>
      {found && <Notes notes={found.notes} unknown={found.unknown} />}
      {lines.length > 0 && <>
        <section className="card row wrap"><div className="grow"><Field label="Title"><Input value={title} onChange={setTitle} maxLength={160} placeholder="Night in the village" /></Field></div><ModelIn m={m} /><Btn kind="primary" disabled={busy || !m.works || lines.some((l) => !l.text.trim())} onClick={make}>Speak {lines.length} {lines.length === 1 ? 'line' : 'lines'}</Btn></section>
        <Lines lines={lines} onChange={setLines} model={m.model} />
      </>}
    </div>
  );
}

/** Wait for the AI, which can take a minute. */
function useAnalysis() {
  const [busy, setBusy] = useState(false);
  const ask = async (path, body) => { setBusy(true); try { return await api(`${VS}${path}`, { method: 'POST', body }); } catch (e) { toast(e.message, true); return null; } finally { setBusy(false); } };
  return [ask, busy];
}
const AiChoice = ({ ai, setAi }) => <label className="row" style={{ cursor: 'pointer' }}><input type="checkbox" checked={ai} onChange={(e) => setAi(e.target.checked)} style={{ width: 16, height: 16, accentColor: 'var(--accent)' }} /><Text title="Let the AI direct" sub="It finds the speakers in a story and chooses feelings and pauses. This uses your AI plan. Without it, simple rules do that." /></label>;

export function Script() {
  const [params, setParams] = useSearchParams(); const { data: job } = useJob(params.get('job')); const m = useChosen(); const [act, busy] = useAct(); const [ask, asking] = useAnalysis();
  const { data: videos } = useGet('/videos'); const { data: s } = useGet(`${VS}/settings`);
  const [from, setFrom] = useState(params.get('video') ? 'video' : 'text'); const [script, setScript] = useState(''); const [video, setVideo] = useState(params.get('video') ?? ''); const [aiPick, setAi] = useState(null); const ai = aiPick ?? s?.useAi ?? true;
  const { data: v } = useGet(from === 'video' && video ? `/videos/${video}` : null); const [off, setOff] = useState([]); const [send, setSend] = useState(true);
  const [lines, setLines] = useState([]); const [found, setFound] = useState(null);
  const spoken = (v?.scenes ?? []).map((x, i) => ({ ...x, n: i + 1 })).filter((x) => x.narration.trim()); const picked = spoken.filter((x) => !off.includes(x._id));
  const read = async () => { const r = from === 'video' ? await ask(`/videos/${video}/lines`, { ai, scenes: picked.map((x) => x._id) }) : await ask('/analyse', { script, ai }); if (r) { setLines(withKeys(r.lines)); setFound(r); } };
  const make = async () => { const body = { model: m.model?.id, lines: forServer(lines) }; const j = await act(from === 'video' ? `${VS}/videos/${video}/voices` : `${VS}/dialogue`, { body: from === 'video' ? { ...body, send } : body }); if (j) { setParams({ job: j._id }, { replace: true }); setLines([]); setFound(null); } };
  if (job) return <div className="stack"><div className="row wrap"><Btn onClick={() => setParams({}, { replace: true })}>Another script</Btn>{job.kind === 'video' && <Btn to={`${VS}/scenes?video=${job.video}`}>Scenes of this video</Btn>}</div><JobLines job={job} m={m}>{job.kind === 'video' && <Send job={job} />}</JobLines></div>;
  return (
    <div className="stack">
      <NeedsModel model={m.model} known={m.known} />
      <section className="card stack tight">
        <div className="vs-opts two">{[['text', 'A script or story', 'Paste it or open a file'], ['video', 'One of my videos', 'All scenes, or only some']].map(([k, a, b]) => <button type="button" key={k} className={`opt ${from === k ? 'on' : ''}`} aria-pressed={from === k} onClick={() => { setFrom(k); setLines([]); setFound(null); }}><span className="grow">{a}<small className="muted">{b}</small></span></button>)}</div>
        {from === 'text' ? <><Field label="Script"><Area rows={8} value={script} onChange={setScript} maxLength={60000} className="input vs-text" placeholder="एक समय की बात है… or “Name: words”" /></Field><div><TextFile onText={setScript} /></div></> : <>
          <Field label="Video"><Select value={video} onChange={(x) => { setVideo(x); setOff([]); setLines([]); }} options={[['', 'Choose a video'], ...(videos?.items ?? []).map((x) => [x._id, x.title])]} /></Field>
          {v && !spoken.length && <p className="muted">This video has no words yet. Write its script first.</p>}
          {spoken.length > 0 && <fieldset className="vs-scenes"><legend className="sm muted">Scenes · {picked.length} of {spoken.length} <Btn kind="link" className="inline" onClick={() => setOff(picked.length ? spoken.map((x) => x._id) : [])}>{picked.length ? 'None' : 'All'}</Btn></legend>{spoken.map((x) => <label key={x._id} className="row"><input type="checkbox" checked={!off.includes(x._id)} onChange={() => setOff((l) => (l.includes(x._id) ? l.filter((y) => y !== x._id) : [...l, x._id]))} /><span className="trunc">{x.n}. {x.narration}</span></label>)}</fieldset>}
          {v?.job && <p className="sm warn">The studio is working on this video. Its voices can be put in when that ends.</p>}
        </>}
        <AiChoice ai={ai} setAi={setAi} />
        <div className="row wrap"><Btn kind="primary" disabled={asking || (from === 'text' ? !script.trim() : !picked.length)} onClick={read}>{asking ? 'Reading the script…' : 'Prepare the lines'}</Btn>{asking && ai && <span className="muted sm" role="status">The AI needs up to a minute or two.</span>}</div>
      </section>
      {found && <Notes notes={found.notes} unknown={found.unknown} />}
      {lines.length > 0 && <>
        <section className="card row wrap"><Text title={`${lines.length} lines`} sub="Check the speakers, voices and feelings. You can change everything." />
          {from === 'video' && <label className="row sm"><input type="checkbox" checked={send} onChange={(e) => setSend(e.target.checked)} />Put them in the video when ready</label>}<ModelIn m={m} /><Btn kind="primary" disabled={busy || !m.works || lines.some((l) => !l.text.trim())} onClick={make}>Speak all lines</Btn></section>
        <Lines lines={lines} onChange={setLines} model={m.model} fixed={from === 'video'} />
      </>}
    </div>
  );
}

function Send({ job, scene, children = 'Put them in the video' }) {
  const [act, busy] = useAct(); const ready = job.scenes.filter((s) => s.file && (!scene || s.scene === scene)); const todo = ready.filter((s) => !s.sent);
  if (!ready.length || job.open) return null;
  return <Btn kind={todo.length ? 'primary' : ''} disabled={busy || !todo.length} onClick={async () => { const r = await act(`${VS}/jobs/${job._id}/send`, { body: scene ? { scenes: [scene] } : {} }); if (r) toast(r.note); }}>{todo.length ? children : 'In the video'}</Btn>;
}

export function Scenes() {
  const [params, setParams] = useSearchParams(); const id = params.get('video') ?? ''; const [act, busy] = useAct(); const go = useNavigate();
  const { data: videos } = useGet('/videos'); const q = useGet(id ? `/videos/${id}` : null); const { data: jobs = [] } = useGet(id ? `${VS}/jobs?kind=video&limit=200` : null, { refetchInterval: (x) => (x.state.data?.some((j) => j.open) ? 1500 : false) });
  const mine = jobs.filter((j) => j.video?._id === id); const active = mine.find((j) => j.open);
  const drop = (v, s) => act(`/videos/${id}`, { method: 'PATCH', body: { scenes: v.scenes.map((x) => (x._id === s._id ? { ...x, take: '', takeText: '' } : x)) } }, 'The scene uses its studio voice again');
  return (
    <div className="stack">
      <section className="card"><Field label="Video"><Select value={id} onChange={(x) => setParams(x ? { video: x } : {}, { replace: true })} options={[['', 'Choose a video'], ...(videos?.items ?? []).map((x) => [x._id, x.title])]} /></Field></section>
      {!id && <Empty icon={Clapperboard} title="Voices scene by scene" sub="Choose a video to see which voice each scene has, listen to it, and replace it." />}
      {id && <Load q={q}>{(v) => (
        <>
          {active && <section className="card"><Progress job={active} /></section>}
          <div className="row wrap"><Btn kind="primary" onClick={() => go(`${VS}/script?video=${id}`)}>Record scenes</Btn><Btn to={`/videos/${id}/script`}>Open the video</Btn>{v.changed && <span className="sm warn">The video file is older than these voices. Produce the video again to hear them in it.</span>}</div>
          {v.job && <p className="note">The studio is making this video, so its voices cannot change now.</p>}
          <ol className="stack tight">{v.scenes.map((s, i) => {
            const own = s.take && s.takeText?.trim() === s.narration.trim(); const made = mine.flatMap((j) => j.scenes.filter((x) => x.scene === s._id && x.file).map((x) => ({ ...x, job: j }))).slice(0, 4);
            return (
              <li key={s._id} className="card stack tight">
                <div className="row wrap vs-scene"><Thumb art={s.art} label={s.title || String(i + 1)} /><Text title={`Scene ${i + 1} · ${s.speaker}`} sub={s.narration || 'No words'} /><span className="sm">{!s.narration.trim() ? '' : own ? <span className="badge" style={{ '--t': 'var(--ok)' }}>AI Voice Studio</span> : <span className="badge" style={{ '--t': 'var(--wait)' }}>Studio voice {s.voice}</span>}</span>{own && <Btn kind="link" disabled={busy || !!v.job} onClick={() => drop(v, s)}>Use {s.voice} again</Btn>}</div>
                {s.take && !own && s.narration.trim() && <p className="sm warn">The words changed after this scene was recorded, so its studio voice is used. Record it again.</p>}
                {made.map((x) => <div className="row wrap" key={x.job._id}><div className="grow"><Sound {...jobSound(x.job, `?scene=${s._id}`)} version={x.file} label={`Play the recording of scene ${i + 1}`} small /></div><span className="mono sm muted">{secs(x.sec)}</span>{s.take === x.file && own ? <State s="completed" /> : x.text === s.narration ? <Btn disabled={busy || !!v.job} onClick={async () => { const r = await act(`${VS}/jobs/${x.job._id}/send`, { body: { scenes: [s._id] } }); if (r) toast(r.note); }}>Use this one</Btn> : <span className="sm muted">Other words</span>}</div>)}
              </li>
            );
          })}</ol>
        </>
      )}</Load>}
    </div>
  );
}
