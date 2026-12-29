import { useState } from 'react';
import { useSearchParams } from 'react-router';
import { num, useAct, useGet, when } from '../../api.js';
import { Btn, Confirm, Empty, Load, Page, Select } from '../../ui.jsx';
import { Json, Pill, Section, nice, span } from './shared.jsx';

const SCOPE = { project: ['This film only', 'work'], library: ['All films', 'ok'] };

/** Notes are sentences; numbers about tools are written out; anything else is shown as it is stored. */
function Value({ v }) {
  if (v == null) return null;
  if (typeof v !== 'object') return <p className="pre">{String(v)}</p>;
  if (typeof v.text === 'string') return <p className="pre">{v.text}</p>;
  if (typeof v.runs === 'number') { const good = v.runs - (v.failed ?? 0); return <p>{num(v.runs)} {v.runs === 1 ? 'run' : 'runs'}, {num(v.failed)} failed{good > 0 && v.totalMs > 0 && `, ${span(v.totalMs / good)} on average`}</p>; }
  return <details><summary>What it says</summary><Json value={v} /></details>;
}

export default function Memory() {
  const [params, setParams] = useSearchParams();
  const project = params.get('project') ?? '';
  const q = useGet(`/movies/memory${project ? `?projectId=${encodeURIComponent(project)}` : ''}`);
  const films = useGet('/movies');
  const [act, busy] = useAct();
  const [gone, setGone] = useState(null);
  const forget = async () => { if (await act(`/movies/memory/${gone._id}`, { method: 'DELETE' }, 'Forgotten')) setGone(null); };
  return (
    <Page crumb="AI studio / Memory" eyebrow="Make / AI studio" title="Memory" sub="What the studio remembers and uses again. Choose a film to add its own notes. You can make it forget anything.">
      <Section />
      <div className="stack">
        <div className="row wrap"><Select className="btn film-pick" aria-label="Film" value={project} onChange={(v) => setParams(v ? { project: v } : {}, { replace: true })} options={[['', 'Notes for all films'], ...(films.data?.projects ?? []).map((p) => [p._id, p.title || 'Untitled'])]} /></div>
        <Load q={q}>{({ items = [] }) => (!items.length ? <Empty title="Nothing remembered yet" sub={project ? 'The studio has no notes for this film.' : 'Notes appear here as productions run.'} /> : (
          <section className="card"><ul className="list last">{items.map((m) => {
            const [label, tone] = SCOPE[m.scope] ?? [m.scope ?? 'Unknown', 'wait'];
            return (
              <li key={m._id} className="stack tight"><div className="row wrap between"><h3 className="mem-key">{m.key ?? nice(m.kind)}</h3><Btn aria-label={`Forget ${m.key ?? m.kind}`} onClick={() => setGone(m)}>Forget</Btn></div>
                <p className="row wrap sm muted"><Pill tone={tone}>{label}</Pill>{[m.kind && nice(m.kind), m.uses != null && `used ${num(m.uses)} ${m.uses === 1 ? 'time' : 'times'}`, when(m.createdAt)].filter(Boolean).join(' · ')}</p>
                <Value v={m.value} /></li>
            );
          })}</ul></section>
        ))}</Load>
      </div>
      {gone && <Confirm title="Forget this?" text={`The studio will no longer use “${gone.key ?? gone.kind}” in later work. Finished films stay the same.`} yes="Forget" busy={busy} onYes={forget} onClose={() => setGone(null)} />}
    </Page>
  );
}
