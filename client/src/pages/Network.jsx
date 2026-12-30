import { useState } from 'react';
import { Link } from 'react-router';
import { Check, Circle, Volume2 } from 'lucide-react';
import { say, useAct, useGet } from '../api.js';
import { Btn, Confirm, Empty, Field, Input, Load, Page, Text, Thumb, toast, useForm } from '../ui.jsx';
import { NARRATORS } from '../looks.js';
import { nextStep, planned } from './Channels.jsx';

/** What a channel can have set up: name, whether it is there, where to do it. */
const SETUP = [
  ['Brief', (c) => !!c.brief, (c) => `/channels/${c._id}`],
  ['Look', (c) => !!c.look, (c) => `/channels/${c._id}`],
  ['YouTube', (c) => c.connected, (c) => (c.connected ? `/channels/${c._id}` : `/analytics?channel=${c._id}`)],
  ['Next video', (c) => !!c.next, (c) => `/launch-plan?channel=${c._id}`],
];

function ChannelRow({ c }) {
  const [what, label, to] = nextStep(c);
  return (
    <div className="net-row">
      <Link to={`/channels/${c._id}`} aria-hidden tabIndex={-1}><Thumb art={c.art || c.cover} label={c.name} size="100%" /></Link>
      <div>
        <h3><Link to={`/channels/${c._id}`}>{c.name}</Link></h3>
        <p className="muted sm">{what}{c.videos > 0 && ` · ${c.published} of ${c.videos} ${c.videos === 1 ? 'video' : 'videos'} published`}</p>
        <p className="muted sm">Next out: {planned(c.next)}</p>
        <div className="ticks">{SETUP.map(([name, has, link]) => { const ok = has(c); return <Link key={name} to={link(c)} className={ok ? 'ok' : ''} aria-label={`${name}: ${ok ? 'done' : 'missing'}`}>{ok ? <Check size={13} /> : <Circle size={11} />}{name}</Link>; })}</div>
      </div>
      <Btn to={to}>{label}</Btn>
    </div>
  );
}

const HINDI = /\p{Script=Devanagari}/u;
const same = (a, b) => a.trim().normalize('NFC').toLowerCase() === b.trim().normalize('NFC').toLowerCase();

/** Words the voices say wrongly, and how they should sound. */
function Words({ words }) {
  const none = { word: '', say: '' };
  const [f, setF] = useState(none);
  const [was, setWas] = useState(null); // the word being changed
  const [gone, setGone] = useState(null);
  const [playing, setPlaying] = useState(false);
  const [act, busy] = useAct();
  const save = (list, done) => act('/settings', { method: 'PATCH', body: { pronunciation: list.map(({ word, say: s }) => ({ word, say: s })) } }, done);
  const hear = async (text) => { setPlaying(true); try { await say(text.trim(), NARRATORS[0]); } catch (e) { toast(e.message, true); } setPlaying(false); };
  const reset = () => { setF(none); setWas(null); };
  const twice = f.word.trim() && words.some((w) => same(w.word, f.word) && w.word !== was);
  const latin = f.say.trim() && !HINDI.test(f.say);
  const ready = f.word.trim() && f.say.trim() && !twice && !latin;
  const submit = async (e) => {
    e.preventDefault();
    const next = { word: f.word.trim(), say: f.say.trim() };
    if (await save(was === null ? [...words, next] : words.map((w) => (w.word === was ? next : w)), was === null ? 'Word added' : 'Word saved')) reset();
  };
  return (
    <section className="card stack" style={{ gap: 14 }} id="words">
      <Text title="Words the voices say wrongly" sub="Write how a word should sound, in Hindi letters. Every channel uses it, in each video made after that." />
      <form className="stack tight" onSubmit={submit}>
        <div className="split" style={{ gap: 10 }}>
          <Field label="Word in the script"><Input value={f.word} onChange={(word) => setF({ ...f, word })} maxLength={60} placeholder="पंचतंत्र" /></Field>
          <Field label="Say it like this"><Input value={f.say} onChange={(x) => setF({ ...f, say: x })} maxLength={120} placeholder="पंच तंत्र" /></Field>
        </div>
        {twice && <p className="note">This word is already in the list. Use Edit there to change it.</p>}
        {latin && <p className="note">Use Hindi letters here. In a Hindi line the voice cannot follow English spelling.</p>}
        <div className="row wrap">
          <Btn kind="primary" type="submit" disabled={busy || !ready}>{was === null ? 'Add word' : 'Save word'}</Btn>
          <Btn disabled={playing || !(f.say.trim() || f.word.trim())} onClick={() => hear(f.say.trim() || f.word)}><Volume2 size={15} />{playing ? 'Getting the voice…' : 'Listen'}</Btn>
          {was !== null && <Btn kind="link" onClick={reset}>Cancel</Btn>}
        </div>
      </form>
      {words.length > 0 && <div className="list last">{words.map((w) => (
        <div className="row wrap ep" key={w.word}>
          <Text title={w.word} sub={HINDI.test(w.say ?? '') ? `Said as ${w.say}` : `Said as ${w.say || 'nothing'}. Not used in Hindi lines, because it is not in Hindi letters.`} />
          <div className="row word-acts"><Btn kind="link" disabled={playing} aria-label={`Listen to ${w.word}`} onClick={() => hear(w.say || w.word)}>Listen</Btn>
          <Btn kind="link" aria-label={`Edit ${w.word}`} onClick={() => { setF({ word: w.word, say: w.say ?? '' }); setWas(w.word); document.getElementById('words').scrollIntoView({ block: 'nearest' }); }}>Edit</Btn>
          <Btn kind="link" aria-label={`Remove ${w.word}`} onClick={() => setGone(w)}>Remove</Btn></div>
        </div>
      ))}</div>}
      {gone && <Confirm title="Remove this word?" text={`The voices will say “${gone.word}” as it is written again.`} yes="Remove word" busy={busy} onClose={() => setGone(null)} onYes={async () => { if (await save(words.filter((w) => w !== gone), 'Word removed')) { if (was === gone.word) reset(); setGone(null); } }} />}
    </section>
  );
}

