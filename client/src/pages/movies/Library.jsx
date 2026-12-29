import { useState } from 'react';
import { Box } from 'lucide-react';
import { useAct, useGet, when } from '../../api.js';
import { Btn, Confirm, Empty, Load, Modal, Page, Select } from '../../ui.jsx';
import { Origin, Section } from './shared.jsx';
import { Glb } from './Assets.jsx';

const KIND = { character: 'Character', environment: 'Place' };
const model = (x) => /\.(glb|gltf)(\?|$)/i.test(x.url ?? '');

export default function Library() {
  const q = useGet('/movies/library');
  const [act, busy] = useAct();
  const [kind, setKind] = useState('');
  const [view, setView] = useState(null);
  const [gone, setGone] = useState(null);
  const remove = async () => { if (await act(`/movies/library/${gone._id}`, { method: 'DELETE' }, 'Removed from the library')) setGone(null); };
  return (
    <Page crumb="AI studio / Library" eyebrow="Make / AI studio" title="Library" sub="Characters and places you keep for later films.">
      <Section />
      <Load q={q}>{({ items = [] }) => (!items.length ? <Empty icon={Box} title="The library is empty" sub="Open the Assets tab of a 3D film and choose “Save to library” on a character or an environment."><Btn to="/movies">All films</Btn></Empty> : (
        <div className="stack">
          <div className="row wrap"><Select className="btn" aria-label="Show" options={[['', 'Everything'], ['character', 'Characters'], ['environment', 'Places']]} value={kind} onChange={setKind} />
            {items.some((x) => x.procedural) && <span className="muted sm">“Procedural” models were built by code, not by an AI generator.</span>}</div>
          <div className="grid movies">{items.filter((x) => !kind || x.kind === kind).map((x) => (
            <article key={x._id} className="card asset">
              {model(x) ? <button type="button" className={`shot ${x.preview ? '' : 'blank'}`} onClick={() => setView(x)} aria-label={`View ${x.name} in 3D`}>{x.preview ? <img src={x.preview} alt="" loading="lazy" /> : <><Box size={26} /><span>View in 3D</span></>}</button>
                : <div className="shot blank">{x.preview ? <img src={x.preview} alt={x.name} loading="lazy" /> : <span>No model</span>}</div>}
              <div className="row between"><h3 className="trunc" title={x.name}>{x.name}</h3>{x.version != null && <span className="mono sm muted">v{x.version}</span>}</div>
              <p className="muted sm">{[KIND[x.kind] ?? x.kind, x.source?.title && `from ${x.source.title}`, when(x.createdAt)].filter(Boolean).join(' · ')}</p>
              <Origin a={x} />
              <div className="row wrap"><Btn to={`/movies/new?library=${encodeURIComponent(x._id)}`}>Use in a new film</Btn>{model(x) && x.preview && <Btn onClick={() => setView(x)}>View in 3D</Btn>}<Btn kind="danger" aria-label={`Remove ${x.name}`} onClick={() => setGone(x)}>Remove</Btn></div>
            </article>
          ))}</div>
        </div>
      ))}</Load>
      {view && <Modal wide title={view.name} onClose={() => setView(null)}><Glb url={view.url} label={view.name} /><Origin a={view} /></Modal>}
      {gone && <Confirm title="Remove from the library?" text={`New films can no longer reuse “${gone.name}”. The film it came from keeps it.`} yes="Remove" busy={busy} onYes={remove} onClose={() => setGone(null)} />}
    </Page>
  );
}
