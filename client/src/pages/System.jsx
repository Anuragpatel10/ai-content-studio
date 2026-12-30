import { useState } from 'react';
import { Navigate, useParams } from 'react-router';
import { Check, Cpu, Download, Trash2, TriangleAlert } from 'lucide-react';
import { num, useAct, useGet, when } from '../api.js';
import AiSettings from './AiSettings.jsx';
import { Badge, Banner, Bar, Btn, Confirm, Field, Input, Load, Page, Select, Tabs, Text, Thumb, useForm } from '../ui.jsx';

const TABS = { overview: 'Overview', engines: 'Engines', ai: 'AI', protection: 'Protection', storage: 'Storage & backups' };
const gb = (n) => (n >= 100 ? Math.round(n) : n.toFixed(1));
const size = (b) => (b > 1e9 ? `${(b / 1e9).toFixed(1)} GB` : b > 1e6 ? `${(b / 1e6).toFixed(1)} MB` : `${Math.ceil(b / 1e3)} KB`);
const count = (n, w) => `${num(n)} ${w}${n === 1 ? '' : 's'}`;
const driveOf = (s) => (s.disk?.drive ? `drive ${s.disk.drive}` : 'this disk');

/** What is wrong with an AI, or undefined. */
const aiNote = (w) => ({ signin: w.login, missing: `Install ${w.name}, or set ${w.env} in server/.env`, unknown: 'The sign-in could not be checked' }[w.state]);
const AI_STATE = { signin: 'Sign in needed', missing: 'Not installed', unknown: 'Not checked' };
/** Everything that has to be right before a video can be made: [name, what is true now, is it right, where to change it, button text]. */
function checks(s) {
  const p = s.protection;
  const vo = s.voice;
  const ai = (name, w) => [name, aiNote(w) ? `${w.name}: ${aiNote(w)}` : `${w.name} is ready`, !aiNote(w), '/system/ai', 'AI settings'];
  return [
    ...(s.writer.id === s.artist.id ? [ai('AI for scripts and pictures', s.writer)] : [ai('AI for scripts', s.writer), ai('AI for pictures', s.artist)]),
    ['Voices', { ready: 'On this computer', missing: 'Download by themselves on first use', downloading: `Downloading, ${vo.pct}%`, error: vo.error }[vo.state] ?? 'Silent recordings for tests', vo.state !== 'error', '/system/engines', 'Engines'],
    ['Video encoder', s.renderer?.state === 'missing' ? 'Missing. Run “npm install” in the project folder' : 'Ready', s.renderer?.state !== 'missing', '/system/engines', 'Engines'],
    ...(s.gpu?.temp ? [['Heat', `${s.gpu.temp}°C now, pauses at ${p.gpuLimit}°C`, s.gpu.temp < p.gpuLimit, '/system/protection', 'Limits']] : []),
    ...(s.disk ? [['Disk space', `${gb(s.disk.freeGb)} GB free on ${driveOf(s)}, pauses below ${p.minDiskGb} GB`, s.disk.freeGb >= p.minDiskGb, '/system/protection', 'Limits']] : []),
    ['Power', s.onBattery ? (p.pauseOnBattery ? 'On battery. Plug the computer in to go on' : 'On battery, allowed in your limits') : 'Plugged in', !(s.onBattery && p.pauseOnBattery), '/system/protection', 'Limits'],
  ];
}

function State({ s, tab }) {
  const bad = checks(s).filter(([, , ok]) => !ok);
  if (!bad.length) return tab === 'overview' ? <Banner title="Ready to make videos" sub={s.job ? 'One video is being made now.' : s.waiting ? `${count(s.waiting, 'video')} in the queue.` : 'Nothing is being made right now.'}>{!s.job && !s.waiting && <Btn to="/videos/new">New video</Btn>}</Banner> : null;
  const limits = '/system/protection';
  // A pause ends by itself. Other problems need the user, so they are not promised to.
  const [name, sub, , to, label] = (s.hold && bad.find((x) => x[3] === limits)) || bad[0];
  const more = bad.length > 1 ? ` ${count(bad.length - 1, 'more problem')} ${tab === 'overview' ? 'below' : 'under Overview'}.` : '';
  return <Banner tone="warn" icon={TriangleAlert} title={s.hold ? 'Videos are paused' : 'Something needs your attention'} sub={`${s.hold ? `${s.hold}. Work goes on by itself when this is over.` : `${name}: ${sub}.`}${more}`}>{to !== `/system/${tab}` && <Btn to={to}>{label}</Btn>}</Banner>;
}

