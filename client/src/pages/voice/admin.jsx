/** Dashboard, Model Manager, Generation History and Voice Settings. */
import { useState } from 'react';
import { AudioLines, Clapperboard, Drama, FileText, MessagesSquare, Mic } from 'lucide-react';
import { Link } from 'react-router';
import { useAct, useGet, when } from '../../api.js';
import { Badge, Banner, Bar, Btn, Confirm, Empty, Field, Input, Load, Select, Text } from '../../ui.jsx';
import { Progress, Range, Sound, State, VS, jobSound, secs, useModels, useOptions, useVoices } from './parts.jsx';

const HOME = { speech: 'speech', dialogue: 'dialogue', video: 'script' };
const link = (j) => (j.kind === 'profile' ? `${VS}/voices` : `${VS}/${HOME[j.kind] ?? 'speech'}?job=${j._id}`);
const DO = [['speech', 'Speak a text', 'One voice', FileText], ['feelings', 'Try feelings', 'The same line, six ways', Drama], ['clone', 'Copy a voice', 'From a short recording', Mic], ['dialogue', 'Make a dialogue', 'Several speakers', MessagesSquare], ['script', 'Give a video voices', 'Scene by scene', Clapperboard]];

export function Dashboard() {
  const q = useGet(VS, { refetchInterval: 3000 }); const o = useOptions();
  return <Load q={q}>{(d) => { const vox = d.health.models.find((m) => m.id === 'voxcpm2'); const g = d.health.gpu; const live = d.jobs.filter((j) => j.open); return (
    <div className="stack">
      {vox?.state === 'missing' && <Banner tone="warn" title="Install the voice model to begin" sub="VoxCPM2 speaks Hindi and English with feeling and can copy a voice. It works on this computer, without a paid service."><Btn kind="primary" to={`${VS}/models`}>Open the Model Manager</Btn></Banner>}
      {d.health.hold && <Banner tone="warn" title="Speaking is paused" sub={`${d.health.hold}. It continues by itself.`} />}
      <div className="grid vs-do">{DO.map(([to, a, b, I]) => <Link className="card quick" key={to} to={`${VS}/${to}`}><span className="icon-box"><I size={15} /></span><h3>{a}</h3><small>{b}</small></Link>)}</div>
      <div className="grid stats" style={{ '--n': 4 }}>
        <Link className="card stat" to={`${VS}/voices`}><span className="muted">Voices</span><strong>{d.voices}</strong><small>saved</small></Link>
        <Link className="card stat" to={`${VS}/characters`}><span className="muted">Characters</span><strong>{d.cast} of {d.characters}</strong><small>have their own voice</small></Link>
        <Link className="card stat" to={`${VS}/models`}><span className="muted">Graphics memory</span><strong>{g ? `${(g.totalGb - g.freeGb).toFixed(1)} GB` : '–'}</strong><small>{g ? `of ${g.totalGb.toFixed(1)} GB${g.holder ? `, used by ${g.holder}` : ''}` : 'No graphics card found'}</small></Link>
        <Link className="card stat" to={`${VS}/history`}><span className="muted">Waiting</span><strong>{d.health.waiting}</strong><small>{live.length > d.health.waiting ? 'one is being spoken' : 'recordings'}</small></Link>
      </div>
      <section className="card stack tight"><div className="row between"><h2>Latest</h2><Btn kind="link" to={`${VS}/history`}>All recordings</Btn></div>{d.jobs.length ? <div className="list last">{d.jobs.map((j) => <Link className="row" key={j._id} to={link(j)}><Text title={j.title} sub={j.open ? j.note || 'It starts in a moment' : j.error || `${j.total} ${j.total === 1 ? 'line' : 'lines'}${j.output?.sec ? ` · ${secs(j.output.sec)}` : ''} · ${when(j.createdAt)}`} />{j.open && j.total > 1 && <span style={{ width: 90 }}><Bar v={(j.done / j.total) * 100} label="Lines spoken" /></span>}<State s={j.state} /></Link>)}</div> : <p className="muted">Nothing yet. Choose something above to begin.</p>}</section>
      {d.totals.length > 0 && <section className="card stack tight"><Text title="The last 30 days" sub={`${d.failures} failed${d.waitSec != null ? ` · ${secs(d.waitSec)} in the queue on average` : ''}`} /><div className="scroll"><table className="table"><thead><tr><th>Model</th><th className="n">Lines</th><th className="n">Sound</th><th className="n">Work per second of sound</th><th className="n">Graphics memory</th><th className="n">Memory</th><th className="n">Loading</th></tr></thead><tbody>{d.totals.map((t) => <tr key={t.model}><td>{t.model}</td><td className="n">{t.lines}</td><td className="n">{secs(t.sec)}</td><td className="n">{t.rtf ? `${t.rtf.toFixed(2)} s` : '–'}</td><td className="n">{t.vramGb ? `${t.vramGb} GB` : '–'}</td><td className="n">{t.ramGb ? `${t.ramGb} GB` : '–'}</td><td className="n">{t.loadSec ? secs(t.loadSec) : '–'}</td></tr>)}</tbody></table></div></section>}
      <details className="card"><summary>Who does what</summary><dl className="facts vs-agents">{o.agents.map((a) => <div key={a.id}><dt>{a.name}{a.ai && <small> · may ask the AI</small>}</dt><dd>{a.task}</dd></div>)}</dl></details>
    </div>
  ); }}</Load>;
}

