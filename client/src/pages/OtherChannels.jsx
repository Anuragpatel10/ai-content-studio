import { useState } from 'react';
import { Plus, RefreshCw, Users } from 'lucide-react';
import { num, useAct, useGet } from '../api.js';
import { Badge, Btn, Confirm, Empty, Field, Input, Load, NeedChannel, Select, Text, Thumb } from '../ui.jsx';
import { askLink } from './Ideas.jsx';

const SURE = { clear: ['ready', 'Clear'], hint: ['review', 'Only a hint'], none: ['draft', 'No real difference'] };
const n = (c, w) => `${num(c)} ${w}${c === 1 ? '' : 's'}`;
const day = (d) => new Date(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });

function Follow({ channel, full, most }) {
  const [url, setUrl] = useState('');
  const [act, busy] = useAct();
  const submit = async (e) => { e.preventDefault(); if (await act('/rivals', { body: { channel, url: url.trim() } }, 'Channel added')) setUrl(''); };
  return (
    <form className="stack tight" onSubmit={submit}>
      <Field label="Follow a public channel" hint={full ? `${most} is the most. Remove one to add another.` : 'Its handle or address. Choose channels of about your size, for the same viewers. They are not told.'}><Input value={url} onChange={setUrl} maxLength={200} disabled={full} placeholder="@channelname" /></Field>
      <div><Btn type="submit" kind="primary" disabled={busy || full || !url.trim()}><Plus size={15} />{busy ? 'Looking…' : 'Follow'}</Btn></div>
    </form>
  );
}

function Topic({ t, channel }) {
  return (
    <div className="row wrap ep">
      <Text title={`“${t.words}”: ${t.times}× the usual views`} sub={`${n(t.videos, 'video')} on ${n(t.channels, 'channel')}. For example “${t.examples[0].title}”, ${t.examples[0].by}.`} />
      <Badge s={SURE[t.sure][0]}>{SURE[t.sure][1]}</Badge>
      <Btn to={askLink(`The topic “${t.words}”, with a new story or angle of our own`, channel)}>Get ideas</Btn>
    </div>
  );
}

function Results({ d, channel }) {
  const good = d.topics.filter((t) => t.sure !== 'none' && t.times > 1); const gaps = good.filter((t) => !t.mine); const made = good.filter((t) => t.mine);
  const ready = d.rivals.filter((r) => r.measured >= d.few).length;
  if (!d.measured) return <p className="muted">Nothing to compare yet. A channel needs {d.few} public videos that are at least two days old, and one from the last {d.days} days.</p>;
  return (
    <>
      <section className="card"><h2 style={{ marginBottom: 4 }}>Topics you have not made</h2>
        <p className="muted sm" style={{ marginBottom: 10 }}>They do well now on more than one of these channels, and none of your {n(d.own, 'title')} here has the words.</p>
        {gaps.length ? <div className="list last">{gaps.slice(0, 8).map((t) => <Topic key={t.words} t={t} channel={channel} />)}</div>
          : <p>{ready < 2 ? 'Follow at least two channels with enough videos, so that a topic can be told from the name of a series.' : 'No new topic does clearly better on several of them. The list at the end shows every topic they share, and which you have.'}</p>}
        {gaps.some((t) => t.sure === 'hint') && <p className="note" style={{ marginTop: 12 }}>A hint can be luck, because many words are compared at once.</p>}
      </section>
      {made.length > 0 && <section className="card"><h2 style={{ marginBottom: 10 }}>Topics you have, and that do well there too</h2><div className="list last">{made.slice(0, 8).map((t) => <Topic key={t.words} t={t} channel={channel} />)}</div></section>}
      <section className="card"><h2 style={{ marginBottom: 4 }}>Doing unusually well</h2>
        <p className="muted sm" style={{ marginBottom: 10 }}>From the last {d.days} days, against what is usual on the same channel for a video of its age.</p>
        {d.hits.length ? <div className="list last">{d.hits.map((v) => (
          <div className="row wrap ep" key={`${v.by}${v.ytId}`}><span style={{ width: 92, flex: 'none' }}><Thumb art={v.thumb} label={v.title} size="100%" /></span>
            <Text title={v.title} sub={`${v.by} · ${v.times}× the usual · ${n(v.views, 'view')} · ${day(v.publishedAt)}${v.short ? ' · Short' : ''}`} />
            <Btn kind="link" to={askLink(`The subject of “${v.title.slice(0, 110)}”, with a new story or angle of our own`, channel)}>Get ideas</Btn><a className="btn link" href={v.url} target="_blank" rel="noreferrer">Watch</a></div>))}</div>
          : <p className="muted">No video stands out now.</p>}
      </section>
      {d.topics.length > 0 && <section className="card"><details open={!gaps.length}><summary>Every shared topic compared <span className="muted sm">({d.topics.length})</span></summary>
        <div className="scroll"><table className="table"><thead><tr><th>Words</th><th className="n">Videos</th><th className="n">Views</th><th className="n">Yours</th><th>Difference</th></tr></thead>
          <tbody>{d.topics.map((t) => <tr key={t.words}><td>{t.words}</td><td className="n">{t.videos}</td><td className="n">{t.times}×</td><td className="n">{t.mine}</td><td>{SURE[t.sure][1]}</td></tr>)}</tbody></table></div></details></section>}
    </>
  );
}