function Overview({ s }) {
  const g = s.gpu;
  const lim = s.protection.gpuLimit;
  const cards = [
    ['Graphics card', g?.pct, g ? g.name.replace(/^NVIDIA (GeForce )?| Laptop GPU$/g, '') : 'No NVIDIA card found'], ['Card memory', g?.memPct, g ? `${gb(g.usedGb)} of ${gb(g.totalGb)} GB` : '—'],
    ['Processor', s.cpu.pct, `${s.cpu.cores} cores`], ['Memory', s.memory?.pct, s.memory && `${gb(s.memory.usedGb)} of ${gb(s.memory.totalGb)} GB`],
    [s.disk?.drive ? `Disk ${s.disk.drive}` : 'Disk', s.disk?.pct, s.disk && `${gb(s.disk.freeGb)} GB free`],
  ];
  return (
    <>
      <div className="grid close two-up stats" style={{ '--n': 5 }}>{cards.map(([k, v, sub]) => <div className="card stat" style={{ padding: 12 }} key={k}><p className="eyebrow sec">{k}</p><strong style={{ fontSize: 22 }}>{v == null ? '—' : `${v}%`}</strong><Bar v={v ?? 0} c={v >= 90 ? 'warn' : 'sky'} label={k} /><small style={{ display: 'block', marginTop: 7 }}>{sub}</small></div>)}</div>
      <div className="split collapse">
        <section className="card"><h2 style={{ marginBottom: 10 }}>What a video needs</h2>
          <div className="list last">{checks(s).map(([name, sub, ok, to, label]) => <div className="row" key={name}>{ok ? <Check size={17} color="var(--ok)" aria-label="Right" /> : <TriangleAlert size={17} color="var(--warn)" aria-label="Problem" />}<Text title={name} sub={sub} />{!ok && <Btn to={to}>{label}</Btn>}</div>)}</div>
        </section>
        <div className="stack">
          <section className="card stack tight"><h2>Being made now</h2>
            {s.job ? <><div className="row"><Thumb art={s.job.video.art} label={s.job.video.title} size={96} /><Text title={s.job.video.title} sub={s.job.hold ? `Paused · ${s.job.hold}` : [{ Voice: 'Recording the voices', Visuals: 'Drawing the pictures', Render: 'Putting the video together' }[s.job.phase], s.job.scene && `scene ${s.job.scene} of ${s.job.scenes}`].filter(Boolean).join(' · ')} /><span className="mono">{s.job.pct}%</span></div><Bar v={s.job.pct} /></> : <p className="muted">Nothing.</p>}
            {s.waiting > 0 && <p className="muted sm">{count(s.waiting, 'more video')} waiting.</p>}
            {(s.job || s.waiting > 0) && <div className="row wrap">{s.job && <Btn to={`/videos/${s.job.video._id}/producing`}>Open</Btn>}<Btn kind="link" to="/overnight">See the queue</Btn></div>}
          </section>
          {g?.temp && <section className="card stack tight"><div className="row between"><h2>Heat of the graphics card</h2><span className="muted sm">Pauses at {lim}°C</span></div>
            <div className="heat">
              <div className="bars" style={{ '--h': '104px' }} role="img" aria-label={`Recent temperatures: ${s.heat.join(', ')} degrees. Work pauses at ${lim} degrees.`}>{s.heat.map((t, i) => <div key={i} className={i === s.heat.length - 1 ? 'max' : ''} title={`${t}°C`} style={{ maxWidth: 60 }}><i style={{ height: `${Math.min(100, (t / lim) * 100)}%` }} /></div>)}</div></div>
            <p className="muted sm">{g.temp}°C now. The highest in the last {Math.max(2, Math.round(s.heat.length * 1.25))} minutes was {Math.max(g.temp, ...s.heat)}°C.</p></section>}
        </div>
      </div>
    </>
  );
}

