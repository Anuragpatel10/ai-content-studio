import { useState } from 'react';
import { Navigate, useParams } from 'react-router';
import { Check, Cpu } from 'lucide-react';
import { useAct, useGet, when } from '../api.js';
import AiSettings from './AiSettings.jsx';
import { Art, Badge, Banner, Bar, Btn, Confirm, Field, Input, Load, Page, Select, Tabs, Text, useForm } from '../ui.jsx';

const TABS = { overview: 'Overview', engines: 'Engines', ai: 'AI', protection: 'Protection', storage: 'Storage & backups' };
const gb = (n) => (n >= 100 ? Math.round(n) : n.toFixed(1));
const size = (b) => (b > 1e9 ? `${(b / 1e9).toFixed(1)} GB` : b > 1e6 ? `${(b / 1e6).toFixed(1)} MB` : `${Math.ceil(b / 1e3)} KB`);

function Overview({ s }) {
  const g = s.gpu;
  const cards = [['GPU', g?.pct, g?.name ?? 'No NVIDIA GPU found'], ['GPU memory', g?.memPct, g ? `${gb(g.usedGb)} / ${gb(g.totalGb)} GB` : '—'], ['CPU', s.cpu.pct, `${s.cpu.cores} cores`], ['Memory', s.memory?.pct, s.memory && `${gb(s.memory.usedGb)} / ${gb(s.memory.totalGb)} GB`], ['Disk', s.disk?.pct, s.disk && `${gb(s.disk.usedGb)} / ${gb(s.disk.totalGb)} GB`]];
  const lim = s.protection.gpuLimit;
  return (
    <>
      <div className="grid close two-up stats" style={{ '--n': 5 }}>{cards.map(([k, v, sub]) => <div className="card stat" style={{ padding: 12 }} key={k}><p className="eyebrow sec">{k}</p><strong style={{ fontSize: 22 }}>{v == null ? '—' : `${v}%`}</strong><Bar v={v ?? 0} c="sky" label={k} /><small style={{ display: 'block', marginTop: 7 }}>{sub}</small></div>)}</div>
      <div className="split">
        <section className="card stack tight"><h2>Running now</h2>
          {s.job ? <><Art art={s.job.video.art} label={s.job.video.title} h={136} /><div className="row"><Text title={s.job.video.title} sub={s.job.hold ? `Paused · ${s.job.hold}` : [s.job.phase, s.job.scene && `scene ${s.job.scene} of ${s.job.scenes}`].filter(Boolean).join(' · ')} /><Badge s="working" /></div><Bar v={s.job.pct} /></> : <p className="muted">No job is running.</p>}
          <div><Btn kind="link" to="/overnight">Open queue</Btn></div>
        </section>
        <section className="card stack tight"><h2>GPU heat</h2>
          {g?.temp ? <><Text title={`${g.temp}°C now`} sub={`Pause limit: ${lim}°C`} />
            <div className="bars" style={{ '--h': '118px' }} role="img" aria-label={`Recent GPU temperatures: ${s.heat.join(', ')} degrees`}>{s.heat.map((t, i) => <div key={i} className={i === s.heat.length - 1 ? 'max' : ''} title={`${t}°C`} style={{ maxWidth: 60 }}><i style={{ height: `${Math.min(100, (t / lim) * 100)}%` }} /></div>)}</div>
            <hr className="rule" /><div className="row"><Check size={16} color={`var(--${g.temp < lim ? 'ok' : 'bad'})`} /><Text title="Last 15 minutes" sub={Math.max(g.temp, ...s.heat) < lim ? 'Below pause limit' : 'Reached the pause limit'} /></div></> : <p className="muted">No GPU temperature is available on this machine.</p>}
        </section>
      </div>
      {s.disk && <section className="card row"><Cpu size={17} color="var(--sky)" /><Text title="Storage used" sub={`${gb(s.disk.freeGb)} GB free · ${s.backup.last ? `Last backup ${when(s.backup.last).toLowerCase()}` : 'No backup yet'}`} /><Btn to="/system/storage">Storage settings</Btn></section>}
    </>
  );
}