function One({ channel }) {
  const q = useGet(`/rivals?channel=${channel}`);
  const [gone, setGone] = useState(null);
  const [act, busy] = useAct();
  return <Load q={q}>{(d) => (
    <div className="stack">
      <section className="card stack">
        <Follow channel={channel} full={d.rivals.length >= d.most} most={d.most} />
        {d.rivals.length > 0 && <div className="stack tight"><div className="row between wrap"><h2>Followed</h2><Btn disabled={busy} onClick={() => act('/rivals/check', { body: { channel } }, 'Numbers read again')}><RefreshCw size={15} />Check now</Btn></div>
          <div className="list last">{d.rivals.map((r) => (
            <div className="row wrap ep" key={r._id}><Text title={r.title} sub={r.error ? `Last check failed: ${r.error}` : r.measured < d.few ? `${r.measured} of the ${d.few} videos needed so far` : `${n(r.videos, 'video')} known, the last from ${day(r.lastAt)}`} />
              <a className="btn link" href={r.url} target="_blank" rel="noreferrer">Open</a><Btn kind="link" disabled={busy} onClick={() => setGone(r)}>Remove</Btn></div>))}</div></div>}
      </section>
      {d.rivals.length ? <Results d={d} channel={channel} /> : <Empty icon={Users} title="No channel followed yet" sub="Add two or more channels like yours. The studio then compares their public titles and views." />}
      <p className="muted sm">Public titles and views only, from the latest 15 videos of each channel and those seen earlier. The same word in another script or language counts as another topic. Take the subject, not the story: titles, pictures and scripts of others are theirs.</p>
      {gone && <Confirm title="Stop following?" text={`${gone.title} and its numbers are removed from the studio. Nothing changes on YouTube.`} yes="Remove" busy={busy} onClose={() => setGone(null)} onYes={async () => { await act(`/rivals/${gone._id}`, { method: 'DELETE' }, 'Channel removed'); setGone(null); }} />}
    </div>
  )}</Load>;
}

/** Public channels of others, followed for one channel of yours. */
export default function OtherChannels() {
  const q = useGet('/channels');
  const [pick, setPick] = useState('');
  return <Load q={q}>{(list) => {
    if (!list.length) return <NeedChannel sub="Other channels are compared with one of yours." />;
    const channel = list.some((c) => c._id === pick) ? pick : list[0]._id;
    return <div className="stack">{list.length > 1 && <div><Select className="btn" aria-label="For which of your channels" value={channel} onChange={setPick} options={list.map((c) => [c._id, c.name])} /></div>}<One key={channel} channel={channel} /></div>;
  }}</Load>;
}
