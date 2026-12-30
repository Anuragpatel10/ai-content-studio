import { useState } from 'react';
import { Link } from 'react-router';
import { ArrowDown, ArrowUp, Check, Moon, X } from 'lucide-react';
import { left, mmss, useAct, useGet, videoLink, when } from '../api.js';
import { Art, Badge, Bar, Btn, Field, Input, Load, Modal, Page, Text, Thumb, useForm } from '../ui.jsx';
import Player from '../Player.jsx';

const count = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
const mins = (t) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3));
const span = (m) => [Math.floor(m / 60) && `${Math.floor(m / 60)} h`, (m % 60 || m < 60) && `${m % 60} min`].filter(Boolean).join(' ');
/** Minutes from one clock time to the next, across midnight if needed. */
const until = (from, to) => (to - from + 1440) % 1440;
/** Two pictures are drawn at a time, and one takes about a minute and a half. */
const drawing = (n) => (n ? `${count(n, 'picture')} to draw, about ${span(Math.max(1, Math.ceil(n * 0.75)))}` : 'All pictures are ready');

function Hours({ s, onClose }) {
  const { v, set, dirty, edits } = useForm(s);
  const [act, busy] = useAct();
  const save = async (e) => { e.preventDefault(); if (await act('/overnight', { method: 'PUT', body: edits }, 'Hours saved')) onClose(); };
  return (
    <Modal title="Night hours" onClose={onClose}>
      <form className="stack tight" onSubmit={save}>
        <div className="grid two-up" style={{ '--n': 2 }}><Field label="From"><Input type="time" value={v.from} onChange={set('from')} required /></Field><Field label="To"><Input type="time" value={v.to} onChange={set('to')} required /></Field></div>
        <p className="muted sm">A video that is still being made at the end is finished first.</p>
        <div><Btn kind="primary" type="submit" disabled={busy || !dirty}>Save hours</Btn></div>
      </form>
    </Modal>
  );
}

function Add({ list, onClose }) {
  const [act, busy] = useAct();
  const [on, setOn] = useState([]);
  const toggle = (id) => setOn((x) => (x.includes(id) ? x.filter((y) => y !== id) : [...x, id]));
  const chosen = on.map((id) => list.find((v) => v._id === id)).filter(Boolean);
  const save = async () => {
    for (const [i, v] of chosen.entries()) if (!(await act(`/videos/${v._id}/produce`, { body: { overnight: true } }, i === chosen.length - 1 && `${count(chosen.length, 'video')} added`))) return;
    onClose();
  };
  return (
    <Modal title="Add to tonight" onClose={onClose}>
      {list.length ? (
        <>
          <div className="stack tight">{list.map((v) => (
            <button type="button" key={v._id} className={`opt ${on.includes(v._id) ? 'on' : ''}`} aria-pressed={on.includes(v._id)} disabled={busy} onClick={() => toggle(v._id)}>
              <Thumb art={v.art} label={v.title} /><span className="grow"><span className="trunc" style={{ display: 'block' }}>{v.title}</span><small className="muted">{mmss(v.durationSec)} · {drawing(v.draw)}</small></span>{on.includes(v._id) ? <Check size={16} /> : <Badge s={v.status} />}
            </button>
          ))}</div>
          <div className="row wrap"><Btn kind="primary" disabled={busy || !chosen.length} onClick={save}>{chosen.length ? `Add ${count(chosen.length, 'video')}` : 'Choose videos'}</Btn>{list.length > 1 && <Btn kind="link" disabled={busy} onClick={() => setOn(chosen.length === list.length ? [] : list.map((v) => v._id))}>{chosen.length === list.length ? 'Choose none' : 'Choose all'}</Btn>}</div>
        </>
      ) : <><p className="muted">No video is waiting to be made. A video needs a script first.</p><div><Btn kind="primary" to="/videos/new">New video</Btn></div></>}
    </Modal>
  );
}

