import { Clock, Image, Tag, Type } from 'lucide-react';
import { num, useGet } from '../api.js';
import { Badge, Btn, Empty, Load, Text, Thumb } from '../ui.jsx';

const GROUPS = { topic: ['Topics', Tag, 'Words that several titles share, and kinds of video made in the studio.'], title: ['Titles', Type, 'How the title is written.'], thumbnail: ['Thumbnails', Image, 'Light and colours of the picture.'], length: ['Length', Clock, 'Shorts, long videos and how long they are.'] };
const SURE = { clear: ['ready', 'Clear'], hint: ['review', 'Only a hint'], none: ['draft', 'No real difference'] };
const n = (c, w) => `${num(c)} ${w}${c === 1 ? '' : 's'}`;
export const said = (t) => (t.times === 1 ? 'about the same views as' : t.times > 1 ? `${t.times}× the views of` : t.times > 0 ? `only ${t.times}× the views of` : 'far fewer views than');
/** Topics and the light and colours of the pictures can shape a creative brief. Title and length are the person's own choice. */
export const forBrief = (t) => ['topic', 'thumbnail'].includes(t.group);
export const lessonText = (t) => `${{ topic: 'Topic', title: 'Title', thumbnail: 'Thumbnail', length: 'Length' }[t.group]} ${t.label[0].toLowerCase()}${t.label.slice(1)}: ${said(t)} the others (${n(t.videos, 'video')} against ${num(t.others)})`;
const similar = (about, channel) => `/ideas?${new URLSearchParams({ about: about.slice(0, 200), channel })}`;

function Finding({ t, channel }) {
  const [title, Icon] = GROUPS[t.group]; const good = t.times > 1; const [state, word] = SURE[t.sure];
  return (
    <div className="row wrap ep">
      <span className="icon-box" style={{ color: 'var(--sec)' }}><Icon size={17} aria-label={title} /></span>
      <Text title={`${t.label}: ${said(t)} the others`} sub={`${n(t.videos, 'video')} compared with ${num(t.others)} (${t.other.toLowerCase()}). For example “${t.examples[0].title}”.`} />
      <Badge s={state}>{word}</Badge>
      {good && t.group === 'topic' && <Btn to={similar(`New topics like ${t.label}, which does well on my channel`, channel)}>Get similar ideas</Btn>}
    </div>
  );
}

function Channel({ c, need, young, many }) {
  const found = c.traits.filter((t) => t.sure !== 'none');
  if (c.measured < need) return (
    <section className="card stack tight"><h2>{many ? c.channel.name : 'Not enough videos yet'}</h2>
      <p className="muted">{c.measured} of the {need} public videos needed so far. A video counts {young} days after it went public, because the first hours say little.</p></section>
  );
  return (
    <div className="stack">
      {many && <h2>{c.channel.name}</h2>}
      <section className="card"><h2 style={{ marginBottom: 4 }}>What stands out</h2>
        <p className="muted sm" style={{ marginBottom: 10 }}>From {n(c.measured, 'public video')}. Each is compared with what is usual on this channel for a video of its age.</p>
        {found.length ? <div className="list last">{found.map((t) => <Finding key={t.key} t={t} channel={c.channel._id} />)}</div>
          : <p>Nothing stands out clearly. Your videos do about equally well whatever their topic, title, thumbnail or length, or there are too few to tell.</p>}
        {found.some((t) => t.sure === 'hint') && <p className="note" style={{ marginTop: 12 }}>A hint can be luck, because many things are compared at once. Try it in a few more videos before you rely on it.</p>}
      </section>
      <section className="card"><h2 style={{ marginBottom: 10 }}>Best for their age</h2>
        <div className="list last">{c.best.map((v) => <div className="row wrap ep" key={v.ytId}><span style={{ width: 92, flex: 'none' }}><Thumb art={v.thumb} label={v.title} size="100%" /></span><Text title={v.title} sub={`${n(v.views, 'view')} · ${v.times}× the usual for its age`} /><Btn kind="link" to={similar(`Topics like my video “${v.title}”, but new`, c.channel._id)}>More like this</Btn></div>)}</div>
      </section>
      <section className="card stack tight"><h2>Everything compared</h2>
        {Object.entries(GROUPS).map(([k, [title, , sub]]) => { const l = c.traits.filter((t) => t.group === k); return (
          <details key={k}><summary>{title} <span className="muted sm">({l.length})</span></summary>
            <p className="muted sm">{sub} Views: against those of the other videos.</p>
            {l.length ? <div className="scroll"><table className="table"><thead><tr><th>Videos with</th><th className="n">Videos</th><th className="n">Views</th><th>Difference</th></tr></thead>
              <tbody>{l.map((t) => <tr key={t.key}><td>{t.label}</td><td className="n">{t.videos} of {t.videos + t.others}</td><td className="n">{t.times}×</td><td>{SURE[t.sure][1]}</td></tr>)}</tbody></table></div>
              : <p className="muted">{c.waiting && ['thumbnail', 'length'].includes(k) ? 'Still being read from YouTube.' : 'Nothing to compare: at least three videos must have it, and three must not.'}</p>}
          </details>); })}
        {c.waiting > 0 && <p className="muted sm">Length or thumbnail of {n(c.waiting, 'video')} is not read yet. It follows with the next checks.</p>}
      </section>
    </div>
  );
}

/** What the videos that did well have in common, for one linked channel or each of them. */
export default function WhatWorks({ channel }) {
  const q = useGet(`/what-works?channel=${channel}`, { refetchInterval: (x) => (x.state.data?.channels.some((c) => c.waiting) ? 10_000 : false) }); // lengths and thumbnails arrive one by one
  return <Load q={q}>{(w) => (!w.channels.length ? <Empty icon={Tag} title="No linked channel" sub="Link a channel to compare its videos." /> : (
    <div className="stack">
      {w.channels.map((c) => <Channel key={c.channel._id} c={c} need={w.need} young={w.young} many={w.channels.length > 1} />)}
      <p className="muted sm">Public views only. They show what goes together with more views, not why. How long people watch, and where they leave, is known only after a YouTube sign-in.</p>
    </div>
  ))}</Load>;
}
