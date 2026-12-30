import { useState } from 'react';
import { useSearchParams } from 'react-router';
import { Plus } from 'lucide-react';
import { DAYS, fmt, useAct, useGet, videoLink } from '../api.js';
import { Art, Badge, Banner, Btn, Field, Input, Load, Modal, NeedChannel, Page, Select, Text, toast } from '../ui.jsx';

const dateOf = (key, n = 0) => { const [y, m, d] = key.split('-').map(Number); return new Date(y, m - 1, d + n); };
const keyOf = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const nice = (key) => dateOf(key).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' });
const count = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const daysOf = (p) => Array.from({ length: p.weeks * 7 }, (_, i) => keyOf(dateOf(p.start, i)));
const newVideo = (p, s, extra) => `/videos/new?${new URLSearchParams({ channel: p.channel, format: s.kind, slot: s._id, date: s.date, ...extra })}`;
const HEAD = { crumb: 'Launch plan', eyebrow: 'Plan / Publishing rhythm', title: 'Launch plan', sub: 'Decide which video comes out on which day. You still upload each one yourself.' };

function Days({ label, hint, value, onChange }) {
  return (
    <div className="field" role="group" aria-label={label}><span>{label}</span>
      <div className="row wrap" style={{ gap: 6 }}>{DAYS.map((d, i) => { const on = value.includes(i); return <Btn key={d} className={on ? 'on' : ''} aria-pressed={on} aria-label={d} onClick={() => onChange(on ? value.filter((x) => x !== i) : [...value, i].sort())}>{d.slice(0, 3)}</Btn>; })}</div>
      {hint && <small>{hint}</small>}
    </div>
  );
}

function Rhythm({ p, onDone }) {
  const [f, setF] = useState({ shortsDays: p.shortsDays, longDays: p.longDays, time: p.time });
  const [act, busy] = useAct();
  const set = (k) => (x) => setF({ ...f, [k]: x });
  const n = f.shortsDays.length + f.longDays.length;
  return (
    <form className="stack" style={{ gap: 12 }} onSubmit={async (e) => { e.preventDefault(); if (await act(`/plans/${p.channel}`, { method: 'PUT', body: f }, 'Plan saved')) onDone?.(); }}>
      <Days label="Shorts on" value={f.shortsDays} onChange={set('shortsDays')} />
      <Days label="Long videos on" value={f.longDays} onChange={set('longDays')} />
      <Field label="Usual publish time"><Input type="time" value={f.time} onChange={set('time')} required /></Field>
      <p className="muted sm">{n ? `${count(n, 'video')} a week. Pick a number you can keep up.` : 'Pick at least one day.'}{!p.isNew && ' Videos you have planned keep their day.'}</p>
      <div><Btn kind="primary" type="submit" disabled={busy || !n}>{p.isNew ? 'Make my plan' : 'Save'}</Btn></div>
    </form>
  );
}

/** What can be done with one slot. */
function Slot({ p, s, onClose }) {
  const [act, busy] = useAct();
  const videos = useGet(s.video ? null : `/videos?channel=${p.channel}`);
  const ideas = useGet(s.video ? null : '/ideas?kind=idea');
  const url = `/plans/${p.channel}/slots/${s._id}`;
  const run = async (options, done) => { if (await act(url, options, done)) onClose(); };
  const planned = new Set(p.items.map((i) => i.video?._id));
  const free = (videos.data?.items ?? []).filter((v) => v.status !== 'published' && !planned.has(v._id)).sort((a, b) => (b.format === s.kind) - (a.format === s.kind));
  const fit = (ideas.data?.items ?? []).filter((i) => !i.channel || i.channel._id === p.channel).sort((a, b) => b.saved - a.saved).slice(0, 5);
  const days = daysOf(p).filter((d) => d >= p.today || d === s.date);
  return (
    <Modal title={s.video ? 'Planned video' : `Empty slot for a ${s.kind === 'short' ? 'Short' : 'long video'}`} onClose={onClose}>
      {s.video ? <div className="row"><Art art={s.video.art} label={s.video.title} style={{ width: 92, height: 53, flex: 'none' }} /><Text title={s.video.title} sub={fmt(s.video.format)} /><Badge s={s.video.status} /></div> : <>
        <div><Btn kind="primary" to={newVideo(p, s)}>Make a new video</Btn></div>
        {free.length > 0 && <div className="stack tight"><h3>Your videos</h3>{free.slice(0, 8).map((v) => <button type="button" className="opt" key={v._id} disabled={busy} onClick={() => run({ method: 'PATCH', body: { video: v._id } }, 'Added to your plan')}><Art art={v.art} label={v.title} /><span className="grow trunc">{v.title}</span><span className="muted sm">{fmt(v.format)}</span><Badge s={v.status} /></button>)}{free.length > 8 && <p className="muted sm">Showing 8 of {free.length}.</p>}</div>}
        {fit.length > 0 && <div className="stack tight"><h3>Your ideas</h3>{fit.map((i) => <div className="row" key={i._id}><span className="grow">{i.title}</span><Btn kind="link" to={newVideo(p, s, { title: i.title, idea: i._id, ...(i.why && i.source !== 'YouTube search' && { why: i.why }) })}>Make video</Btn></div>)}</div>}
      </>}
      {s.video?.status !== 'published' && <Field label="Day"><Select value={s.date} disabled={busy} onChange={(date) => run({ method: 'PATCH', body: { date } }, `Moved to ${nice(date)}`)} options={[...new Set([s.date, ...days])].sort().map((d) => [d, nice(d)])} /></Field>}
      <div className="row wrap">
        {s.video && <Btn kind="primary" to={videoLink(s.video)}>Open video</Btn>}
        {s.video && <Btn disabled={busy} onClick={() => run({ method: 'PATCH', body: { video: null } }, 'Taken out of the plan')}>Take out of plan</Btn>}
        {!s.video && <Btn kind="danger" disabled={busy} onClick={() => run({ method: 'DELETE' }, 'Slot removed')}>Remove slot</Btn>}
      </div>
    </Modal>
  );
}