/** What will happen tonight, in one place. */
function Tonight({ s, open, queue, onAdd, onHours }) {
  const [act, busy] = useAct();
  const now = new Date(); const clock = now.getHours() * 60 + now.getMinutes();
  const night = queue.filter((j) => j.overnight);
  const draw = night.reduce((n, j) => n + j.video.draw, 0);
  const live = queue.find((j) => j.status === 'running');
  const hold = queue.find((j) => j.hold)?.hold;
  const title = hold ? 'Paused for now' : !s.on ? 'The night queue is off' : open ? (live ? 'Making videos now' : night.length ? 'Starting now' : 'It is on, but nothing is queued') : `Starts at ${s.from}, in ${span(until(clock, mins(s.from)))}`;
  const hours = `${s.from} to ${s.to}, ${span(until(mins(s.from), mins(s.to)))}`;
  return (
    <section className="card stack tight">
      <div className="row wrap">
        <span className="icon-box" style={{ color: 'var(--indigo)' }}><Moon size={17} /></span>
        <div className="grow" style={{ minWidth: 200 }}><h2>{title}</h2><p className="muted sm">{hours}</p></div>
        <div className="row wrap"><Btn kind={s.on ? 'primary' : ''} onClick={onAdd}>Add videos</Btn><Btn onClick={onHours}>Change hours</Btn><Btn kind={s.on ? '' : 'primary'} disabled={busy} onClick={() => act('/overnight', { method: 'PUT', body: { on: !s.on } }, s.on ? 'Night queue is off' : 'Night queue is on')}>{s.on ? 'Turn off' : 'Turn on'}</Btn></div>
      </div>
      <p>{night.length ? `${count(night.length, 'video')} for the night. ${drawing(draw)}.` : 'No video is waiting for the night.'}</p>
      {hold && <p className="note">{hold}. Videos go on by themselves when this is over. <Link className="lnk" to="/system/protection">Change the limits</Link></p>}
      {s.on && night.length > 0 && <p className="note">Keep the computer on and awake, and leave the studio running.</p>}
    </section>
  );
}

function Queue({ s, open, queue }) {
  const [act, busy] = useAct();
  const waiting = queue.filter((j) => j.status === 'waiting');
  const move = (j, by) => {
    const ids = waiting.map((x) => x._id); const i = ids.indexOf(j._id);
    [ids[i], ids[i + by]] = [ids[i + by], ids[i]];
    act('/overnight/queue', { method: 'PUT', body: { ids } });
  };
  const state = (j) => (j.hold ? `Paused · ${j.hold}` : !j.overnight ? 'Starts after the current video' : !s.on ? 'Waits until the night queue is on' : open ? 'Starts when its turn comes' : `Starts after ${s.from}`);
  const live = queue.some((j) => j.status === 'running');
  return (
    <section className="card stack tight">
      <h2>In the queue{queue.length > 0 && ` · ${queue.length}`}</h2>
      <div className="list last">{queue.map((j) => {
        const run = j.status === 'running'; const i = waiting.indexOf(j);
        return (
          <div key={j._id} className="stack tight">
            <div className="row"><Thumb art={j.video.art} label={j.video.title} size={96} /><Text title={j.video.title} sub={run ? (j.hold ? `Paused · ${j.hold}` : `${j.phase} · Scene ${j.scene} of ${j.scenes}${j.left != null ? ` · about ${left(j.left)} left` : ''}`) : `${state(j)} · ${drawing(j.video.draw)}`} />{run && <Badge s="working" />}</div>
            {run ? <Bar v={j.pct} /> : null}
            <div className="row wrap">
              <Btn to={run ? `/videos/${j.video._id}/producing` : `/videos/${j.video._id}/script`}>Open</Btn>
              {!run && !live && <Btn disabled={busy} onClick={() => act(`/videos/${j.video._id}/first`, {}, 'Started. It will be in Videos when it is done.')}>Make it now</Btn>}
              {!run && waiting.length > 1 && <><Btn disabled={busy || i === 0} aria-label={`Move ${j.video.title} up`} onClick={() => move(j, -1)}><ArrowUp size={15} /></Btn><Btn disabled={busy || i === waiting.length - 1} aria-label={`Move ${j.video.title} down`} onClick={() => move(j, 1)}><ArrowDown size={15} /></Btn></>}
              {!run && <Btn kind="danger" disabled={busy} title="Remove from the queue" aria-label={`Remove ${j.video.title} from the queue`} onClick={() => act(`/overnight/queue/${j._id}`, { method: 'DELETE' }, 'Removed from the queue. The video is kept.')}><X size={15} /></Btn>}
            </div>
          </div>
        );
      })}{!queue.length && <p className="muted">The queue is empty. Add a video that has a script, and it is made tonight.</p>}</div>
    </section>
  );
}