/** What is wrong with an AI, or undefined. */
const aiNote = (w) => ({ signin: w.login, missing: `Install ${w.name}, or set ${w.env} in server/.env`, unknown: 'The sign-in could not be checked' }[w.state]);
const AI_STATE = { signin: 'Sign in needed', missing: 'Not installed', unknown: 'Not checked' };
/** What stops videos from being made, in plain words, or null. */
const trouble = (s) => (aiNote(s.writer) ? `${s.writer.name}: ${aiNote(s.writer)}.` : aiNote(s.artist) ? `${s.artist.name}: ${aiNote(s.artist)}.` : s.renderer?.state === 'missing' ? 'The video encoder (ffmpeg) is missing. Run "npm install" in the project folder.' : s.voice.state === 'error' ? s.voice.error : null);

function Engines({ s }) {
  const j = s.job;
  const w = s.writer;
  const vo = s.voice;
  const r = s.renderer ?? {};
  const [act, busy] = useAct();
  const a = s.artist;
  const progress = j?.scene ? ` · ${j.scene} of ${j.scenes}` : '';
  const row = (name, sub, phase, state, label, extra) => {
    const on = !!phase && j?.phase === phase;
    return <div className="row wrap eng" key={name}><Cpu size={17} color="var(--sky)" style={{ marginRight: 2 }} /><Text title={name} sub={on ? `${sub}${progress}` : sub} />{extra}<Badge s={on ? 'working' : state}>{on ? undefined : label}</Badge></div>;
  };
  return (
    <section className="card"><h2 style={{ marginBottom: 10 }}>Production engines</h2>
      <p className="note" style={{ marginBottom: 12 }}>Scripts and pictures are made with your own AI sign-in, so they count towards your usage limits there. Voices, captions and the video file are made on this computer.</p>
      <div className="list">
        {row('Script writer', aiNote(w) ?? `${w.name} · ${w.model}`, '', w.state === 'ready' ? 'ready' : 'review', AI_STATE[w.state], <Btn kind="link" to="/system/ai">Change</Btn>)}
        {row('Pictures', aiNote(a) ?? `Drawn by ${a.name}, or upload your own`, 'Visuals', a.state === 'ready' ? 'ready' : 'review', AI_STATE[a.state], <Btn kind="link" to="/system/ai">Change</Btn>)}
        {row('Voice', { ready: 'Asha, Mohan, Neel · Hindi and English · Supertonic 3', missing: `Downloads once, on first use · ${vo.mb} MB`, downloading: `Downloading · ${vo.pct}%`, error: vo.error }[vo.state] ?? 'Silent recordings for tests', 'Voice',
          { ready: 'ready', downloading: 'working', error: 'failed' }[vo.state] ?? 'review', { missing: 'Not downloaded', error: 'Failed', downloading: 'Downloading', demo: 'Silent' }[vo.state],
          ['missing', 'error'].includes(vo.state) && <Btn disabled={busy} onClick={() => act('/system/voices', {})}>{vo.state === 'error' ? 'Try again' : 'Download now'}</Btn>)}
        {row('Captions', 'Your narration, drawn on the video', '', r.state === 'ready' ? 'ready' : 'review', r.state === 'ready' ? undefined : 'Not available')}
        {row('Video file', r.state === 'ready' ? `${r.name} · MP4` : 'Run "npm install" in the project folder', 'Render', r.state === 'ready' ? 'ready' : 'review', r.state === 'ready' ? undefined : 'Not installed')}
      </div>
      {j && <Btn style={{ marginTop: 12 }} to={`/videos/${j.video._id}/producing`}>View active job</Btn>}
    </section>
  );
}

function Protection({ s }) {
  const { v, set, dirty, reset } = useForm(s.protection);
  const [act, busy] = useAct();
  const yn = (k) => <Select value={v[k] ? 'on' : 'off'} onChange={(x) => set(k)(x === 'on')} options={[['on', 'On'], ['off', 'Off']]} />;
  return (
    <>
      <form className="card stack" style={{ gap: 12 }} onSubmit={async (e) => { e.preventDefault(); if (await act('/settings', { method: 'PATCH', body: { protection: { ...v, gpuLimit: Number(v.gpuLimit), minDiskGb: Number(v.minDiskGb) } } }, 'Limits saved')) reset(); }}>
        <Field label="GPU pause limit (°C)"><Input type="number" min="50" max="100" required value={v.gpuLimit} onChange={set('gpuLimit')} /></Field>
        <Field label="Stop if disk space falls below (GB)"><Input type="number" min="1" max="10000" required value={v.minDiskGb} onChange={set('minDiskGb')} /></Field>
        <Field label="Pause on battery power">{yn('pauseOnBattery')}</Field>
        <Field label="Require review before publishing">{yn('requireReview')}</Field>
        <div><Btn kind="primary" type="submit" disabled={busy || !dirty}>Save limits</Btn></div>
      </form>
      <section className="card row"><Text title={s.hold ? 'Renders are paused' : 'Last protection check passed'} sub={`${when(s.at)} · ${s.hold ?? 'No issues'}`} /><Badge s={s.hold ? 'waiting' : 'ready'}>{s.hold ? 'Paused' : undefined}</Badge></section>
    </>
  );
}