function Engines({ s }) {
  const j = s.job;
  const w = s.writer;
  const vo = s.voice;
  const t = s.timing;
  const r = s.renderer ?? {};
  const [act, busy] = useAct();
  const a = s.artist;
  const progress = j?.scene ? ` · ${j.scene} of ${j.scenes}` : '';
  const row = (name, sub, phase, state, label, extra) => {
    const on = !!phase && j?.phase === phase;
    return <div className="row wrap eng" key={name}><Cpu size={17} color="var(--sky)" style={{ marginRight: 2 }} /><Text title={name} sub={on ? `${sub}${progress}` : sub} />{extra}<Badge s={on ? 'working' : state}>{on ? undefined : label}</Badge></div>;
  };
  return (
    <section className="card"><h2 style={{ marginBottom: 10 }}>What makes your videos</h2>
      <p className="note" style={{ marginBottom: 12 }}>Scripts and pictures are made with your own AI sign-in, so they count towards your usage limits there. Voices, captions and the video file are made on this computer.</p>
      <div className="list">
        {row('Script writer', aiNote(w) ?? `${w.name} · ${w.model}`, '', w.state === 'ready' ? 'ready' : 'review', AI_STATE[w.state], <Btn kind="link" to="/system/ai">Change</Btn>)}
        {row('Pictures', aiNote(a) ?? `Drawn by ${a.name}, or upload your own`, 'Visuals', a.state === 'ready' ? 'ready' : 'review', AI_STATE[a.state], <Btn kind="link" to="/system/ai">Change</Btn>)}
        {row('Voice', { ready: 'Asha, Mohan, Neel · Hindi and English · Supertonic 3', missing: `Downloads once, on first use · ${vo.mb} MB`, downloading: `Downloading · ${vo.pct}%`, error: vo.error }[vo.state] ?? 'Silent recordings for tests', 'Voice',
          { ready: 'ready', downloading: 'working', error: 'failed' }[vo.state] ?? 'review', { missing: 'Not downloaded', error: 'Failed', downloading: 'Downloading', demo: 'Silent' }[vo.state],
          ['missing', 'error'].includes(vo.state) && <Btn disabled={busy} onClick={() => act('/system/voices', {})}>{vo.state === 'error' ? 'Try again' : 'Download now'}</Btn>)}
        {t && row('Word timing', { ready: 'Captions and subtitles follow the voice, word by word', missing: `Optional, ${t.mb} MB. Without it, captions share the time by their length`, downloading: `Downloading · ${t.pct}%`, error: t.error }[t.state] ?? 'Not used with silent recordings', '',
          { ready: 'ready', downloading: 'working', error: 'failed' }[t.state] ?? 'review', { missing: 'Not downloaded', error: 'Failed', downloading: 'Downloading', demo: 'Off' }[t.state],
          ['missing', 'error'].includes(t.state) && <Btn disabled={busy} onClick={() => act('/system/timing', {})}>{t.state === 'error' ? 'Try again' : 'Download'}</Btn>)}
        {row('Captions', 'Your narration, drawn on the video', '', r.state === 'ready' ? 'ready' : 'review', r.state === 'ready' ? undefined : 'Not available')}
        {row('Video file', r.state === 'ready' ? `${r.name} · MP4` : 'Run "npm install" in the project folder', 'Render', r.state === 'ready' ? 'ready' : 'review', r.state === 'ready' ? undefined : 'Not installed')}
      </div>
      {j && <Btn style={{ marginTop: 12 }} to={`/videos/${j.video._id}/producing`}>Open the video being made</Btn>}
    </section>
  );
}

function Protection({ s }) {
  const { v, set, dirty, reset } = useForm(s.protection);
  const [act, busy] = useAct();
  const yn = (k, on, off) => <Select value={v[k] ? 'on' : 'off'} onChange={(x) => set(k)(x === 'on')} options={[['on', on], ['off', off]]} />;
  const heat = Number(v.gpuLimit); const room = Number(v.minDiskGb);
  const now = [s.gpu?.temp >= heat && heat > 0 && `the card is ${s.gpu.temp}°C`, s.disk?.freeGb < room && `only ${gb(s.disk.freeGb)} GB is free`, s.onBattery && v.pauseOnBattery && 'the computer is on battery'].filter(Boolean);
  return (
    <form className="stack" onSubmit={async (e) => { e.preventDefault(); if (await act('/settings', { method: 'PATCH', body: { protection: { ...v, gpuLimit: heat, minDiskGb: room } } }, 'Limits saved')) reset(); }}>
      <section className="card stack" style={{ gap: 14 }}>
        <Text title="Pause work to protect the computer" sub="A video that is being made waits, and goes on by itself afterwards. This is for Videos. AI studio does not use these limits." />
        <div className="split" style={{ gap: 14 }}>
          <Field label="When the graphics card reaches (°C)" hint={s.gpu?.temp ? `It is ${s.gpu.temp}°C now. 80 to 85 suits most cards.` : 'No temperature is available on this computer.'}><Input type="number" min="50" max="100" required value={v.gpuLimit} onChange={set('gpuLimit')} /></Field>
          <Field label="When free disk space falls below (GB)" hint={s.disk ? `${gb(s.disk.freeGb)} GB is free on ${driveOf(s)} now.` : undefined}><Input type="number" min="1" max="10000" required value={v.minDiskGb} onChange={set('minDiskGb')} /></Field>
          <Field label="On battery power" hint={s.onBattery ? 'The computer is on battery now.' : 'The computer is plugged in now.'}>{yn('pauseOnBattery', 'Pause', 'Keep working')}</Field>
        </div>
        {now.length > 0 && <p className="note">With these limits work is paused now, because {now.join(' and ')}.</p>}
      </section>
      <section className="card stack" style={{ gap: 12 }}>
        <Text title="Before a video is published" sub="You mark a video as published after you upload it to YouTube yourself." />
        <div style={{ maxWidth: 420 }}><Field label="Check the upload details first">{yn('requireReview', 'Always ask me to check', 'Do not ask')}</Field></div>
      </section>
      <div className="row wrap"><Btn kind="primary" type="submit" disabled={busy || !dirty}>Save limits</Btn>{dirty && <Btn disabled={busy} onClick={reset}>Discard changes</Btn>}</div>
    </form>
  );
}

