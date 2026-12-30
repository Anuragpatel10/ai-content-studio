import { useState } from 'react';
import { Link } from 'react-router';
import { Box, Check, Plus, Rotate3d, Search, Trash2 } from 'lucide-react';
import { useAct, useGet, when } from '../../api.js';
import { Art, Btn, Confirm, Empty, Input, Load, Modal, Page } from '../../ui.jsx';
import { Origin, Section, nice } from './shared.jsx';
import { DesignView, Glb } from './Assets.jsx';

const KINDS = [['character', 'Characters'], ['environment', 'Places']];
const model = (x) => /\.(glb|gltf)(\?|$)/i.test(x.url ?? '');
const filmsOf = (x) => x.films ?? [];
const unfinished = (x) => filmsOf(x).filter((f) => !['completed', 'cancelled'].includes(f.status));
const listed = (names) => new Intl.ListFormat('en').format(names);

/** The 3D model, what it is, how it moves and where it was used. */
function Details({ x, on, choose, onClose }) {
  return (
    <Modal wide title={x.name} onClose={onClose}>
      {model(x) ? <Glb url={x.url} label={x.name} /> : <p className="muted">This one has no 3D model.</p>}
      {x.design?.description && <DesignView v={x.design} />}
      {x.clips?.length > 0 && <p className="sm"><b>Can</b> <span className="muted">{x.clips.filter((c) => c !== 'idle').map((c) => nice(c).toLowerCase()).join(', ')}</span></p>}
      <p className="sm"><b>Used in</b> {filmsOf(x).length ? filmsOf(x).map((f, i) => <span key={f._id}>{i > 0 && ', '}<Link className="lnk" to={`/movies/${f._id}/overview`}>{f.title || 'Untitled'}</Link></span>) : <span className="muted">no other film yet</span>}</p>
      <Origin a={x} />
      <div className="row"><Btn kind={on ? '' : 'primary'} onClick={() => { choose(x); onClose(); }}>{on ? 'Do not use it' : 'Use in a new film'}</Btn></div>
    </Modal>
  );
}

function Card({ list, chosen, choose, onView, onRemove }) {
  const [x, ...old] = list;
  const on = chosen.includes(x._id);
  const n = filmsOf(x).length;
  return (
    <article className={`card vitem lib-item ${list.some((v) => chosen.includes(v._id)) ? 'on' : ''}`}>
      <button type="button" className="lib-pic" data-kind={x.kind} onClick={() => onView(x)} aria-label={`View ${x.name}`}><Art art={x.preview} label={x.name} ratio="16/9" />{model(x) && <span><Rotate3d size={14} />3D</span>}</button>
      <h3 className="trunc" title={x.name}>{x.name}</h3>
      <p className="muted sm two-lines" title={x.design?.description}>{x.design?.description || x.label}</p>
      <p className="muted sm">{[x.source?.title && `From ${x.source.title}`, n > 0 && `used in ${n} ${n === 1 ? 'film' : 'films'}`].filter(Boolean).join(' · ') || when(x.createdAt)}</p>
      <div className="stack tight">
        <div className="row wrap acts"><Btn className={on ? 'on' : ''} aria-pressed={on} aria-label={`Use ${x.name} in a new film`} onClick={() => choose(x)}>{on ? <Check size={15} /> : <Plus size={15} />}{on ? 'Chosen' : 'Use in a film'}</Btn><Btn kind="link" className="bin" aria-label={`Remove ${x.name}`} title="Remove" onClick={() => onRemove(x)}><Trash2 size={15} /></Btn></div>
        {old.length > 0 && <details><summary>{old.length} earlier {old.length === 1 ? 'version' : 'versions'}</summary><ul>{old.map((v) => { const it = chosen.includes(v._id); return <li key={v._id} className="row"><button type="button" className="lnk" onClick={() => onView(v)} aria-label={`View ${v.name}, version ${v.version}`}>Version {v.version}</button><span className="muted grow">{when(v.createdAt)}</span><button type="button" className="lnk" aria-pressed={it} onClick={() => choose(v)}>{it ? 'Chosen' : 'Use'}</button><button type="button" className="lnk" aria-label={`Remove ${v.name}, version ${v.version}`} onClick={() => onRemove(v)}>Remove</button></li>; })}</ul></details>}
      </div>
    </article>
  );
}