function StudioName({ name }) {
  const { v, set, dirty, reset } = useForm({ name });
  const [act, busy] = useAct();
  return (
    <form className="card stack" style={{ gap: 12 }} onSubmit={async (e) => { e.preventDefault(); if (await act('/settings', { method: 'PATCH', body: { brand: { name: v.name.trim() } } }, 'Name saved')) reset(); }}>
      <Field label="Studio name" hint="Shown at the top left of this app. Viewers do not see it."><Input value={v.name} onChange={set('name')} required maxLength={60} /></Field>
      <div className="row"><Btn kind="primary" type="submit" disabled={busy || !dirty || !v.name.trim()}>Save name</Btn>{dirty && <Btn kind="link" onClick={reset}>Discard</Btn>}</div>
      <p className="muted sm">Colours and light or dark are under <Link to="/appearance" style={{ color: 'var(--link)' }}>Theme</Link>.</p>
    </form>
  );
}

function Overview({ list }) {
  const sum = (k) => list.reduce((n, c) => n + c[k], 0);
  const missing = SETUP.map(([name, has]) => [name, list.filter((c) => !has(c)).length]).filter(([, n]) => n);
  const stats = [
    ['Channels', list.length, `${list.filter((c) => c.connected).length} linked to YouTube`, '/channels'],
    ['Need you', sum('review') + sum('failed'), 'To review, or failed', sum('review') || !sum('failed') ? '/videos?status=review' : '/videos?status=failed'],
    ['Ready', sum('ready'), 'To put on YouTube', '/videos?status=ready'],
    ['Published', sum('published'), `Of ${sum('videos')} ${sum('videos') === 1 ? 'video' : 'videos'}`, '/videos?status=published'],
  ];
  return (
    <>
      <div className="grid two-up" style={{ '--n': 4 }}>{stats.map(([k, x, s, to]) => <Link className="card stat" key={k} to={to}><p className="eyebrow" style={{ color: 'var(--muted)' }}>{k}</p><strong>{x}</strong><small>{s}</small></Link>)}</div>
      <section className="card"><div style={{ marginBottom: 12 }}><Text title="Your channels" sub={missing.length ? `Still missing: ${missing.map(([name, n]) => `${name.toLowerCase().replace('youtube', 'YouTube')}${list.length > 1 ? ` on ${n}` : ''}`).join(', ')}. Choose one below to add it.` : 'Every channel is fully set up.'} /></div>
        <div className="list last">{list.map((c) => <ChannelRow key={c._id} c={c} />)}</div>
      </section>
    </>
  );
}

export default function NetworkPage() {
  const channels = useGet('/channels');
  const settings = useGet('/settings');
  return (
    <Page crumb="Network" eyebrow="Grow / All channels" title="Network" sub="All your channels at a glance, and what they share." action={<Btn to="/channels?add">Add channel</Btn>}>
      <div className="stack">
        <Load q={channels}>{(list) => (list.length ? <Overview list={list} /> : <Empty title="No channels yet" sub="Add one to see what it needs and what comes out next."><Btn kind="primary" to="/channels?add">Add a channel</Btn></Empty>)}</Load>
        <Load q={settings}>{(x) => <div className="split collapse" style={{ '--cols': 'minmax(0, 1fr) 340px' }}><Words words={x.pronunciation} /><StudioName name={x.brand.name} /></div>}</Load>
      </div>
    </Page>
  );
}