function Backups({ s, list }) {
  const { v, set, dirty, reset } = useForm({ time: s.backup.time });
  const [act, busy] = useAct();
  const [all, setAll] = useState(false);
  const [found, setFound] = useState(null);
  const check = async (b) => { setFound(null); const r = await act(`/system/backups/${b.file}/check`, {}, null); if (r) setFound(r); };
  return (
    <section className="card stack" style={{ gap: 14 }}>
      <div className="row wrap"><Text title="Backups" sub={s.backup.last ? `The last one was made ${when(s.backup.last, true).toLowerCase()}.` : 'No backup yet.'} /><Btn disabled={busy} onClick={() => act('/system/backup', {}, 'Backup finished')}>{busy ? 'Working…' : 'Back up now'}</Btn></div>
      <p className="note">A backup holds your texts, plans, settings, pictures, recordings, voices, videos and films. Single film frames are left out, because rendering makes them again. It is on this same computer, so copy the whole backup folder to another drive now and then; Download gives the database only. The guide in docs/GUIDE.md shows how to put one back.</p>
      {s.backup.problem && <p className="err" role="alert">{s.backup.problem}</p>}
      <form className="row wrap" style={{ alignItems: 'flex-end' }} onSubmit={async (e) => { e.preventDefault(); if (await act('/settings', { method: 'PATCH', body: { backup: { time: v.time } } }, 'Time saved')) reset(); }}>
        <Field label="Every day at" hint="If the studio is closed then, it backs up the next time you open it."><Input type="time" value={v.time} onChange={set('time')} required style={{ maxWidth: 160 }} /></Field>
        {dirty && <Btn kind="primary" type="submit" disabled={busy || !v.time}>Save time</Btn>}
      </form>
      {list?.length > 0 && <div className="list last">{list.slice(0, all ? undefined : 3).map((b) => <div className="row" key={b.file}><Text title={when(b.at, true)} sub={`Database ${size(b.bytes)}${b.files ? `, ${count(b.files.count, 'file')} of ${size(b.files.bytes)}` : ', no files'}${s.backup.checked?.file === b.file ? `. ${s.backup.checked.ok ? 'Checked: it can be put back' : 'Checked: it has a problem'}` : ''}`} />{b.file.endsWith('.gz') && <Btn kind="link" disabled={busy} onClick={() => check(b)}>Check</Btn>}<a className="btn link" href={`/api/system/backups/${b.file}`} download aria-label={`Download the backup of ${when(b.at, true)}`}><Download size={15} />Download</a></div>)}</div>}
      {list?.length > 3 && !all && <div><Btn kind="link" onClick={() => setAll(true)}>Show all {list.length}</Btn></div>}
      {found && <p role="status" className={found.ok ? 'note' : 'err'}>{found.ok ? `This backup can be put back: ${count(found.records, 'record')}${found.files == null ? '. It holds no files.' : ` and ${count(found.files, 'file')} are all readable.`}` : found.problem}</p>}
      <p className="muted sm">The newest 14 are kept in server/backups. A file that did not change is stored only once.</p>
    </section>
  );
}