export default function Library() {
  const q = useGet('/movies/library');
  const [act, busy] = useAct();
  const [text, setText] = useState('');
  const [picked, setPicked] = useState([]);
  const [view, setView] = useState(null);
  const [gone, setGone] = useState(null);
  const remove = async () => { if (await act(`/movies/library/${gone._id}`, { method: 'DELETE' }, 'Removed from the library')) { setPicked((l) => l.filter((id) => id !== gone._id)); setGone(null); } };
  return (
    <Page crumb="AI studio / Library" eyebrow="Make / AI studio" title="Library" sub="3D characters and places you keep, so that they look the same in every film.">
      <Section />
      <Load q={q}>{({ items = [] }) => {
        if (!items.length) return <Empty icon={Box} title="The library is empty" sub="Open a finished 3D film, go to Assets, and choose “Save to library” on a character or a place."><Btn to="/movies" kind="primary">Open your films</Btn><Btn to="/movies/new?mode=animation-3d">Make a 3D film</Btn></Empty>;
        // The same character saved again is a new version of it. The newest one is on the card.
        const groups = Object.values(Object.groupBy(items, (x) => `${x.kind}/${x.key}/${x.name}`)).map((l) => l.toSorted((a, b) => b.version - a.version));
        const find = text.trim().toLowerCase();
        const shown = groups.filter(([x]) => `${x.name} ${x.key} ${x.source?.title ?? ''} ${x.design?.description ?? ''}`.toLowerCase().includes(find));
        const chosen = picked.filter((id) => items.some((x) => x._id === id));
        // A film finds each one by its key, so two with the same key cannot be in one film.
        const choose = (x) => setPicked((l) => { const same = items.filter((v) => v.kind === x.kind && v.key === x.key).map((v) => v._id); return l.includes(x._id) ? l.filter((id) => id !== x._id) : [...l.filter((id) => !same.includes(id)), x._id]; });
        const names = chosen.map((id) => items.find((x) => x._id === id).name);
        return (
          <div className="stack">
            {groups.length > 6 && <div className="guide-search" style={{ margin: 0 }}><Search size={16} aria-hidden /><Input type="search" aria-label="Search" placeholder="Search names, films or descriptions" value={text} onChange={setText} /></div>}
            {KINDS.map(([kind, title]) => { const list = shown.filter(([x]) => x.kind === kind); return list.length > 0 && <section key={kind}><h2 className="sect" style={{ margin: '0 0 10px' }}>{title} <span className="muted sm">{list.length}</span></h2><div className="grid vlist">{list.map((l) => <Card key={l[0]._id} list={l} chosen={chosen} choose={choose} onView={setView} onRemove={setGone} />)}</div></section>; })}
            {!shown.length && <Empty icon={Box} title="Nothing matches" sub="Try another word."><Btn onClick={() => setText('')}>Clear the search</Btn></Empty>}
            <p className="muted sm">To add more, open a 3D film, go to Assets, and choose “Save to library”.</p>
            {chosen.length > 0 && <section className="card save sticky keep film-end"><div className="grow" aria-live="polite"><b>{listed(names)}</b><p className="muted sm">You describe the story next. It will be a 3D film.</p></div><Btn onClick={() => setPicked([])}>Clear</Btn><Btn kind="primary" to={`/movies/new?${new URLSearchParams(chosen.map((id) => ['library', id]))}`}>Make a film with {chosen.length === 1 ? 'this' : 'these'}</Btn></section>}
            {view && <Details x={view} on={chosen.includes(view._id)} choose={choose} onClose={() => setView(null)} />}
          </div>
        );
      }}</Load>
      {gone && <Confirm title="Remove from the library?" text={`New films can no longer use “${gone.name}”. Finished films keep it.${unfinished(gone).length ? ` ${listed(unfinished(gone).map((f) => `“${f.title || 'Untitled'}”`))} ${unfinished(gone).length === 1 ? 'is' : 'are'} not finished and may still need it.` : ''}`} yes="Remove" busy={busy} onYes={remove} onClose={() => setGone(null)} />}
    </Page>
  );
}
