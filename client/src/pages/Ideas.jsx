import { useState } from 'react';
import { Navigate, useParams } from 'react-router';
import { CalendarDays, Lightbulb, Search } from 'lucide-react';
import { fmt, num, useAct, useGet } from '../api.js';
import { Area, Art, Btn, Confirm, Empty, Field, Input, Load, Modal, NeedChannel, Page, Select, Tabs, Text } from '../ui.jsx';

const TABS = { inbox: 'Inbox', calendar: 'Calendar', searches: 'Searches', bank: 'Idea bank', 'what-works': 'What works', research: 'Research' };
const makeLink = (i) => `/videos/new?${new URLSearchParams({ title: i.topic ?? i.title, ...(i.why && { why: i.why }), format: i.format ?? 'long', ...(i.channel && { channel: i.channel._id ?? i.channel }), ...(i.kind === 'idea' && i._id && { idea: i._id }) })}`;

function Schedule({ run, onClose }) {
  const [on, setOn] = useState(run.on ? 'on' : 'off');
  const [time, setTime] = useState(run.time);
  const [act, busy] = useAct();
  return (
    <Modal title="Daily ideas" onClose={onClose}>
      <form className="stack tight" onSubmit={async (e) => { e.preventDefault(); if (await act('/settings', { method: 'PATCH', body: { ideaRun: { on: on === 'on', time } } }, 'Schedule saved')) onClose(); }}>
        <Field label="Status"><Select value={on} onChange={setOn} options={[['on', 'On'], ['off', 'Off']]} /></Field>
        <Field label="Every day at" hint="Only while the studio is running. Each run uses a little of your AI usage limits."><Input type="time" value={time} onChange={setTime} required /></Field>
        <div className="row"><Btn kind="primary" type="submit" disabled={busy}>Save schedule</Btn></div>
      </form>
    </Modal>
  );
}

function Add({ kind, onClose }) {
  const { data: channels = [] } = useGet('/channels');
  const [f, setF] = useState({ title: '', why: '', channel: '', format: 'long' });
  const [act, busy] = useAct();
  const set = (k) => (x) => setF({ ...f, [k]: x });
  const ask = kind === 'research';
  return (
    <Modal title={ask ? 'Add a question' : 'Add an idea'} onClose={onClose}>
      <form className="stack tight" onSubmit={async (e) => { e.preventDefault(); if (await act('/ideas', { body: { kind, ...f } }, ask ? 'Question added' : 'Idea added')) onClose(); }}>
        <Field label={ask ? 'Question' : 'Topic'}><Input value={f.title} onChange={set('title')} required maxLength={ask ? 200 : 100} /></Field>
        <Field label="Notes (optional)"><Area value={f.why} onChange={set('why')} maxLength={500} /></Field>
        <div className="split">
          <Field label="Channel"><Select value={f.channel} onChange={set('channel')} options={[['', 'Any channel'], ...channels.map((c) => [c._id, c.name])]} /></Field>
          {!ask && <Field label="Format"><Select value={f.format} onChange={set('format')} options={[['long', 'Long-form'], ['short', 'Short']]} /></Field>}
        </div>
        <div><Btn kind="primary" type="submit" disabled={busy || !f.title.trim()}>Save</Btn></div>
      </form>
    </Modal>
  );
}