/** Folders of films that were removed from AI studio. Removing a film keeps its files, so they are cleared here. */
function DeletedFilms({ list }) {
  const [act, busy] = useAct();
  const [gone, setGone] = useState(null);
  const sum = (l) => size(l.reduce((n, f) => n + f.bytes, 0));
  return (
    <>
      <div className="row wrap"><Text title="Deleted films" sub={list.length ? `${count(list.length, 'film')}, ${sum(list)}. You removed them from AI studio, but their files are still here.` : 'None. No files of removed films are left.'} />{list.length > 0 && <Btn kind="danger" disabled={busy} onClick={() => setGone(list)}>Delete all files</Btn>}</div>
      {list.length > 0 && <details className="sm"><summary>Show the {count(list.length, 'film')}</summary><ul className="list last">{list.map((f) => <li key={f.name} className="row between"><span className="mono">{f.name}</span><span className="row"><span className="mono muted">{size(f.bytes)}</span><Btn kind="link" disabled={busy} aria-label={`Delete the files of ${f.name}`} title="Delete these files" onClick={() => setGone([f])}><Trash2 size={15} /></Btn></span></li>)}</ul></details>}
      {gone && <Confirm title={gone.length === 1 ? 'Delete the files of this film?' : `Delete the files of ${count(gone.length, 'film')}?`} text={`${gone.length === 1 ? `“${gone[0].name}”` : 'Every film in the list'}, with its finished video, pictures, sounds and 3D models (${sum(gone)}), will be deleted from this computer. This cannot be undone.`} yes="Delete files" busy={busy} onClose={() => setGone(null)} onYes={async () => { await act('/system/cleanup/films', { body: { names: gone.map((f) => f.name) } }, 'Files deleted'); setGone(null); }} />}
    </>
  );
}

function Storage({ s }) {
  const q = useGet('/system/storage');
  const [act, busy] = useAct();
  const [ask, setAsk] = useState(false);
  const c = s.cleanup;
  return (
    <>
      <section className="card stack" style={{ gap: 14 }}>
        {s.disk && <><Text title={`${gb(s.disk.freeGb)} GB free on ${driveOf(s)}`} sub={`${gb(s.disk.usedGb)} of ${gb(s.disk.totalGb)} GB is used by everything on it.`} /><Bar v={s.disk.pct} c={s.disk.pct >= 90 ? 'warn' : 'sky'} h={10} label="Disk used" /></>}
        <Load q={q}>{({ folders }) => { const total = folders.reduce((n, f) => n + f.bytes, 0); return <><h3>The studio uses {size(total)}</h3><div className="uses">{folders.map((f) => <div key={f.name}><span>{f.name}</span><Bar v={(f.bytes / folders[0].bytes) * 100} c="sky" label={f.name} h={6} /><span className="mono">{size(f.bytes)}</span></div>)}</div>{folders[0]?.name === 'AI studio films' && <p className="muted sm">AI studio films take the most, because every step of a film is kept. <Btn kind="link" className="inline" to="/movies">Open AI studio</Btn></p>}</>; }}</Load>
        <hr className="rule" />
        <div className="row wrap"><Text title="Unused files" sub={c.files ? `${count(c.files, 'file')}, ${size(c.bytes)}. No video, character, channel or voice sample uses them.` : 'None. Everything here is in use, or less than a day old.'} />{c.files > 0 && <Btn onClick={() => setAsk(true)}>Delete unused files</Btn>}</div>
        {q.data && <><hr className="rule" /><DeletedFilms list={q.data.removedFilms} /></>}
      </section>
      <Backups s={s} list={q.data?.backups} />
      {ask && <Confirm title="Delete unused files?" text={`${count(c.files, 'file')} (${size(c.bytes)}) will be deleted. This cannot be undone.`} yes="Delete files" busy={busy} onClose={() => setAsk(false)} onYes={async () => { await act('/system/cleanup', {}, 'Clean-up finished'); setAsk(false); }} />}
    </>
  );
}

export default function System() {
  const { tab = 'overview' } = useParams();
  const q = useGet('/system', { refetchInterval: 5000 });
  if (!TABS[tab]) return <Navigate to="/system" replace />;
  const View = { overview: Overview, engines: Engines, ai: AiSettings, protection: Protection, storage: Storage }[tab];
  return (
    <Page crumb={`System / ${TABS[tab]}`} eyebrow="Studio / Local machine" title="System" sub="How your computer is doing, and whether videos can be made.">
      <Tabs items={Object.entries(TABS).map(([k, l]) => [k === 'overview' ? '/system' : `/system/${k}`, l, k === tab])} />
      <Load q={q}>{(s) => <div className="stack"><State s={s} tab={tab} /><View s={s} /></div>}</Load>
    </Page>
  );
}