function Storage({ s }) {
  const { v, set, dirty, reset } = useForm(s.backup);
  const [act, busy] = useAct();
  const [ask, setAsk] = useState(false);
  const c = s.cleanup;
  return (
    <>
      <section className="card stack" style={{ gap: 12 }}>
        {s.disk && <><Text title={`${gb(s.disk.usedGb)} GB used`} sub={`${gb(s.disk.freeGb)} GB available of ${gb(s.disk.totalGb)} GB`} /><Bar v={s.disk.pct} c="sky" h={10} label="Disk used" /><hr className="rule" /></>}
        <div className="row"><Text title="Safe clean-up" sub={c.files ? `${size(c.bytes)} in ${c.files} unused ${c.files === 1 ? 'file' : 'files'}` : 'No unused files'} /><Btn disabled={!c.files} onClick={() => setAsk(true)}>Review clean-up</Btn></div>
        <Text title="Keep originals" sub="Finished videos, pictures and recordings in use, and voice samples are kept." />
      </section>
      <section className="card stack" style={{ gap: 12 }}>
        <div className="row"><Text title="Last backup" sub={s.backup.last ? `${when(s.backup.last, true)} · server/backups/${s.backup.file}` : 'No backup yet'} />{s.backup.last && <Badge s="ready" />}</div>
        <Field label="Backup schedule" hint="Every night at this time, while the studio is running. The newest 14 are kept. Pictures, recordings and finished videos are not included."><Input type="time" value={v.time} onChange={set('time')} required /></Field>
        <div className="row"><Btn disabled={busy} onClick={() => act('/system/backup', {}, 'Backup finished')}>Back up now</Btn>{dirty && <Btn kind="primary" disabled={busy || !v.time} onClick={async () => { if (await act('/settings', { method: 'PATCH', body: { backup: { time: v.time } } }, 'Schedule saved')) reset(); }}>Save schedule</Btn>}</div>
      </section>
      {ask && <Confirm title="Delete unused files?" text={`${c.files} files (${size(c.bytes)}) are not used by any video, character or voice sample. Deleting them cannot be undone.`} yes="Delete files" busy={busy} onClose={() => setAsk(false)} onYes={async () => { await act('/system/cleanup', {}, 'Clean-up finished'); setAsk(false); }} />}
    </>
  );
}

export default function System() {
  const { tab = 'overview' } = useParams();
  const q = useGet('/system', { refetchInterval: 5000 });
  if (!TABS[tab]) return <Navigate to="/system" replace />;
  const View = { overview: Overview, engines: Engines, ai: AiSettings, protection: Protection, storage: Storage }[tab];
  return (
    <Page crumb={`System / ${TABS[tab]}`} eyebrow="Studio / Local machine" title="System" sub="See what your computer is doing and keep the studio healthy.">
      <Tabs items={Object.entries(TABS).map(([k, l]) => [k === 'overview' ? '/system' : `/system/${k}`, l, k === tab])} />
      <Load q={q}>{(s) => <div className="stack">{s.hold ? <Banner tone="warn" title="Renders are paused" sub={s.hold}><Btn to="/system/protection">Protection</Btn></Banner> : trouble(s) ? <Banner tone="warn" title="Something needs your attention" sub={trouble(s)}>{tab !== 'engines' && <Btn to="/system/engines">Engines</Btn>}</Banner> : <Banner title="Ready to make videos" sub={s.job ? 'One job is running now.' : 'No job is running.'} />}<View s={s} /></div>}</Load>
    </Page>
  );
}
