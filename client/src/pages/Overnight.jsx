import { useState } from 'react';
import { Moon } from 'lucide-react';
import { mmss, useAct, useGet, when } from '../api.js';
import { Art, Badge, Bar, Btn, Field, Input, Load, Modal, Page, Text, Thumb, useForm } from '../ui.jsx';
import Player from '../Player.jsx';

function Hours({ s }) {
  const { v, set, dirty, reset, edits } = useForm(s);
  const [act, busy] = useAct();
  const put = async (body, msg) => { if (await act('/overnight', { method: 'PUT', body }, msg)) reset(); };
  return (
    <section className="card stack tight">
      <div className="row"><Moon size={17} color="var(--indigo)" style={{ marginRight: 2 }} /><Text title="Make videos at night" sub={`${s.on ? 'On' : 'Off'} · Runs on this machine only`} />{dirty && <Btn kind="primary" disabled={busy} onClick={() => put(edits, 'Hours saved')}>Save hours</Btn>}<Btn disabled={busy} onClick={() => put({ on: !s.on }, s.on ? 'Night queue is off' : 'Night queue is on')}>{s.on ? 'Turn off' : 'Turn on'}</Btn></div>
      <div className="grid" style={{ '--n': 2 }}><Field label="From"><Input type="time" value={v.from} onChange={set('from')} required /></Field><Field label="To"><Input type="time" value={v.to} onChange={set('to')} required /></Field></div>
    </section>
  );
}

function Add({ list, onClose }) {
  const [act, busy] = useAct();
  return (
    <Modal title="Add to tonight" onClose={onClose}>
      {list.length ? <div className="stack tight">{list.map((v) => <button type="button" key={v._id} className="opt" disabled={busy} onClick={() => act(`/videos/${v._id}/produce`, { body: { overnight: true } }, 'Added to tonight’s queue')}><Art art={v.art} label={v.title} /><span className="grow trunc">{v.title}</span><Badge s={v.status} /></button>)}</div> : <p className="muted">No drafts are waiting to be made.</p>}
    </Modal>
  );
}

export default function Overnight() {
  const q = useGet('/overnight', { refetchInterval: 3000 });
  const [act, busy] = useAct();
  const [player, setPlayer] = useState(null);
  const [reject, setReject] = useState(null);
  const [reason, setReason] = useState('');
  const [add, setAdd] = useState(false);
  const decide = async (v, approve, why) => { if (await act(`/videos/${v._id}/decide`, { body: { approve, reason: why } }, approve ? 'Approved' : 'Rejected')) { setReject(null); setReason(''); } };
  return (
    <Page crumb="Overnight" eyebrow="Plan / Night queue" title="Overnight" sub="Make videos while you sleep, then review them in the morning.">
      <Load q={q}>{({ settings, watch, decided, queue, addable }) => (
        <div className="stack">
          <Hours s={settings} />
          <div className="split">
            <section className="card stack tight">
              <h2>To watch</h2>
              {watch.map((v) => (
                <div className="stack tight" key={v._id}>
                  <Art art={v.art} label={v.title} h={178} onPlay={() => setPlayer(v)} />
                  <div className="row"><Text title={v.title} sub={`${v.channel?.name} · ${mmss(v.durationSec)}`} /><Badge s="review" /></div>
                  <div className="row"><Btn kind="primary" disabled={busy} onClick={() => decide(v, true)}>Approve</Btn><Btn kind="danger" disabled={busy} onClick={() => setReject(v)}>Reject</Btn></div>
                </div>
              ))}
              {!watch.length && <p className="muted">Nothing to watch. Finished night videos appear here.</p>}
            </section>
            <section className="card stack tight">
              <div className="row between"><h2>In the queue</h2><Btn kind="link" onClick={() => setAdd(true)}>Add video</Btn></div>
              <div className="list">{queue.map((j) => (
                <div key={j._id}><div className="row"><Thumb art={j.video.art} label={j.video.title} /><Text title={j.video.title} sub={j.status === 'running' ? (j.hold ? `Paused · ${j.hold}` : `${j.phase} · Scene ${j.scene} of ${j.scenes}`) : j.overnight ? (settings.on ? `Starts after ${settings.from}` : 'Waits until the night queue is on') : 'Starts after current job'} /><Badge s={j.status === 'running' ? 'working' : 'waiting'} /></div>{j.status === 'running' && <div style={{ marginTop: 10 }}><Bar v={j.pct} /></div>}</div>
              ))}{!queue.length && <p className="muted">The queue is empty.</p>}</div>
              <h2>Decided</h2>
              {decided.map((v) => <div className="row" key={v._id}><Thumb art={v.art} label={v.title} /><Text title={v.title} sub={`${v.overnight.state === 'approved' ? 'Approved' : 'Rejected'} ${when(v.overnight.at).toLowerCase()}${v.overnight.reason ? ` · ${v.overnight.reason}` : ''}`} />{v.overnight.state === 'approved' && <Badge s={v.status} />}</div>)}
              {!decided.length && <p className="muted">Your decisions appear here.</p>}
            </section>
          </div>
          {add && <Add list={addable} onClose={() => setAdd(false)} />}
        </div>
      )}</Load>
      {player?.output?.file && <Modal title={player.title} wide onClose={() => setPlayer(null)}><div className={`stage ${player.format === 'short' ? 'v' : ''}`}><video controls autoPlay src={`/api/videos/${player._id}/video.mp4`} style={{ width: '100%', height: '100%' }} /></div></Modal>}
      {player && !player.output?.file && <Player title={player.title} scenes={player.scenes} art={player.art} durationSec={player.durationSec} format={player.format} onClose={() => setPlayer(null)} />}
      {reject && <Modal title="Why reject it?" onClose={() => setReject(null)}><Field label="Reason (optional)"><Input value={reason} onChange={setReason} maxLength={200} placeholder="Audio too quiet" /></Field><div><Btn kind="danger" disabled={busy} onClick={() => decide(reject, false, reason)}>Reject video</Btn></div></Modal>}
    </Page>
  );
}
