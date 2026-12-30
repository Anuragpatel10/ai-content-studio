import { useState } from 'react';
import { Navigate, useParams, useSearchParams } from 'react-router';
import { CalendarDays, Lightbulb, Search } from 'lucide-react';
import { fmt, num, useAct, useGet } from '../api.js';
import OtherChannels from './OtherChannels.jsx';
import { Area, Art, Btn, Confirm, Empty, Field, Input, Load, Modal, NeedChannel, Page, Select, Tabs, Text, toast } from '../ui.jsx';

const TABS = { inbox: 'Ideas', calendar: 'Festivals and dates', searches: 'Searches', 'what-works': 'What works', channels: 'Other channels', research: 'Questions' };
const AI = ['Claude', 'Codex', 'AI'];
/** Opens the Ideas tab with the question to the AI filled in. */
export const askLink = (about, channel) => `/ideas?${new URLSearchParams({ about: about.slice(0, 200), ...(channel && { channel }) })}`;
const makeLink = (i) => `/videos/new?${new URLSearchParams({ title: i.topic ?? i.title, ...(i.why && i.source !== 'YouTube search' && { why: i.why }), format: i.format ?? 'long', ...(i.channel && { channel: i.channel._id ?? i.channel }), ...(i.kind === 'idea' && i._id && { idea: i._id }) })}`;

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

/** Add an idea or a question, or change `i`. */
function IdeaForm({ kind = 'idea', i, onClose }) {
  const { data: channels = [] } = useGet('/channels');
  const [f, setF] = useState({ title: i?.title ?? '', why: i?.why ?? '', channel: i?.channel?._id ?? '', format: i?.format ?? 'long' });
  const [act, busy] = useAct();
  const set = (k) => (x) => setF({ ...f, [k]: x });
  const ask = kind === 'research';
  const word = ask ? 'question' : 'idea';
  const submit = async (e) => {
    e.preventDefault();
    const ok = i ? await act(`/ideas/${i._id}`, { method: 'PATCH', body: f }, 'Changes saved') : await act('/ideas', { body: { kind, ...f } }, ask ? 'Question added' : 'Idea added');
    if (ok) onClose();
  };
  return (
    <Modal title={i ? `Edit ${word}` : ask ? 'Add a question' : 'Add an idea'} onClose={onClose}>
      <form className="stack tight" onSubmit={submit}>
        <Field label={ask ? 'Question' : 'Topic'}><Input value={f.title} onChange={set('title')} required maxLength={ask ? 200 : 100} /></Field>
        <Field label="Notes (optional)" hint={ask ? undefined : 'They are filled in for the script writer when you make the video.'}><Area rows={3} value={f.why} onChange={set('why')} maxLength={500} /></Field>
        <div className="split">
          <Field label="Channel"><Select value={f.channel} onChange={set('channel')} options={[['', 'Any channel'], ...channels.map((c) => [c._id, c.name])]} /></Field>
          {!ask && <Field label="Format"><Select value={f.format} onChange={set('format')} options={[['long', 'Long-form'], ['short', 'Short']]} /></Field>}
        </div>
        <div><Btn kind="primary" type="submit" disabled={busy || !f.title.trim()}>Save</Btn></div>
      </form>
    </Modal>
  );
}

