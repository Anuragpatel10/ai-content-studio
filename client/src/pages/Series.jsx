import { useState } from 'react';
import { GripVertical } from 'lucide-react';
import { fmt, mmss, two, useAct, useGet, videoLink } from '../api.js';
import { Art, Badge, Btn, Confirm, Empty, Field, Input, Load, Modal, NeedChannel, Page, Select, Text } from '../ui.jsx';

function NewSeries({ onClose }) {
  const { data: channels = [] } = useGet('/channels');
  const [f, setF] = useState({ name: '', blurb: '' });
  const [act, busy] = useAct();
  const channel = f.channel ?? channels[0]?._id;
  const set = (k) => (x) => setF({ ...f, [k]: x });
  return (
    <Modal title="New series" onClose={onClose}>
      <form className="stack tight" onSubmit={async (e) => { e.preventDefault(); if (await act('/series', { body: { ...f, channel } }, 'Series created')) onClose(); }}>
        <Field label="Name"><Input value={f.name} onChange={set('name')} required maxLength={100} /></Field>
        <Field label="Channel"><Select value={channel} onChange={set('channel')} options={channels.map((c) => [c._id, c.name])} /></Field>
        <Field label="What ties it together"><Input value={f.blurb} onChange={set('blurb')} maxLength={300} /></Field>
        <div><Btn kind="primary" type="submit" disabled={busy || !f.name.trim()}>Create series</Btn></div>
      </form>
    </Modal>
  );
}

function AddEpisode({ s, onPick, onClose }) {
  const q = useGet(`/videos?channel=${s.channel._id}`);
  const have = new Set(s.episodes.map((e) => e._id));
  return (
    <Modal title={`Add to ${s.name}`} onClose={onClose}>
      <Load q={q}>{({ items }) => { const list = items.filter((v) => !have.has(v._id)); return list.length ? <div className="stack tight">{list.map((v) => <button type="button" className="opt" key={v._id} onClick={() => onPick(v._id)}><Art art={v.art} label={v.title} /><span className="grow trunc">{v.title}</span><Badge s={v.status} /></button>)}</div> : <p className="muted">Every {s.channel.name} video is already in this series.</p>; }}</Load>
      <div><Btn to={`/videos/new?channel=${s.channel._id}`}>Make a new video</Btn></div>
    </Modal>
  );
}

function Suggest({ s, onClose }) {
  // The AI answers in several seconds, so ask once and keep the answer until the user wants another.
  const q = useGet(`/series/${s._id}/suggest`, { staleTime: Infinity, retry: false });
  return <Modal title="Next episode" onClose={onClose}>{q.isPending && <p className="muted" role="status">The AI is reading the earlier episodes…</p>}{!q.isPending && <Load q={q}>{(x) => <><Text title={x.title} sub={x.why} /><div className="row"><Btn kind="primary" to={`/videos/new?channel=${s.channel._id}&title=${encodeURIComponent(x.title)}&why=${encodeURIComponent(x.why)}`}>Make video</Btn><Btn disabled={q.isFetching} onClick={() => q.refetch()}>{q.isFetching ? 'Thinking…' : 'Another idea'}</Btn></div></>}</Load>}</Modal>;
}

function SeriesCard({ s }) {
  const [act, busy] = useAct();
  const [open, setOpen] = useState(null);
  const [drag, setDrag] = useState(null);
  const [order, setOrder] = useState(null); // shown while dragging and until the server confirms
  const eps = order ?? s.episodes;
  const store = async (list, msg) => { await act(`/series/${s._id}`, { method: 'PATCH', body: { episodes: list.map((e) => e._id ?? e) } }, msg); setOrder(null); };
  const shift = (from, to) => { const l = [...eps]; l.splice(to, 0, ...l.splice(from, 1)); return l; };
  const key = (e, i) => { const to = { ArrowUp: i - 1, ArrowDown: i + 1 }[e.key]; if (to === undefined || to < 0 || to >= eps.length || busy) return; e.preventDefault(); const l = shift(i, to); setOrder(l); store(l); };
  return (
    <section className="card">
      <div className="row between"><h2>{s.name}</h2><Btn kind="link" onClick={() => setOpen('suggest')}>Suggest next</Btn></div>
      <p className="muted" style={{ margin: '10px 0 12px' }}>{s.channel?.name}{s.blurb && <> &nbsp;·&nbsp; {s.blurb}</>}</p>
      <hr className="rule" />
      <ol className="stack" style={{ gap: 12, margin: '12px 0' }}>
        {eps.map((v, i) => (
          <li key={v._id} className="row wrap ep" style={{ gap: 12, opacity: drag === i ? 0.5 : 1 }} draggable={!busy}
            onDragStart={(e) => { setDrag(i); e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', v._id); }}
            onDragOver={(e) => { if (drag === null) return; e.preventDefault(); if (drag !== i) { setOrder(shift(drag, i)); setDrag(i); } }}
            onDrop={(e) => { if (drag === null) return; e.preventDefault(); setDrag(null); if (order) store(order); }}
            onDragEnd={(e) => { setDrag(null); if (e.dataTransfer.dropEffect === 'none') setOrder(null); }}>
            <button type="button" className="drag" aria-label={`Move ${v.title}. Use the up and down arrow keys.`} onKeyDown={(e) => key(e, i)}><GripVertical size={15} /></button>
            <span className="mono muted">{two(i + 1)}</span>
            <Art art={v.art} label={v.title} style={{ width: 92, height: 53, flex: 'none' }} />
            <Text title={v.title} sub={`${fmt(v.format)} · ${mmss(v.durationSec)}`} />
            <Badge s={v.status} /><Btn kind="link" to={videoLink(v)}>Open</Btn><Btn kind="link" aria-label={`Take ${v.title} out of this series`} onClick={() => store(eps.filter((x) => x !== v), 'Taken out of the series')}>×</Btn>
          </li>
        ))}
        {!eps.length && <li className="muted">No episodes yet.</li>}
      </ol>
      <div className="row"><Btn onClick={() => setOpen('add')}>Add episode</Btn><Btn kind="danger" className="link" onClick={() => setOpen('remove')}>Remove series</Btn></div>
      {open === 'add' && <AddEpisode s={s} onClose={() => setOpen(null)} onPick={async (id) => { await store([...eps, id], 'Episode added'); setOpen(null); }} />}
      {open === 'suggest' && <Suggest s={s} onClose={() => setOpen(null)} />}
      {open === 'remove' && <Confirm title="Remove this series?" text="The videos stay in your library. Only the grouping is removed." yes="Remove series" busy={busy} onClose={() => setOpen(null)} onYes={() => act(`/series/${s._id}`, { method: 'DELETE' }, 'Series removed')} />}
    </section>
  );
}

export default function Series() {
  const q = useGet('/series');
  const channels = useGet('/channels');
  const none = channels.data?.length === 0;
  const [create, setCreate] = useState(false);
  return (
    <Page crumb="Series" eyebrow="Make / Episodes" title="Series" sub="Keep related videos together and plan the next episode." action={!none && <Btn onClick={() => setCreate(true)}>New series</Btn>}>
      <Load q={q}>{(list) => <div className="stack">{list.map((s) => <SeriesCard key={s._id} s={s} />)}{!list.length && (none ? <NeedChannel sub="A series belongs to a channel." /> : <Empty title="No series yet" sub="Group related videos, put the episodes in order and get a suggestion for the next one."><Btn kind="primary" onClick={() => setCreate(true)}>New series</Btn></Empty>)}</div>}</Load>
      {create && <NewSeries onClose={() => setCreate(false)} />}
    </Page>
  );
}