const HEALTH = { missing: ['Not installed', 'wait'], installing: ['Installing', 'work'], ready: ['Ready', 'ok'], loaded: ['In graphics memory', 'ok'], busy: ['Speaking', 'work'], error: ['Needs attention', 'bad'] };
export function Models() {
  const q = useModels(); const { data: s } = useGet(`${VS}/settings`); const [act, busy] = useAct(); const [ask, setAsk] = useState(null); const yes = (x) => (x ? 'Yes' : 'No');
  return <Load q={q}>{(list) => (
    <div className="stack">
      <div className="split">{list.map((m) => { const [name, tone] = HEALTH[m.health.state] ?? HEALTH.ready; const missing = ['missing', 'installing'].includes(m.health.state); return (
        <section className="card stack tight" key={m.id} style={{ alignContent: 'start' }}>
          <div className="row"><Text title={m.name} sub={`${m.maker} · version ${m.version}`} /><span className="badge" style={{ '--t': `var(--${tone})` }}>{name}</span></div>
          <dl className="facts" style={{ gridTemplateColumns: '130px minmax(0, 1fr)' }}><dt>Works on</dt><dd>{m.device === 'gpu' ? `The graphics card, about ${m.vramGb} GB` : 'The processor'}</dd><dt>Languages</dt><dd>{m.languages.join(' and ')}{m.more && <details><summary className="sm">and 28 more</summary><span className="sm muted">{m.more}</span></details>}</dd><dt>Copies a voice</dt><dd>{yes(m.clone)}</dd><dt>Feelings and styles</dt><dd>{yes(m.emotions)}</dd><dt>Licence</dt><dd>{m.licence}{m.commercial && ', videos that earn money are allowed'}</dd><dt>Download</dt><dd>{m.downloadGb} GB</dd></dl>
          <ul className="sm muted vs-limits">{m.limits.map((x) => <li key={x}>{x}</li>)}</ul>
          {m.install.running && <div className="stack tight" role="status"><p className="sm">{m.install.step}</p><Bar v={m.install.pct} label="Installation" /></div>}
          {(m.health.error || m.install.error) && <p className="sm warn" role="alert">{m.install.error || m.health.error}</p>}
          <div className="row wrap">
            {missing && !m.install.running && <Btn kind="primary" disabled={busy} onClick={() => setAsk(m)}>{m.install.error ? 'Continue' : 'Install'}</Btn>}{m.install.running && <Btn onClick={() => act(`${VS}/models/${m.id}/install/cancel`)}>Stop</Btn>}
            {!missing && (s?.model === m.id ? <Badge s="ready">Used by default</Badge> : <Btn disabled={busy} onClick={() => act(`${VS}/settings`, { method: 'PATCH', body: { model: m.id } }, `${m.name} is now the default`)}>Use by default</Btn>)}
            {m.health.state === 'loaded' && m.usage.running && <Btn disabled={busy} onClick={() => act(`${VS}/models/${m.id}/unload`, {}, 'The graphics memory is free')}>Free the graphics memory</Btn>}<a className="btn link" href={m.source} target="_blank" rel="noreferrer">Model page</a>
          </div>
        </section>
      ); })}</div>
      {ask && <Confirm title={`Install ${ask.name}?`} text={ask.id === 'voxcpm2' ? 'This downloads about 8 GB: the model (5 GB, into server/.data/voice-models) and a private Python with PyTorch (into .tools/voice). It needs about 15 GB of disk space, and a slow connection may need hours. You can stop and continue later.' : `This downloads about ${Math.round(ask.downloadGb * 1000)} MB into server/.data/voices.`} yes="Download and install" busy={busy} onClose={() => setAsk(null)} onYes={async () => { await act(`${VS}/models/${ask.id}/install`, { body: { confirm: true } }); setAsk(null); }} />}
    </div>
  )}</Load>;
}

