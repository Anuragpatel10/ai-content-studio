import { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { keepPreviousData } from '@tanstack/react-query';
import { useAct, useGet } from '../api.js';
import { Art, Banner, Btn, Field, Input, Load, Modal, Page, Select, Tabs, Text, VideoCard } from '../ui.jsx';

function JoinShorts({ onClose }) {
  const q = useGet('/videos?format=short');
  const [ids, setIds] = useState([]);
  const [title, setTitle] = useState('');
  const [act, busy] = useAct();
  const go = useNavigate();
  const join = async () => { const v = await act('/videos/join', { body: { ids, title } }, 'Shorts joined'); if (v) go(`/videos/${v._id}/script`); };
  return (
    <Modal title="Join Shorts" onClose={onClose}>
      <p className="muted">Pick Shorts in the order they should play. The scenes become one landscape video.</p>
      <Load q={q}>{({ items }) => (
        <div className="stack tight">{items.map((v) => {
          const n = ids.indexOf(v._id);
          return <button type="button" key={v._id} className={`opt ${n >= 0 ? 'on' : ''}`} aria-pressed={n >= 0} onClick={() => setIds(n >= 0 ? ids.filter((x) => x !== v._id) : [...ids, v._id])}><Art art={v.art} /><span className="grow">{v.title}</span>{n >= 0 && <span className="mono" style={{ padding: 8 }}>{n + 1}</span>}</button>;
        })}</div>
      )}</Load>
      <Field label="Title"><Input value={title} onChange={setTitle} maxLength={100} placeholder="Name the new video" /></Field>
      <div><Btn kind="primary" disabled={ids.length < 2 || busy} onClick={join}>Join {ids.length > 1 ? `${ids.length} Shorts` : 'Shorts'}</Btn></div>
    </Modal>
  );
}

export default function Videos() {
  const [params, setParams] = useSearchParams();
  const [text, setText] = useState(params.get('q') ?? '');
  const [join, setJoin] = useState(false);
  const [act, busy] = useAct();
  const status = params.get('status') ?? '';
  const set = (k, v) => setParams((p) => { const n = new URLSearchParams(p); if (v) n.set(k, v); else n.delete(k); return n; }, { replace: true });
  useEffect(() => { const id = setTimeout(() => (params.get('q') ?? '') !== text && set('q', text), 250); return () => clearTimeout(id); }, [text]); // eslint-disable-line
  const q = useGet(`/videos?${params}`, { placeholderData: keepPreviousData, refetchInterval: 5000 });
  const channels = useGet('/channels');
  const tab = (s, label) => { const n = new URLSearchParams(params); if (s) n.set('status', s); else n.delete('status'); return [`/videos?${n}`, label, status === s]; };
  return (
    <Page crumb="Videos" eyebrow="Make / Library" title="Videos" sub="Find, review and publish videos across your channels." action={<Btn onClick={() => setJoin(true)}>Join Shorts</Btn>}>
      <Load q={q}>{({ items, counts: c }) => (
        <>
          <Tabs items={[tab('', `All · ${c.all}`), tab('review', `Needs review · ${c.review ?? 0}`), tab('ready', `Ready · ${c.ready ?? 0}`), tab('failed', `Failed · ${c.failed ?? 0}`), ...(status === 'published' ? [tab('published', `Published · ${c.published ?? 0}`)] : [])]} />
          <div className="stack">
            <div className="row filters">
              <div className="grow"><Field label="Search"><Input type="search" value={text} onChange={setText} placeholder="Search titles or channels" /></Field></div>
              <Select className="btn" aria-label="Format" value={params.get('format')} onChange={(v) => set('format', v)} options={[['', 'Format'], ['long', 'Long-form'], ['short', 'Shorts']]} />
              <Select className="btn" aria-label="Channel" value={params.get('channel')} onChange={(v) => set('channel', v)} options={[['', 'All channels'], ...(channels.data ?? []).map((x) => [x._id, x.name])]} />
            </div>
            {status === 'failed' && items.map((v) => v.error?.title && (
              <Banner key={v._id} tone="bad" art={v.art} label={v.title} title={v.error.title} sub={`${v.title} · ${v.error.detail}`}><Btn kind="primary" disabled={busy} onClick={() => act(`/videos/${v._id}/${v.stage ? 'produce' : 'write'}`, { body: {} }, 'Trying again')}>Try again</Btn></Banner>
            ))}
            {items.length > 0 && <div className="grid">{items.map((v) => <VideoCard key={v._id} v={v} />)}</div>}
            {!items.length && (
              <>
                <Banner tone="wait" title={c.all ? 'No videos match these filters' : 'No videos yet'} sub={c.all ? 'Try a different channel or remove the format filter.' : 'Your videos will appear here.'}>{c.all > 0 && <Btn kind="primary" onClick={() => { setText(''); setParams({}); }}>Clear filters</Btn>}</Banner>
                <section className="card stack tight">
                  <h2>Make your {c.all ? 'next' : 'first'} video</h2>
                  <Text title="01 · Pick a channel" sub={channels.data?.length === 0 ? 'Add your first channel to begin.' : 'Use a channel you’ve already set up.'} />
                  <Text title="02 · Add a topic" sub="Enter a sentence or paste your own script." />
                  <Text title="03 · Check the result" sub="Review your draft before making the video." />
                  <div>{channels.data?.length === 0 ? <Btn kind="primary" to="/channels">Add a channel</Btn> : <Btn kind="link" to="/videos/new">Start a video</Btn>}</div>
                </section>
              </>
            )}
          </div>
        </>
      )}</Load>
      {join && <JoinShorts onClose={() => setJoin(false)} />}
    </Page>
  );
}