function Cards({ bank }) {
  const q = useGet(`/ideas?kind=idea${bank ? '&saved=1' : ''}`, { refetchInterval: (x) => (x.state.data?.running ? 3000 : false) });
  const channels = useGet('/channels');
  const [open, setOpen] = useState(null);
  const [gone, setGone] = useState(null);
  const [act, busy] = useAct();
  const [asking, setAsking] = useState(false);
  if (channels.data?.length === 0) return <NeedChannel sub="Ideas are made to fit your channels, so the studio needs at least one." />;
  return <Load q={q}>{({ items, run, running }) => {
    const wait = asking || running;
    const ask = async () => { setAsking(true); const r = await act('/ideas/run', {}, 'New ideas added'); setAsking(false); return r; };
    const askBtn = (kind) => <Btn kind={kind} disabled={busy || wait} onClick={ask}>{wait ? 'The AI is thinking…' : 'Get ideas now'}</Btn>;
    return (
      <div className="stack">
        <section className="card row wrap ep"><Lightbulb size={17} color="var(--amber)" style={{ marginRight: 2 }} /><Text title="Daily ideas from AI" sub={run.on ? `On · Every day at ${run.time}, while the studio is running` : 'Off'} />{askBtn('link')}<Btn onClick={() => setOpen('schedule')}>Edit schedule</Btn><Btn onClick={() => setOpen('add')}>Add your own</Btn></section>
        {items.length ? (
          <div className="grid" style={{ '--n': 2 }}>{items.map((i, n) => (
            <section className="card stack" key={i._id} style={{ gap: 10, ...(n === items.length - 1 && n % 2 === 0 && { gridColumn: '1 / -1' }) }}>
              <h3 style={{ fontSize: 16 }}>{i.title}</h3>{i.why && <p className="muted">{i.why}</p>}
              <p className="eyebrow sec">{[i.channel?.name, fmt(i.format), i.source === 'You' ? 'Your idea' : i.source].filter(Boolean).join(' · ')}</p>
              <div className="row wrap"><Btn to={makeLink(i)}>Make video</Btn>
                {!i.saved && <Btn kind="link" disabled={busy} onClick={() => act(`/ideas/${i._id}`, { method: 'PATCH', body: { saved: true } }, 'Saved to the idea bank')}>Save</Btn>}
                {['Claude', 'Codex', 'AI'].includes(i.source) ? <Btn kind="link" disabled={busy} onClick={() => act(`/ideas/${i._id}`, { method: 'PATCH', body: { status: 'dismissed' } }, 'Dismissed. The AI will not suggest it again.')}>Dismiss</Btn> : <Btn kind="link" disabled={busy} onClick={() => setGone(i)}>Delete</Btn>}
              </div>
            </section>
          ))}</div>
        ) : bank ? <Empty icon={Lightbulb} title="Your idea bank is empty" sub="Save ideas here from the inbox or Searches, or add your own."><Btn kind="primary" onClick={() => setOpen('add')}>Add an idea</Btn><Btn to="/ideas">Open inbox</Btn></Empty>
          : <Empty icon={Lightbulb} title="No ideas yet" sub="The AI reads your channel briefs, earlier videos and coming festivals, then suggests topics. It usually takes less than half a minute.">{askBtn('primary')}</Empty>}
        {open === 'schedule' && <Schedule run={run} onClose={() => setOpen(null)} />}
        {open === 'add' && <Add kind="idea" onClose={() => setOpen(null)} />}
        {gone && <Confirm title="Delete this idea?" text={`“${gone.title}” will be deleted.`} yes="Delete idea" busy={busy} onClose={() => setGone(null)} onYes={async () => { await act(`/ideas/${gone._id}`, { method: 'DELETE' }, 'Idea deleted'); setGone(null); }} />}
      </div>
    );
  }}</Load>;
}

function Calendar() {
  const q = useGet('/ideas?kind=date');
  return <Load q={q}>{({ items }) => (
    <section className="card"><h2 style={{ marginBottom: 10 }}>Upcoming dates</h2>
      <div className="list">{items.map((i) => {
        const d = new Date(i.date);
        const days = Math.round((d - new Date().setHours(12, 0, 0, 0)) / 864e5);
        return <div className="row" key={i._id}><CalendarDays size={17} color="var(--amber)" style={{ marginRight: 2, flex: 'none' }} /><Text title={`${d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }).toUpperCase()} · ${i.title}${i.moves ? '\u00a0*' : ''}`} sub={`${i.why} · ${days <= 0 ? 'Today' : days === 1 ? 'Tomorrow' : `In ${days} days`}`} /><Btn to={makeLink(i)}>Make video</Btn></div>;
      })}</div>
      <p className="muted sm" style={{ marginTop: 12 }}>* Follows the lunar or solar calendar. The date can differ by a day in your region, so check a local panchang.</p>
    </section>
  )}</Load>;
}

