import { useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { Clapperboard, Copy, Plus, RefreshCw, Scissors, Search, Trash2 } from 'lucide-react';
import { num, useAct, useGet, when } from '../../api.js';
import { Art, Bar, Btn, Confirm, Empty, Input, Load, Page, Select } from '../../ui.jsx';
import { FILM_PICS } from '../../looks.js';
import { RegenerateFilm, VersionTag, canRepeat } from '../../Versions.jsx';
import { MODES, Section, State, live, modeName, span, stagesFor } from './shared.jsx';

const NEEDS_YOU = ['waiting_for_approval', 'failed', 'paused'];
const GROUPS = { you: ['Needs you', NEEDS_YOU], now: ['Being made', ['running']], done: ['Finished', ['completed']], rest: ['Not started or cancelled', ['draft', 'cancelled']] };

/** Where a film stands in one sentence, and its next step: a page to open (/…) or something to do (start, resume). */
function stand(p) {
  const at = (tab) => `/movies/${p._id}/${tab}`;
  if (p.status === 'draft') return ['Not started yet.', 'Start', 'start'];
  if (p.status === 'cancelled') return ['You cancelled it. Finished work is kept.', 'Start again', 'start'];
  if (p.status === 'waiting_for_approval') return ['It waits for your approval.', 'Decide', at('overview')];
  if (p.status === 'paused') return p.error ? [p.error, 'See why', at('overview')] : ['You paused it.', 'Resume', 'resume'];
  if (p.status === 'failed') return [p.error || 'A step failed.', 'See why', at('tasks')];
  if (p.status === 'completed') return [`Made in ${span(p.elapsedMs)}.`, p.video ? 'Watch' : 'Open', at(p.video ? 'video' : 'overview')];
  const now = stagesFor(p).filter(([k]) => p.stages?.[k] === 'running').map(([, label]) => label);
  return [now.length ? `Working on: ${now.join(', ')}.` : 'Getting ready.', 'See progress', at('overview')];
}

function Card({ p, onRemove, onAgain }) {
  const [act, busy] = useAct();
  const [text, label, to] = stand(p);
  const name = p.title || 'Untitled';
  const home = `/movies/${p._id}/${p.status === 'completed' && p.video ? 'video' : 'overview'}`;
  return (
    <article className="card vitem">
      <Link to={home} aria-hidden tabIndex={-1}><Art art={p.art} label={name} ratio="16/9" dur={p.video?.sec} /></Link>
      <div className="row" style={{ gap: 7 }}><State s={p.status} /><VersionTag n={p.version} /><span className="muted sm">{modeName(p.mode === undefined ? 'animation-3d' : p.mode)}</span></div>
      <h3 className="two-lines"><Link to={home} title={name}>{name}</Link></h3>
      <p className="muted sm">{p.language} · {when(p.updatedAt)}</p>
      <p className={p.status === 'failed' ? 'err sm what' : 'sm what'}>{text}</p>
      {p.status === 'running' && <Bar v={p.progress} label={`Progress of ${name}`} />}
      <div className="row acts">
        {to.startsWith('/') ? <Btn to={to} kind={p.status === 'waiting_for_approval' ? 'primary' : ''}>{label}</Btn> : <Btn disabled={busy} onClick={() => act(`/movies/${p._id}/${to}`, undefined, to === 'start' ? 'Production started' : 'Production resumed')}>{label}</Btn>}
        {p.video && <Btn kind="link" to={`/movies/${p._id}/edit`}><Scissors size={14} />Edit</Btn>}
        {canRepeat(p) && <Btn kind="link" className="bin" aria-label={`Regenerate ${name}`} title="Regenerate as a new version" onClick={() => onAgain(p)}><RefreshCw size={15} /></Btn>}
        <Btn kind="link" className="bin" style={canRepeat(p) ? { marginLeft: 0 } : undefined} to={`/movies/new?like=${p._id}`} aria-label={`Make a film similar to ${name}`} title="Make a similar one"><Copy size={15} /></Btn>
        {!live(p.status) && <Btn kind="link" className="bin" style={{ marginLeft: 0 }} aria-label={`Remove ${name}`} title="Remove" onClick={() => onRemove(p)}><Trash2 size={15} /></Btn>}
      </div>
    </article>
  );
}

/** Start a film from one sentence. The rest is chosen in the form that opens. */
function Ask() {
  const [idea, setIdea] = useState('');
  const go = useNavigate();
  return (
    <section className="card film-ask">
      <h2>What is your next film about?</h2><p className="muted sm">One sentence is enough. You choose the kind of film and the length next.</p>
      <form className="ask" onSubmit={(e) => { e.preventDefault(); go(`/movies/new${idea.trim() ? `?${new URLSearchParams({ prompt: idea.trim() })}` : ''}`); }}>
        <Input aria-label="What is your next film about?" placeholder="How plants drink water, explained for children" value={idea} onChange={setIdea} maxLength={500} />
        <Btn kind="primary" type="submit"><Plus size={15} />New film</Btn>
      </form>
    </section>
  );
}

const Kinds = () => (
  <div><h2 className="sect" style={{ margin: '0 0 10px' }}>What the studio can make</h2>
    <div className="grid looks two-up">{Object.entries(MODES).filter(([k]) => FILM_PICS[k]).map(([k, name]) => <Link key={k} className="pick" to={`/movies/new?mode=${k}`}><Art art={FILM_PICS[k]} label={name} ratio="16/9" /><span className="row lbl"><b style={{ fontSize: 13 }}>{name}</b></span></Link>)}</div>
  </div>
);

export default function Movies() {
  const q = useGet('/movies', { refetchInterval: 3000 });
  const [gone, setGone] = useState(null);
  const [again, setAgain] = useState(null);
  const [act, busy] = useAct();
  const [text, setText] = useState('');
  const [kind, setKind] = useState('');
  const [state, setState] = useState('');
  const clear = () => { setText(''); setKind(''); setState(''); };
  const modeOf = (p) => (p.mode === undefined ? 'animation-3d' : p.mode);
  return (
    <Page crumb="AI studio" eyebrow="Make / AI studio" title="AI studio" sub="One idea in, a finished film out, with moving pictures, voices, music and subtitles.">
      <Section />
      <Load q={q}>{({ projects, totals }) => {
        const kinds = Object.entries(MODES).filter(([k]) => projects.some((p) => modeOf(p) === k));
        const states = Object.entries(GROUPS).filter(([, [, l]]) => projects.some((p) => l.includes(p.status)));
        const find = text.trim().toLowerCase();
        const shown = projects.filter((p) => (!find || `${p.title} ${p.prompt}`.toLowerCase().includes(find)) && (!kind || modeOf(p) === kind) && (!state || GROUPS[state]?.[1].includes(p.status)))
          .sort((a, b) => NEEDS_YOU.includes(b.status) - NEEDS_YOU.includes(a.status) || (b.status === 'running') - (a.status === 'running'));
        const paid = totals?.cost?.usd > 0 || totals?.cost?.credits > 0;
        return (
          <div className="stack">
            <Ask />
            {!projects.length ? <Kinds /> : (
              <>
                {projects.length > 3 && (
                  <div className="row filters">
                    <div className="grow guide-search" style={{ margin: 0 }}><Search size={16} aria-hidden /><Input type="search" aria-label="Search" value={text} onChange={setText} placeholder="Search titles or ideas" /></div>
                    {(kinds.length > 1 || kind) && <Select className="btn" aria-label="Kind of film" value={kind} onChange={setKind} options={[['', 'All kinds'], ...kinds]} />}
                    {(states.length > 1 || state) && <Select className="btn" aria-label="Status" value={state} onChange={setState} options={[['', 'All films'], ...states.map(([k, [l]]) => [k, l])]} />}
                    {(text || kind || state) && <Btn kind="link" onClick={clear}>Clear</Btn>}
                  </div>
                )}
                {shown.length ? <div className="grid vlist">{shown.map((p) => <Card key={p._id} p={p} onRemove={setGone} onAgain={setAgain} />)}</div>
                  : <Empty icon={Clapperboard} title="No films match" sub="Try another word, or remove the filters."><Btn kind="primary" onClick={clear}>Remove the filters</Btn></Empty>}
                {totals && <p className="muted sm">{`These films used ${num(totals.cost?.calls)} AI calls${paid ? `, $${totals.cost.usd.toFixed(2)} and ${num(totals.cost.credits)} provider credits` : ' and no money'}.`}</p>}
              </>
            )}
          </div>
        );
      }}</Load>
      {again && <RegenerateFilm p={again} onClose={() => setAgain(null)} />}
      {gone && <Confirm title="Remove this film?" text={`“${gone.title || 'Untitled'}” disappears from the studio. Its files stay on this computer until you delete them under System, Storage & backups.`} yes="Remove film" busy={busy} onClose={() => setGone(null)} onYes={async () => { if (await act(`/movies/${gone._id}`, { method: 'DELETE' }, 'Film removed')) setGone(null); }} />}
    </Page>
  );
}