function AddSlot({ p, date, onClose }) {
  const [act, busy] = useAct();
  const add = async (kind) => { if (await act(`/plans/${p.channel}/slots`, { body: { date, kind } }, 'Slot added')) onClose(); };
  return <Modal title={`Add a slot on ${nice(date)}`} onClose={onClose}><p className="muted">This is an extra slot for this day only.</p><div className="row"><Btn disabled={busy} onClick={() => add('short')}>Short</Btn><Btn disabled={busy} onClick={() => add('long')}>Long video</Btn></div></Modal>;
}

function Week({ p, start, n, onSlot, onAdd }) {
  const [act] = useAct();
  const [drag, setDrag] = useState(null);
  const [over, setOver] = useState(null);
  const days = DAYS.map((_, i) => keyOf(dateOf(start, i)));
  const mine = p.items.filter((i) => days.includes(i.date));
  const out = mine.filter((i) => i.video?.status === 'published').length;
  const empty = mine.filter((i) => !i.video).length;
  // The dragged slot can come from another week, so its id travels with the drag.
  const drop = (e, date) => {
    const id = e.dataTransfer.getData('text/slot');
    setOver(null); setDrag(null);
    const s = p.items.find((i) => i._id === id);
    if (!s) return;
    e.preventDefault();
    if (s.date !== date) act(`/plans/${p.channel}/slots/${id}`, { method: 'PATCH', body: { date } }, `Moved to ${nice(date)}`);
  };
  return (
    <section className="card">
      <div className="row between wrap" style={{ marginBottom: 12 }}><h2>{n === 0 ? 'This week' : n === 1 ? 'Next week' : `Week of ${dateOf(start).toLocaleDateString('en-GB', { day: 'numeric', month: 'long' })}`}</h2>
        <span className="muted sm">{mine.length ? [mine.length > empty && count(mine.length - empty, 'video'), out && `${out} published`, empty && `${count(empty, 'empty slot')}`].filter(Boolean).join(' · ') : 'Nothing planned'}</span></div>
      <div className="week">{days.map((date, i) => {
        const past = date < p.today;
        return (
          <div key={date} className={`day ${over === date ? 'over' : ''} ${past ? 'past' : ''} ${date === p.today ? 'today' : ''}`} onDragOver={(e) => { if (past || !e.dataTransfer.types.includes('text/slot')) return; e.preventDefault(); setOver(date); }} onDragLeave={() => setOver(null)} onDrop={(e) => { if (!past) drop(e, date); }}>
            <div className="row between"><p className="eyebrow sec">{date === p.today ? 'Today' : DAYS[i].slice(0, 3)}</p>{!past && <button type="button" className="add" aria-label={`Add a slot on ${nice(date)}`} onClick={() => onAdd(date)}><Plus size={14} /></button>}</div>
            <strong>{dateOf(date).getDate()}</strong>
            {p.festivals.filter((f) => f.date === date).map((f) => <span className="fest" key={f.title}>{f.title}</span>)}
            {mine.filter((s) => s.date === date).map((s) => (
              <button type="button" key={s._id} className={`slot ${s.video ? '' : 'empty'}`} style={{ opacity: drag === s._id ? 0.5 : 1 }} draggable={s.video?.status !== 'published'} onClick={() => onSlot(s)}
                onDragStart={(e) => { setDrag(s._id); e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/slot', s._id); }} onDragEnd={() => { setDrag(null); setOver(null); }}>
                <small>{s.kind === 'short' ? 'Short' : 'Long'}</small>
                {s.video ? <><Art art={s.video.art} label={s.video.title} ratio="16/9" /><b>{s.video.title}</b><Badge s={s.video.status} /></> : <span>Choose a video</span>}
              </button>
            ))}
          </div>
        );
      })}</div>
    </section>
  );
}

const TODO = { ready: 'Upload it', review: 'Check it', draft: 'Read the script and make it', writing: 'The script is being written', working: 'The video is being made', failed: 'Something went wrong' };

function Plan({ p }) {
  const [open, setOpen] = useState(null);
  const [act, busy] = useAct();
  const todo = p.items.filter((i) => i.video?.status !== 'published');
  const late = todo.filter((i) => i.date < p.today);
  const next = todo.find((i) => i.date >= p.today);
  const empty = todo.filter((i) => !i.video).length;
  const slot = open?.slot && p.items.find((i) => i._id === open.slot);
  const fill = async () => { const out = await act(`/plans/${p.channel}/fill`); if (out) toast(out.filled ? `${count(out.filled, 'video')} added to your plan` : 'You have no more unfinished videos that fit the empty slots', !out.filled); };
  const close = () => setOpen(null);
  const pick = (s) => setOpen({ slot: s._id });
  return (
    <div className="stack">
      {late.length > 0 && <Banner tone="warn" art={late[0].video.art} label={late[0].video.title} title={`${count(late.length, 'video')} not published on the planned day`} sub={late.map((i) => i.video.title).join(' · ')}><Btn onClick={() => pick(late[0])}>{late.length > 1 ? 'Move the first' : 'Pick a new day'}</Btn></Banner>}
      <section className="card row wrap ep">
        {next?.video && <Art art={next.video.art} label={next.video.title} style={{ width: 92, height: 53, flex: 'none' }} />}
        <Text title={next ? `Next: ${next.video?.title ?? `${next.kind === 'short' ? 'a Short' : 'a long video'}, not chosen yet`}` : 'Nothing left to publish'} sub={next ? [`${next.date === p.today ? 'Today' : nice(next.date)} at ${p.time}`, next.video && TODO[next.video.status]].filter(Boolean).join(' · ') : 'Add a slot on any day below.'} />
        {next && (next.video ? <Btn kind="primary" to={videoLink(next.video)}>Open video</Btn> : <Btn kind="primary" onClick={() => pick(next)}>Choose a video</Btn>)}
        {empty > 0 && <Btn disabled={busy} title="Uses this channel’s unfinished and ready videos" onClick={fill}>Fill empty slots</Btn>}
        <Btn kind="link" onClick={() => setOpen('days')}>Change days</Btn>
      </section>
      {Array.from({ length: p.weeks }, (_, n) => <Week key={n} n={n} p={p} start={keyOf(dateOf(p.start, n * 7))} onSlot={pick} onAdd={(date) => setOpen({ date })} />)}
      {open === 'days' && <Modal title="Publishing days" onClose={close}><Rhythm p={p} onDone={close} /></Modal>}
      {slot && <Slot p={p} s={slot} onClose={close} />}
      {open?.date && <AddSlot p={p} date={open.date} onClose={close} />}
    </div>
  );
}

export default function LaunchPlan() {
  const [params, setParams] = useSearchParams();
  const cq = useGet('/channels');
  const channel = cq.data?.find((c) => c._id === params.get('channel'))?._id ?? cq.data?.[0]?._id;
  const q = useGet(channel && `/plans/${channel}`);
  const many = cq.data?.length > 1;
  return (
    <Page {...HEAD} action={many && <Select className="btn" aria-label="Channel" value={channel} onChange={(c) => setParams({ channel: c })} options={cq.data.map((c) => [c._id, c.name])} />}>
      <Load q={cq}>{(channels) => (!channels.length ? <NeedChannel sub="A plan is made for one channel at a time." /> : (
        <Load q={q}>{(p) => (p.isNew ? <section className="card stack" key={channel}><Text title="When do you want to publish?" sub="The studio lays out four weeks and puts in the videos you already have. You can move everything later." /><Rhythm p={p} /></section> : <Plan key={channel} p={p} />)}</Load>
      ))}</Load>
    </Page>
  );
}