/** Ask the AI for ideas, about anything or about what the user types. */
function Ask({ channels, running, given, onDone }) {
  const [f, setF] = useState({ about: given.about, channel: channels.some((c) => c._id === given.channel) ? given.channel : '', format: '', count: '3' });
  const [act, busy] = useAct();
  const set = (k) => (x) => setF({ ...f, [k]: x });
  const wait = busy || running;
  const submit = async (e) => {
    e.preventDefault();
    const out = await act('/ideas/run', { body: { ...f, count: Number(f.count) } });
    if (out) { toast(`${out.added} new ${out.added === 1 ? 'idea' : 'ideas'} added`); onDone(); }
  };
  return (
    <form className="card stack tight" onSubmit={submit}>
      <Field label="What should the ideas be about?" hint="Leave it empty to let the AI choose from your channel briefs, earlier videos and coming festivals."><Input value={f.about} onChange={set('about')} maxLength={200} placeholder="जंगल के जानवर, दोस्ती…" /></Field>
      <div className="row wrap">
        {channels.length > 1 && <Select className="btn" aria-label="Channel" value={f.channel} onChange={set('channel')} options={[['', 'All channels'], ...channels.map((c) => [c._id, c.name])]} />}
        <Select className="btn" aria-label="Format" value={f.format} onChange={set('format')} options={[['', 'Long or Short'], ['long', 'Long-form only'], ['short', 'Shorts only']]} />
        <Select className="btn" aria-label="How many" value={f.count} onChange={set('count')} options={['1', '3', '6'].map((n) => [n, `${n} ${n === '1' ? 'idea' : 'ideas'}${channels.length > 1 && !f.channel ? ' per channel' : ''}`])} />
        <Btn kind="primary" type="submit" disabled={wait}>{wait ? 'The AI is thinking…' : 'Get ideas'}</Btn>
      </div>
      {wait && <p className="muted sm" role="status">This usually takes less than half a minute.</p>}
    </form>
  );
}

const SHOW = { open: ['All ideas', ''], saved: ['Saved', '&saved=1'], used: ['Made into a video', '&status=used'], dismissed: ['Dismissed', '&status=dismissed'] };
const NONE = {
  open: ['No ideas yet', 'Ask the AI above, or add your own.'], saved: ['Nothing saved', 'Choose Save on an idea to keep it here.'],
  used: ['No idea used yet', 'An idea moves here when you make a video from it.'], dismissed: ['Nothing dismissed', 'Ideas you dismiss are kept here, so you can bring them back.'],
};

function Cards() {
  const [params, setParams] = useSearchParams();
  const show = SHOW[params.get('show')] ? params.get('show') : 'open';
  const setShow = (k) => setParams(k === 'open' ? {} : { show: k }, { replace: true });
  const given = { about: params.get('about') ?? '', channel: params.get('channel') ?? '' };
  const q = useGet(`/ideas?kind=idea${SHOW[show][1]}`, { refetchInterval: (x) => (x.state.data?.running ? 3000 : false) });
  const channels = useGet('/channels');
  const [only, setOnly] = useState('');
  const [open, setOpen] = useState(null);
  const [edit, setEdit] = useState(null);
  const [gone, setGone] = useState(null);
  const [act, busy] = useAct();
  if (channels.data?.length === 0) return <NeedChannel sub="Ideas are made to fit your channels, so the studio needs at least one." />;
  const mark = (i, body, done) => act(`/ideas/${i._id}`, { method: 'PATCH', body }, done);
  return (
    <div className="stack">
      {channels.data && <Ask key={given.about + given.channel} channels={channels.data} given={given} running={!!q.data?.running} onDone={() => { setOnly(''); setShow('open'); }} />}
      <div className="row wrap">
        <Select className="btn" aria-label="Show" value={show} onChange={setShow} options={Object.entries(SHOW).map(([k, [l]]) => [k, l])} />
        {channels.data?.length > 1 && <Select className="btn" aria-label="Ideas for" value={only} onChange={setOnly} options={[['', 'Every channel'], ...channels.data.map((c) => [c._id, c.name])]} />}
        <span className="grow" />
        {q.data && <Btn kind="link" onClick={() => setOpen('schedule')}>{q.data.run.on ? `Daily ideas: ${q.data.run.time}` : 'Daily ideas: off'}</Btn>}
        <Btn onClick={() => setOpen('add')}>Add your own</Btn>
      </div>
      <Load q={q}>{({ items }) => {
        const list = items.filter((i) => !only || !i.channel || i.channel._id === only);
        if (!list.length) return <Empty icon={Lightbulb} title={only && items.length ? 'No ideas for this channel' : NONE[show][0]} sub={only && items.length ? 'Choose another channel, or ask the AI above.' : NONE[show][1]} />;
        return (
          <div className="grid" style={{ '--n': 2 }}>{list.map((i) => (
            <section className="card stack" key={i._id} style={{ gap: 10, alignContent: 'start' }}>
              <h3 style={{ fontSize: 16 }}>{i.title}</h3>{i.why && <p className="muted">{i.why}</p>}
              <p className="eyebrow sec">{[i.channel?.name, fmt(i.format), i.source === 'You' ? 'Your idea' : i.source, show === 'open' && i.saved && 'Saved'].filter(Boolean).join(' · ')}</p>
              {i.status === 'dismissed' ? <div className="row wrap"><Btn disabled={busy} onClick={() => mark(i, { status: 'open' }, 'Back in your ideas')}>Bring back</Btn></div> : (
                <div className="row wrap"><Btn to={makeLink(i)}>{i.status === 'used' ? 'Make again' : 'Make video'}</Btn>
                  {i.status === 'open' && <>
                    <Btn kind="link" disabled={busy} onClick={() => mark(i, { saved: !i.saved }, i.saved ? 'No longer saved' : 'Saved')}>{i.saved ? 'Unsave' : 'Save'}</Btn>
                    <Btn kind="link" onClick={() => setEdit(i)}>Edit</Btn>
                    {AI.includes(i.source) ? <Btn kind="link" disabled={busy} onClick={() => mark(i, { status: 'dismissed' }, 'Dismissed. The AI will not suggest it again.')}>Dismiss</Btn> : <Btn kind="link" disabled={busy} onClick={() => setGone(i)}>Delete</Btn>}
                  </>}
                </div>)}
            </section>
          ))}</div>
        );
      }}</Load>
      {open === 'schedule' && <Schedule run={q.data.run} onClose={() => setOpen(null)} />}
      {open === 'add' && <IdeaForm onClose={() => setOpen(null)} />}
      {edit && <IdeaForm i={edit} onClose={() => setEdit(null)} />}
      {gone && <Confirm title="Delete this idea?" text={`“${gone.title}” will be deleted.`} yes="Delete idea" busy={busy} onClose={() => setGone(null)} onYes={async () => { await act(`/ideas/${gone._id}`, { method: 'DELETE' }, 'Idea deleted'); setGone(null); }} />}
    </div>
  );
}

