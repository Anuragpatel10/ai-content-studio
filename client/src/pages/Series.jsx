import { useState } from 'react';
import { GripVertical } from 'lucide-react';
import { fmt, mmss, two, useAct, useGet, videoLink } from '../api.js';
import CastPicker from '../CastPicker.jsx';
import { Area, Art, Badge, Btn, Confirm, Empty, Field, Input, Load, Modal, NeedChannel, Page, Select, Text } from '../ui.jsx';

/** Where a new episode starts: in this series, with the type and format of the last one. */
function newEpisode(s, extra = {}) {
  const last = s.episodes.at(-1);
  return `/videos/new?${new URLSearchParams({ channel: s.channel._id, series: s._id, ...(last && { type: last.type, format: last.format }), ...extra })}`;
}

/** Make a series, or change the name and description of `s`. */
function SeriesForm({ s, onClose }) {
  const { data: channels = [] } = useGet('/channels');
  const [f, setF] = useState({ name: s?.name ?? '', blurb: s?.blurb ?? '', cast: s?.cast ?? [] });
  const [act, busy] = useAct();
  const channel = f.channel ?? channels[0]?._id;
  const set = (k) => (x) => setF({ ...f, [k]: x });
  const submit = async (e) => {
    e.preventDefault();
    const ok = s ? await act(`/series/${s._id}`, { method: 'PATCH', body: { name: f.name, blurb: f.blurb, cast: f.cast } }, 'Series saved') : await act('/series', { body: { ...f, channel } }, 'Series created');
    if (ok) onClose();
  };
  return (
    <Modal title={s ? 'Edit series' : 'New series'} onClose={onClose}>
      <form className="stack tight" onSubmit={submit}>
        <Field label="Name"><Input value={f.name} onChange={set('name')} required maxLength={100} /></Field>
        {!s && <Field label="Channel"><Select value={channel} onChange={set('channel')} options={channels.map((c) => [c._id, c.name])} /></Field>}
        <Field label="What ties it together" hint="The AI reads this for every episode. Say whether the story continues."><Area rows={3} value={f.blurb} onChange={set('blurb')} maxLength={300} /></Field>
        <CastPicker label="Regular cast" value={f.cast} onChange={set('cast')} hint="Chosen for each new episode. You can change it for one video." />
        <div><Btn kind="primary" type="submit" disabled={busy || !f.name.trim() || (!s && !channel)}>{s ? 'Save' : 'Create series'}</Btn></div>
      </form>
    </Modal>
  );
}

function AddEpisode({ s, onPick, onClose }) {
  const q = useGet(`/videos?channel=${s.channel._id}`);
  const have = new Set(s.episodes.map((e) => e._id));
  return (
    <Modal title={`Add a video to ${s.name}`} onClose={onClose}>
      <Load q={q}>{({ items }) => { const list = items.filter((v) => !have.has(v._id)); return list.length ? <div className="stack tight">{list.map((v) => <button type="button" className="opt" key={v._id} onClick={() => onPick(v._id)}><Art art={v.art} label={v.title} /><span className="grow trunc">{v.title}</span><Badge s={v.status} /></button>)}</div> : <p className="muted">Every {s.channel.name} video is already in this series.</p>; }}</Load>
    </Modal>
  );
}

function Suggest({ s, onClose }) {
  // The AI answers in several seconds, so ask once and keep the answer until the user wants another.
  const q = useGet(`/series/${s._id}/suggest`, { staleTime: Infinity, retry: false });
  return <Modal title="Next episode" onClose={onClose}>{q.isPending && <p className="muted" role="status">The AI is reading the earlier episodes…</p>}{!q.isPending && <Load q={q}>{(x) => <><Text title={x.title} sub={x.why} /><div className="row"><Btn kind="primary" to={newEpisode(s, { title: x.title, why: x.why })}>Make video</Btn><Btn disabled={q.isFetching} onClick={() => q.refetch()}>{q.isFetching ? 'Thinking…' : 'Another idea'}</Btn></div></>}</Load>}</Modal>;
}

function SeriesCard({ s }) {
  const [act, busy] = useAct();
  const [open, setOpen] = useState(null);
  const [drag, setDrag] = useState(null);
  const [order, setOrder] = useState(null); // shown while dragging and until the server confirms
  const eps = order ?? s.episodes;
  const published = s.episodes.filter((e) => e.status === 'published').length;
  const totals = [`${s.episodes.length} ${s.episodes.length === 1 ? 'episode' : 'episodes'}`, mmss(s.episodes.reduce((n, e) => n + (e.durationSec ?? 0), 0)), `${published} published`].join('  ·  ');
  const store = async (list, msg) => { await act(`/series/${s._id}`, { method: 'PATCH', body: { episodes: list.map((e) => e._id ?? e) } }, msg); setOrder(null); };
  const shift = (from, to) => { const l = [...eps]; l.splice(to, 0, ...l.splice(from, 1)); return l; };
  const key = (e, i) => { const to = { ArrowUp: i - 1, ArrowDown: i + 1 }[e.key]; if (to === undefined || to < 0 || to >= eps.length || busy) return; e.preventDefault(); const l = shift(i, to); setOrder(l); store(l); };
  return (
    <section className="card">
      <div className="row between"><h2>{s.name}</h2><Btn kind="link" aria-label={`Edit ${s.name}`} onClick={() => setOpen('edit')}>Edit</Btn></div>
      <p className="muted" style={{ margin: '10px 0 0' }}>{s.channel?.name}{s.episodes.length > 0 && `  ·  ${totals}`}</p>
      {s.blurb && <p style={{ margin: '6px 0 0' }}>{s.blurb}</p>}
      <hr className="rule" style={{ marginTop: 12 }} />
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
        {!eps.length && <li className="muted">No episodes yet. Make the first one, or add a video you already have.</li>}
      </ol>
      <div className="row wrap"><Btn kind="primary" to={newEpisode(s)}>New episode</Btn><Btn onClick={() => setOpen('suggest')}>Suggest next</Btn><Btn onClick={() => setOpen('add')}>Add existing video</Btn><Btn kind="danger" className="link" onClick={() => setOpen('remove')}>Remove series</Btn></div>
      {open === 'edit' && <SeriesForm s={s} onClose={() => setOpen(null)} />}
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
    <Page crumb="Series" eyebrow="Make / Episodes" title="Series" sub="Put episodes in order. The AI reads the earlier ones before it writes the next." action={!none && <Btn onClick={() => setCreate(true)}>New series</Btn>}>
      <Load q={q}>{(list) => <div className="stack">{list.map((s) => <SeriesCard key={s._id} s={s} />)}{!list.length && (none ? <NeedChannel sub="A series belongs to a channel." /> : <Empty title="No series yet" sub="Group videos that belong together. The AI reads the earlier episodes, so that names, characters and looks can stay the same."><Btn kind="primary" onClick={() => setCreate(true)}>New series</Btn></Empty>)}</div>}</Load>
      {create && <SeriesForm onClose={() => setCreate(false)} />}
    </Page>
  );
}
