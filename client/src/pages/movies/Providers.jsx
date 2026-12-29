import { useGet } from '../../api.js';
import { Empty, Load, Page } from '../../ui.jsx';
import { Pill, Section, nice, words } from './shared.jsx';

const KIND = { llm: 'Writing', image: 'Images', video: 'Video', model3d: 'Image to 3D', '3d': 'Image to 3D', voice: 'Voices', music: 'Music', audio: 'Sound', 'sound-effects': 'Sound effects', blender: '3D tools', render: 'Rendering', browser: 'Browser', ffmpeg: 'Video encoder', queue: 'Task queue' };
const PROOF = { run: ['Really used', 'It has produced a result on this computer.', 'ok'], 'fake-server': ['Tested with a stand-in', 'The code was tested against a fake server. The real service has never been used.', 'warn'], never: ['Never run', 'The code exists, but it has not been run.', 'bad'] };

export default function Providers() {
  const q = useGet('/movies/providers', { refetchInterval: 15_000 });
  return (
    <Page crumb="AI studio / Providers" eyebrow="Make / AI studio" title="Providers" sub="The tools and services that can make each part, what they cost, and how they were checked.">
      <Section />
      <Load q={q}>{({ providers = [] }) => {
        if (!providers.length) return <Empty title="No providers listed" sub="The server sent an empty list." />;
        const groups = Map.groupBy(providers, (p) => p.category ?? p.kind ?? 'other');
        return (
          <div className="stack">
            <p className="note">A paid provider runs only in a production where you raised the money or credit limit above 0.</p>
            {[...groups].map(([k, list]) => (
              <section key={k} className="card stack tight"><h2>{KIND[k] ?? nice(k)} <span className="muted sm">{list.filter((p) => p.ready).length} of {list.length} ready</span></h2>
                <ul className="list last">{list.map((p) => {
                  const proof = PROOF[p.verified];
                  const facts = [['Can do', words((p.capabilities ?? []).map(nice))], ['Needs', words(p.needs)], ['Cost', words(p.cost)], ['Checked', proof && `${proof[0]}. ${proof[1]}`]].filter(([, v]) => v);
                  return (
                    <li key={p.id ?? p.name} className="stack tight"><div className="row wrap between"><h3>{p.name}</h3>
                      <span className="row wrap pills"><Pill tone={p.ready ? 'ok' : 'wait'}>{p.ready ? 'Ready' : 'Not available'}</Pill>{p.paid != null && <Pill tone={p.paid ? 'warn' : 'ok'}>{p.paid ? 'Paid' : 'Free'}</Pill>}{p.local != null && <Pill>{p.local ? 'On this computer' : 'Online service'}</Pill>}{proof && <Pill tone={proof[2]}>{proof[0]}</Pill>}</span></div>
                      {p.note && <p className="muted sm">{p.note}</p>}
                      <dl className="facts sm">{facts.flatMap(([a, b]) => [<dt key={a}>{a}</dt>, <dd key={`${a}v`}>{b}</dd>])}</dl></li>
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