function Calendar() {
  const q = useGet('/ideas?kind=date');
  return <Load q={q}>{({ items }) => (
    <section className="card"><h2 style={{ marginBottom: 10 }}>Upcoming dates</h2>
      <div className="list">{items.map((i) => {
        const d = new Date(i.date);
        const days = Math.round((d - new Date().setHours(12, 0, 0, 0)) / 864e5);
        return <div className="row wrap ep" key={i._id}><CalendarDays size={17} color="var(--amber)" style={{ marginRight: 2, flex: 'none' }} /><Text title={`${d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }).toUpperCase()} · ${i.title}${i.moves ? '\u00a0*' : ''}`} sub={`${i.why} · ${days <= 0 ? 'Today' : days === 1 ? 'Tomorrow' : `In ${days} days`}`} /><Btn kind="link" to={askLink(i.title)}>Get ideas</Btn><Btn to={makeLink(i)}>Make video</Btn></div>;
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
      {term && <Load q={q}>{({ items }) => (items.length ? <><div className="list last">{items.map((s) => { const has = kept.includes(s); return <div className="row" key={s}><Text title={s} /><Btn kind="link" to={makeLink({ title: s })}>Make video</Btn><Btn disabled={busy || has} onClick={async () => { if (await act('/ideas', { body: { title: s, why: `Suggested by YouTube search for “${term}”.`, source: 'YouTube search' } }, 'Saved to your ideas')) setKept([...kept, s]); }}>{has ? 'Saved' : 'Save idea'}</Btn></div>; })}</div><div><Btn to={askLink(term)}>Get AI ideas about “{term}”</Btn></div></> : <p className="muted">YouTube has no suggestions for these words. Try fewer or simpler words.</p>)}</Load>}
    </section>
  );
}

function Works() {
  const q = useGet('/patterns', { retry: false });
  const link = <Empty title="Link a YouTube channel to see what works" sub="The studio compares the public view counts of your latest videos. Nothing is shown until there are real numbers."><Btn kind="primary" to="/channels">Open channels</Btn></Empty>;
  return <Load q={q}>{(p) => (!p.connected ? link : (
    <div className="stack"><p className="muted sm">Which topics, titles, thumbnails and lengths do better? <Btn kind="link" to="/analytics/what-works">Compare them in Analytics</Btn></p>{p.channels.map(({ channel, basedOn, median, top }) => (
      <section className="card" key={channel._id}><h2>{channel.name}</h2>
        {top.length ? <>
          <p className="muted sm" style={{ margin: '6px 0 10px' }}>Videos above this channel’s usual {num(median)} views, from its latest {basedOn} public videos. Older videos have had more time to collect views.</p>
          <div className="list">{top.map((v) => <div className="row wrap" key={v.ytId}><Art art={v.thumb} label={v.title} style={{ width: 92, height: 53, flex: 'none' }} /><Text title={v.title} sub={`${num(v.views)} views · ${v.times}× the usual`} /><Btn kind="link" to={askLink(`Topics like my video “${v.title}”, but new`, channel._id)}>More like this</Btn><a className="btn link" href={v.url} target="_blank" rel="noreferrer">Watch</a></div>)}</div>
        </> : <p className="muted" style={{ marginTop: 8 }}>{basedOn < p.enough ? `Not enough to compare yet: ${basedOn} of the ${p.enough} public videos needed.` : 'No video stands out from the others yet.'}</p>}
      </section>
    ))}</div>
  ))}</Load>;
}

function Research() {
  const q = useGet('/ideas?kind=research');
  const [add, setAdd] = useState(false);
  const [edit, setEdit] = useState(null);
  const [gone, setGone] = useState(null);
  const [act, busy] = useAct();
  return <Load q={q}>{({ items }) => (
    <>
      {items.length ? (
        <section className="card"><div className="row between" style={{ marginBottom: 10 }}><h2>Your questions</h2><Btn onClick={() => setAdd(true)}>Add question</Btn></div>
          <div className="list">{items.map((i) => <div className="row wrap ep" key={i._id}><Text title={i.title} sub={[i.why, i.channel?.name].filter(Boolean).join(' · ')} /><Btn to={askLink(i.title, i.channel?._id)}>Get ideas</Btn><Btn to={makeLink(i)}>Make video</Btn><Btn kind="link" onClick={() => setEdit(i)}>Edit</Btn><Btn kind="link" onClick={() => setGone(i)}>Delete</Btn></div>)}</div>
        </section>
      ) : <Empty icon={Search} title="No questions yet" sub="Write down what viewers ask, or things to check. You can then ask the AI for ideas that answer them."><Btn kind="primary" onClick={() => setAdd(true)}>Add a question</Btn></Empty>}
      {add && <IdeaForm kind="research" onClose={() => setAdd(false)} />}
      {edit && <IdeaForm kind="research" i={edit} onClose={() => setEdit(null)} />}
      {gone && <Confirm title="Delete this question?" text={`“${gone.title}” will be deleted.`} yes="Delete question" busy={busy} onClose={() => setGone(null)} onYes={async () => { await act(`/ideas/${gone._id}`, { method: 'DELETE' }, 'Question deleted'); setGone(null); }} />}
    </>
  )}</Load>;
}

export default function Ideas() {
  const { tab = 'inbox' } = useParams();
  if (tab === 'trends') return <Navigate to="/ideas/searches" replace />;
  if (tab === 'bank') return <Navigate to="/ideas?show=saved" replace />;
  if (!TABS[tab]) return <Navigate to="/ideas" replace />;
  const View = { calendar: Calendar, searches: Searches, 'what-works': Works, channels: OtherChannels, research: Research }[tab];
  return (
    <Page crumb={`Ideas / ${TABS[tab]}`} eyebrow="Plan / Story discovery" title="Ideas" sub="Find your next topic. Say what you want, or start from a festival, a search or a viewer’s question.">
      <Tabs items={Object.entries(TABS).map(([k, l]) => [k === 'inbox' ? '/ideas' : `/ideas/${k}`, l, k === tab])} />
      {View ? <View /> : <Cards />}
    </Page>
  );
}