export function History() {
  const [f, setF] = useState({ kind: '', state: '', q: '' }); const q = useGet(`${VS}/jobs?${new URLSearchParams(f)}`, { refetchInterval: (x) => (x.state.data?.some((j) => j.open) ? 2000 : false) }); const [act, busy] = useAct(); const [gone, setGone] = useState(null); const set = (k) => (v) => setF((o) => ({ ...o, [k]: v }));
  return (
    <div className="stack">
      <section className="card row wrap"><div className="grow"><Input aria-label="Search recordings" value={f.q} onChange={set('q')} placeholder="Search words or titles" /></div><Select className="btn" aria-label="Kind" value={f.kind} onChange={set('kind')} options={[['', 'Every kind'], ['speech', 'Texts'], ['dialogue', 'Dialogues'], ['video', 'Videos']]} /><Select className="btn" aria-label="State" value={f.state} onChange={set('state')} options={[['', 'Every state'], ['open', 'Working or waiting'], ['completed', 'Ready'], ['failed', 'Failed'], ['cancelled', 'Stopped']]} /></section>
      <Load q={q}>{(list) => (list.length ? list.map((j) => (
        <section className="card stack tight" key={j._id}>
          <div className="row wrap"><Text title={<Link className="lnk" to={link(j)}>{j.title}</Link>} sub={`${j.video ? `${j.video.title} · ` : ''}${j.speakers.slice(0, 4).join(', ')} · ${when(j.createdAt, true)}`} /><State s={j.state} />{j.output?.sec && <span className="mono sm muted">{secs(j.output.sec)}</span>}</div>
          {j.state !== 'completed' && <Progress job={j} />}
          {j.output?.file && !j.open && <Sound {...jobSound(j)} version={j.output.file} small />}
          <div className="row wrap" style={{ gap: 6 }}><Btn to={link(j)}>Open</Btn>{j.output?.file && <Btn to={`${VS}/editor/${j._id}`}>Edit the sound</Btn>}{!j.open && <Btn kind="link" onClick={() => setGone(j)}>Delete</Btn>}</div>
        </section>
      )) : <Empty icon={AudioLines} title="No recordings here" sub={f.q || f.kind || f.state ? 'Nothing fits these filters.' : 'Everything you make is kept here, with its settings.'} />)}</Load>
      {gone && <Confirm title="Delete this recording?" text={`“${gone.title}” and its sound files are deleted. ${gone.kind === 'video' ? 'Voices that are already in the video stay there.' : 'This cannot be undone.'}`} yes="Delete recording" busy={busy} onClose={() => setGone(null)} onYes={async () => { await act(`${VS}/jobs/${gone._id}`, { method: 'DELETE' }, 'Recording deleted'); setGone(null); }} />}
    </div>
  );
}

export function Settings() {
  const q = useGet(`${VS}/settings`); const { data: voices = [] } = useVoices(); const { data: models = [] } = useModels();
  return <Load q={q}>{(s) => <Form key={JSON.stringify(s)} s={s} voices={voices} models={models} />}</Load>;
}
function Form({ s, voices, models }) {
  const [v, setV] = useState(s); const [act, busy] = useAct(); const set = (k) => (x) => setV((o) => ({ ...o, [k]: x })); const dirty = JSON.stringify(v) !== JSON.stringify(s);
  return (
    <section className="card stack">
      <div className="grid" style={{ '--n': 2 }}>
        <Field label="Model" hint="Every page starts with this one."><Select value={v.model} onChange={set('model')} options={models.map((m) => [m.id, m.name])} /></Field>
        <Field label="Narrator" hint="Reads every line without a voice of its own."><Select value={v.narrator ?? ''} onChange={(x) => set('narrator')(x || null)} options={[['', 'Storyteller, made when needed'], ...voices.filter((x) => x.playable).map((x) => [x._id, x.name])]} /></Field>
        <Range label="Care" value={v.steps} onChange={set('steps')} min={4} max={30} show={(x) => `${x} steps`} hint="More steps take longer and can sound a little cleaner. 10 is what the makers suggest." />
        <Range label="Pause between lines" value={v.pause} onChange={set('pause')} max={3} step={0.05} show={(x) => `${x.toFixed(2)} s`} />
        <Range label="Keep the model in graphics memory" value={v.idleMin} onChange={set('idleMin')} max={30} show={(x) => (x ? `${x} min` : 'Not at all')} hint="After the last line. It leaves earlier when pictures, 3D or video clips need the card." />
        <label className="row" style={{ cursor: 'pointer' }}><input type="checkbox" checked={v.useAi} onChange={(e) => set('useAi')(e.target.checked)} style={{ width: 16, height: 16, accentColor: 'var(--accent)' }} /><Text title="Let the AI direct scripts" sub="It chooses speakers, feelings and pauses. Uses your AI plan." /></label>
        <label className="row" style={{ cursor: 'pointer' }}><input type="checkbox" checked={v.forNew !== false} onChange={(e) => set('forNew')(e.target.checked)} style={{ width: 16, height: 16, accentColor: 'var(--accent)' }} /><Text title="Use these voices for new videos and films" sub="You can still choose for each one. Those you already have do not change." /></label>
      </div>
      <div><Btn kind="primary" disabled={!dirty || busy} onClick={() => act(`${VS}/settings`, { method: 'PATCH', body: v }, 'Settings saved')}>Save</Btn></div>
      <p className="muted sm">Pronunciations are shared with the studio voices. Change them under <Link className="lnk" to="/network">Network</Link>.</p>
    </section>
  );
}