function Searches() {
  const [text, setText] = useState('');
  const [term, setTerm] = useState('');
  const q = useGet(term && `/searches?q=${encodeURIComponent(term)}`, { staleTime: 3600_000, retry: false });
  const [act, busy] = useAct();
  const [kept, setKept] = useState([]);
  return (
    <section className="card stack tight">
      <Text title="What people type on YouTube" sub="Suggestions from YouTube’s own search box for India. YouTube does not say how often each one is searched. Your words are sent to Google." />
      <form className="row wrap" onSubmit={(e) => { e.preventDefault(); setTerm(text.trim()); }}><div className="grow"><Input aria-label="Search words" value={text} onChange={setText} maxLength={80} placeholder="हिंदी कहानी" /></div><Btn kind="primary" type="submit" disabled={!text.trim() || q.isFetching}><Search size={15} />{q.isFetching ? 'Looking…' : 'Look up'}</Btn></form>
      {term && <Load q={q}>{({ items }) => (items.length ? <div className="list last">{items.map((s) => { const has = kept.includes(s); return <div className="row" key={s}><Text title={s} /><Btn kind="link" to={makeLink({ title: s })}>Make video</Btn><Btn disabled={busy || has} onClick={async () => { if (await act('/ideas', { body: { title: s, why: `Suggested by YouTube search for “${term}”.`, source: 'YouTube search' } }, 'Saved to the idea bank')) setKept([...kept, s]); }}>{has ? 'Saved' : 'Save idea'}</Btn></div>; })}</div> : <p className="muted">YouTube has no suggestions for these words. Try fewer or simpler words.</p>)}</Load>}
    </section>
  );
}

function Works() {
  const q = useGet('/patterns', { retry: false });
  const link = <Empty title="Link a YouTube channel to see what works" sub="The studio compares the public view counts of your latest videos. Nothing is shown until there are real numbers."><Btn kind="primary" to="/channels">Open channels</Btn></Empty>;
  return <Load q={q}>{(p) => (!p.connected ? link : (
    <div className="stack">{p.channels.map(({ channel, basedOn, median, top }) => (
      <section className="card" key={channel._id}><h2>{channel.name}</h2>
        {top.length ? <>
          <p className="muted sm" style={{ margin: '6px 0 10px' }}>Videos above this channel’s usual {num(median)} views, from its latest {basedOn} public videos. Older videos have had more time to collect views.</p>
          <div className="list">{top.map((v) => <div className="row wrap" key={v.ytId}><Art art={v.thumb} label={v.title} style={{ width: 92, height: 53, flex: 'none' }} /><Text title={v.title} sub={`${num(v.views)} views · ${v.times}× the usual`} /><a className="btn link" href={v.url} target="_blank" rel="noreferrer">Watch</a></div>)}</div>
        </> : <p className="muted" style={{ marginTop: 8 }}>{basedOn < p.enough ? `Not enough to compare yet: ${basedOn} of the ${p.enough} public videos needed.` : 'No video stands out from the others yet.'}</p>}
      </section>
    ))}</div>
  ))}</Load>;
}

function Research() {
  const q = useGet('/ideas?kind=research');
  const [add, setAdd] = useState(false);
  const [gone, setGone] = useState(null);
  const [act, busy] = useAct();
  return <Load q={q}>{({ items }) => (
    <>
      {items.length ? (
        <section className="card"><div className="row between" style={{ marginBottom: 10 }}><h2>Your questions</h2><Btn onClick={() => setAdd(true)}>Add question</Btn></div>
          <div className="list">{items.map((i) => <div className="row wrap" key={i._id}><Text title={i.title} sub={[i.why, i.channel?.name].filter(Boolean).join(' · ')} /><Btn to={makeLink(i)}>Make video</Btn><Btn kind="link" onClick={() => setGone(i)}>Delete</Btn></div>)}</div>
        </section>
      ) : <Empty icon={Search} title="No research questions yet" sub="Write down questions from viewers, or things to check before you make a video."><Btn kind="primary" onClick={() => setAdd(true)}>Add a question</Btn></Empty>}
      {add && <Add kind="research" onClose={() => setAdd(false)} />}
      {gone && <Confirm title="Delete this question?" text={`“${gone.title}” will be deleted.`} yes="Delete question" busy={busy} onClose={() => setGone(null)} onYes={async () => { await act(`/ideas/${gone._id}`, { method: 'DELETE' }, 'Question deleted'); setGone(null); }} />}
    </>
  )}</Load>;
}

export default function Ideas() {
  const { tab = 'inbox' } = useParams();
  if (tab === 'trends') return <Navigate to="/ideas/searches" replace />;
  if (!TABS[tab]) return <Navigate to="/ideas" replace />;
  const View = { calendar: Calendar, searches: Searches, 'what-works': Works, research: Research }[tab];
  return (
    <Page crumb={`Ideas / ${TABS[tab]}`} eyebrow="Plan / Story discovery" title="Ideas" sub="Find your next Hindi video and see why it could work.">
      <Tabs items={Object.entries(TABS).map(([k, l]) => [k === 'inbox' ? '/ideas' : `/ideas/${k}`, l, k === tab])} />
      {View ? <View /> : <Cards key={tab} bank={tab === 'bank'} />}
    </Page>
  );
}
