import { useState } from 'react';
import { useGet } from '../../api.js';
import { Empty, Load, Page, Select } from '../../ui.jsx';
import { Pill, Section, nice } from './shared.jsx';

const STATUS = { implemented: ['Implemented', 'ok'], partial: ['Partial', 'warn'], planned: ['Planned', 'wait'] };

export default function Team() {
  const q = useGet('/movies/specialists', { staleTime: 30_000 });
  const [show, setShow] = useState('');
  return (
    <Page crumb="AI studio / Studio team" eyebrow="Make / AI studio" title="Studio team" sub="Every specialist, and whether there is code behind the name.">
      <Section />
      <Load q={q}>{({ departments = [] }) => {
        const all = departments.flatMap((d) => d.specialists ?? []);
        if (!all.length) return <Empty title="No specialists listed" sub="The server sent an empty list." />;
        const count = (s) => all.filter((x) => x.status === s).length;
        const shown = departments.map((d) => ({ ...d, specialists: (d.specialists ?? []).filter((x) => !show || x.status === show) })).filter((d) => d.specialists.length);
        return (
          <div className="stack">
            <div className="row wrap"><Select className="btn" aria-label="Show" value={show} onChange={setShow} options={[['', `All ${all.length} specialists`], ...Object.entries(STATUS).map(([k, [l]]) => [k, `${l} (${count(k)})`])]} />
              <span className="muted sm">A specialist is a skill of the studio, not a separate program. “Planned” means nothing runs yet.</span></div>
            {!shown.length && <p className="muted">None.</p>}
            {shown.map((d) => (
              <section key={d.name} className="card stack tight"><h2>{d.name}</h2>
                <ul className="list last">{d.specialists.map((x) => {
                  const [label, tone] = STATUS[x.status] ?? [x.status ?? 'Unknown', 'wait'];
                  return (
                    <li key={x.id} className="person"><div><h3>{x.name}</h3><p className="muted sm">{x.description}</p></div><Pill tone={tone}>{label}</Pill>
                      <div className="sm">{x.note && <p>{x.note}</p>}<p className="muted">{x.runs?.length ? `Runs: ${x.runs.map((r) => `${nice(r.agentId)}, ${nice(r.action).toLowerCase()}`).join('; ')}` : x.status === 'planned' ? 'No code runs for this yet.' : 'It has no task of its own.'}</p></div></li>
                  );
                })}</ul>
              </section>
            ))}
          </div>
        );
      }}</Load>
    </Page>
  );
}