export default function Overnight() {
  const q = useGet('/overnight', { refetchInterval: 3000 });
  const [act, busy] = useAct();
  const [player, setPlayer] = useState(null);
  const [reject, setReject] = useState(null);
  const [reason, setReason] = useState('');
  const [open, setOpen] = useState('');
  const decide = async (v, approve, why) => { if (await act(`/videos/${v._id}/decide`, { body: { approve, reason: why } }, approve ? 'Approved. It is ready to upload.' : 'Rejected')) { setReject(null); setReason(''); } };
  return (
    <Page crumb="Overnight" eyebrow="Plan / Night queue" title="Overnight" sub="Make videos while you sleep, then review them in the morning.">
      <Load q={q}>{({ settings, open: isOpen, watch, failed, decided, queue, addable }) => (
        <div className="stack">
          <Tonight s={settings} open={isOpen} queue={queue} onAdd={() => setOpen('add')} onHours={() => setOpen('hours')} />
          {watch.length > 0 && (
            <section className="stack tight">
              <h2>To watch · {watch.length}</h2>
              <div className="grid top-align">{watch.map((v) => (
                <div className="card stack tight" key={v._id}>
                  <Art art={v.art} label={v.title} ratio="16/9" dur={v.durationSec} onPlay={() => setPlayer(v)} playLabel={`Play ${v.title}`} />
                  <Text title={v.title} sub={`${v.channel?.name ?? 'No channel'} · Made ${when(v.overnight.at, true).toLowerCase()}`} />
                  <div className="row wrap"><Btn kind="primary" disabled={busy} onClick={() => decide(v, true)}>Approve</Btn><Btn kind="danger" disabled={busy} onClick={() => setReject(v)}>Reject</Btn><Btn kind="link" to={`/videos/${v._id}/script`}>Open</Btn></div>
                </div>
              ))}</div>
            </section>
          )}
          {failed.length > 0 && (
            <section className="card stack tight">
              <h2>Not made · {failed.length}</h2>
              <div className="list last">{failed.map((v) => (
                <div className="row wrap" key={v._id}><Thumb art={v.art} label={v.title} size={96} /><div className="grow" style={{ minWidth: 180 }}><h3>{v.title}</h3><p className="err sm">{[v.error?.title, v.error?.detail].filter(Boolean).join('. ') || 'Something went wrong.'}</p></div>
                  <Btn disabled={busy} onClick={() => act(`/videos/${v._id}/produce`, { body: { overnight: true } }, 'Added to tonight’s queue')}>Try again tonight</Btn><Btn kind="link" to={`/videos/${v._id}/script`}>Open</Btn></div>
              ))}</div>
            </section>
          )}
          <div className="split">
            <Queue s={settings} open={isOpen} queue={queue} />
            <section className="card stack tight">
              <h2>Decided</h2>
              <div className="list last">{decided.map((v) => {
                const ok = v.overnight.state === 'approved';
                return <div className="row" key={v._id}><Thumb art={v.art} label={v.title} size={96} /><Text title={v.title} sub={`${ok ? 'Approved' : 'Rejected'} ${when(v.overnight.at).toLowerCase()}${v.overnight.reason ? ` · ${v.overnight.reason}` : ''}`} />{ok && v.status === 'published' ? <Badge s="published" /> : <Btn to={ok ? videoLink(v) : `/videos/${v._id}/script`}>{ok && v.status === 'ready' ? 'Upload' : ok ? 'Open' : 'Change it'}</Btn>}</div>;
              })}{!decided.length && <p className="muted">Videos you approve or reject appear here, with the next step.</p>}</div>
            </section>
          </div>
          {open === 'add' && <Add list={addable} onClose={() => setOpen('')} />}
          {open === 'hours' && <Hours s={settings} onClose={() => setOpen('')} />}
        </div>
      )}</Load>
      {player?.output?.file && <Modal title={player.title} wide onClose={() => setPlayer(null)}><div className={`stage ${player.format === 'short' ? 'v' : ''}`}><video controls autoPlay src={`/api/videos/${player._id}/video.mp4`} style={{ width: '100%', height: '100%' }} /></div></Modal>}
      {player && !player.output?.file && <Player title={player.title} scenes={player.scenes} art={player.art} durationSec={player.durationSec} format={player.format} grade={player.setup?.grade} onClose={() => setPlayer(null)} />}
      {reject && <Modal title="Why reject it?" onClose={() => setReject(null)}><Field label="Reason (optional)"><Input value={reason} onChange={setReason} maxLength={200} placeholder="Audio too quiet" /></Field><div><Btn kind="danger" disabled={busy} onClick={() => decide(reject, false, reason)}>Reject video</Btn></div></Modal>}
    </Page>
  );
}
