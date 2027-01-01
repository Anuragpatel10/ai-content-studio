import { useDeferredValue, useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { AudioLines, Box, Copy, Files, Film, ImageIcon, Search, Tag, UserRound } from 'lucide-react';
import { keepPreviousData } from '@tanstack/react-query';
import { src, useAct, useGet, when } from '../api.js';
import { Art, Btn, Empty, Field, Input, Load, Modal, Page, Select } from '../ui.jsx';
import { Glb } from './movies/Assets.jsx';

const KINDS = [['picture', 'Pictures', ImageIcon, 'amber'], ['video', 'Videos and clips', Film, 'red'], ['sound', 'Sounds', AudioLines, 'pink'], ['model', '3D models', Box, 'violet'], ['character', 'Characters', UserRound, 'teal']];
const ONLY = [['', 'Everything'], ['tagged', 'With a tag'], ['copies', 'Identical copies'], ['unused', 'Not used anywhere']];
const iconOf = (k) => KINDS.find(([x]) => x === k);
const size = (b) => (b >= 1e6 ? `${(b / 1e6).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1e3))} KB`);
const count = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

function Tags({ x }) {
  const [text, setText] = useState('');
  const [act, busy] = useAct();
  const [tags, setTags] = useState(x.tags);
  const save = async (next) => { const out = await act('/assets/tags', { method: 'PUT', body: { key: x.key, tags: next } }); if (out) { setTags(out.tags); setText(''); } };
  return (
    <div className="stack tight">
      {tags.length > 0 && <ul className="row wrap" aria-label="Tags">{tags.map((t) => <li key={t}><Btn disabled={busy} aria-label={`Remove the tag ${t}`} title="Remove this tag" onClick={() => save(tags.filter((y) => y !== t))}><Tag size={13} />{t} ×</Btn></li>)}</ul>}
      <form className="row wrap" style={{ alignItems: 'end' }} onSubmit={(e) => { e.preventDefault(); const add = text.split(',').map((t) => t.trim()).filter(Boolean); if (add.length) save([...tags, ...add]); }}>
        <div className="grow"><Field label="Add tags" hint="Your own words, separated by commas. Only this list uses them."><Input value={text} maxLength={200} onChange={setText} placeholder="Jungle, season 2" /></Field></div><Btn type="submit" disabled={busy || !text.trim()}>Add</Btn>
      </form>
    </div>
  );
}

function Details({ x, onClose, onCopies }) {
  let body = null;
  if (x.missing) body = <p className="err">This file is not on this computer any more. Only its entry is left.{x.from && ` To remove it, open ${x.from.label}.`}</p>;
  else if (x.kind === 'picture') body = <img src={src(x.url)} alt={x.title} style={{ maxWidth: '100%', maxHeight: '56dvh', margin: '0 auto', borderRadius: 8 }} />;
  else if (x.kind === 'video') body = <video controls preload="metadata" src={x.url} poster={x.preview ? src(x.preview) : undefined} aria-label={x.title} style={{ width: '100%', maxHeight: '56dvh' }} />;
  else if (x.kind === 'sound') body = <audio controls src={x.url} aria-label={x.title} style={{ width: '100%' }} />;
  else if (x.kind === 'model') body = <Glb url={x.url} label={x.title} />;
  else if (x.preview) body = <Art art={x.preview} label={x.title} ratio="16/9" />;
  return (
    <Modal wide title={x.title} onClose={onClose}>
      {body}
      <p className="muted sm">{[x.origin, x.at && when(x.at), x.bytes > 0 && size(x.bytes), x.versions > 1 && `newest of ${x.versions} versions`].filter(Boolean).join(' · ')}</p>
      <p className="sm"><b>Used in</b> {x.used.length ? x.used.map((u, i) => <span key={`${u.to}${u.label}`}>{i > 0 && ', '}<Link className="lnk" to={u.to}>{u.label || 'Untitled'}</Link></span>) : <span className="muted">nothing yet</span>}</p>
      {x.copies.length > 0 && <p className="sm"><b>Identical {x.copies.length === 1 ? 'copy' : 'copies'}</b> {x.copies.map((c) => `${c.title} (${c.label})`).join(', ')}. <button type="button" className="lnk" onClick={onCopies}>Show all identical copies</button></p>}
      <Tags x={x} />
      <div className="row wrap">{x.from && <Btn kind="primary" to={x.from.to}>Open {x.from.label}</Btn>}{x.url && !x.missing && <a className="btn" href={src(x.url)} download>Download</a>}</div>
    </Modal>
  );
}

function Card({ x, open }) {
  const [, , Icon, tone] = iconOf(x.kind);
  return (
    <article className="card vitem">
      <button type="button" className="lib-pic" onClick={open} aria-label={`Open ${x.title}`}><Art art={x.missing ? null : x.preview} label={x.title} icon={x.kind === 'character' ? undefined : Icon} tone={tone} ratio="16/9" /></button>
      <h3 className="trunc" title={x.title}>{x.title}</h3>
      <p className="muted sm trunc">{x.missing ? 'The file is missing' : x.used.length ? `Used in ${x.used.length === 1 ? x.used[0].label || 'Untitled' : `${x.used.length} places`}` : x.unused ? 'Not used anywhere' : x.origin}</p>
      {(x.tags.length > 0 || x.copies.length > 0) && <p className="muted sm two-lines">{x.copies.length > 0 && <><Copy size={12} aria-hidden /> {count(x.copies.length, 'identical copy', 'identical copies')}{x.tags.length > 0 && ' · '}</>}{x.tags.length > 0 && <><Tag size={12} aria-hidden /> {x.tags.join(', ')}</>}</p>}
    </article>
  );
}

/** What is searched for is in the address, so going back from a film shows the same results. */
export default function FilesPage() {
  const [params, setParams] = useSearchParams();
  const get = (k) => params.get(k) ?? '';
  const [text, setText] = useState(get('q'));
  const [view, setView] = useState(null);
  const set = (x) => setParams((p) => { for (const [k, v] of Object.entries({ page: '', ...x })) if (v) p.set(k, v); else p.delete(k); return p; }, { replace: true });
  useEffect(() => { if (text === get('q')) return undefined; const t = setTimeout(() => set({ q: text }), 250); return () => clearTimeout(t); }, [text]); // eslint-disable-line react-hooks/exhaustive-deps
  const query = useDeferredValue(params.toString());
  const q = useGet(`/assets?${query}`, { placeholderData: keepPreviousData });
  const clear = () => { setText(''); setParams({}, { replace: true }); };
  const page = Number(get('page')) || 0;
  return (
    <Page crumb="Files" eyebrow="Make" title="Files" sub="Everything the studio has made and you have uploaded, in one place. This page changes no files.">
      <Load q={q}>{(d) => (!d.all ? <Empty icon={Files} title="There are no files yet" sub="Pictures, clips, sounds and characters appear here when you make a video or a film."><Btn kind="primary" to="/videos/new">Make a video</Btn><Btn to="/movies/new">Make a film</Btn></Empty> : (
        <div className="stack">
          <div className="row wrap" style={{ alignItems: 'end' }}>
            <div className="guide-search grow" style={{ margin: 0 }}><Search size={16} aria-hidden /><Input type="search" aria-label="Search files" placeholder="Search names, words that are said, descriptions, films or tags" value={text} maxLength={200} onChange={setText} /></div>
            <Select className="btn" aria-label="Show" options={ONLY} value={get('only')} onChange={(only) => set({ only })} />
            {d.tags.length > 0 && <Select className="btn" aria-label="Tag" options={[['', 'Any tag'], ...d.tags.map((t) => [t.tag, `${t.tag} (${t.n})`])]} value={get('tag')} onChange={(tag) => set({ tag })} />}
          </div>
          <div className="row wrap" role="group" aria-label="Kind of file" style={{ gap: 6 }}>
            <Btn className={get('kind') ? '' : 'on'} aria-pressed={!get('kind')} onClick={() => set({ kind: '' })}>All {Object.values(d.counts).reduce((a, n) => a + n, 0)}</Btn>
            {KINDS.filter(([k]) => k !== 'model' || d.counts.model > 0 || get('kind') === k).map(([k, name, I]) => <Btn key={k} className={get('kind') === k ? 'on' : ''} aria-pressed={get('kind') === k} onClick={() => set({ kind: get('kind') === k ? '' : k })}><I size={14} />{name} {d.counts[k]}</Btn>)}
          </div>
          <p className="sr" role="status">{count(d.total, 'result')}</p>
          {get('only') === 'copies' && d.total > 0 && <p className="muted sm">These files have exactly the same content. A film keeps its own copy of everything it uses, so that it still works when the other one is removed.</p>}
          {d.items.length ? <div className="grid vlist">{d.items.map((x) => <Card key={x.key} x={x} open={() => setView(x)} />)}</div> : <Empty icon={Search} title="Nothing matches" sub="Try fewer or other words."><Btn onClick={clear}>Clear the search</Btn></Empty>}
          {d.pages > 1 && <div className="row"><Btn disabled={page === 0} onClick={() => { set({ page: page - 1 ? String(page - 1) : '' }); scrollTo(0, 0); }}>Previous</Btn><span className="muted sm">Page {page + 1} of {d.pages}</span><Btn disabled={page + 1 >= d.pages} onClick={() => { set({ page: String(page + 1) }); scrollTo(0, 0); }}>Next</Btn></div>}
        </div>
      ))}</Load>
      {view && <Details key={view.key} x={view} onClose={() => setView(null)} onCopies={() => { setView(null); setText(''); setParams({ only: 'copies' }, { replace: true }); }} />}
    </Page>
  );
}
