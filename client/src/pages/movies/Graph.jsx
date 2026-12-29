import { useMemo, useRef, useState } from 'react';
import { Btn } from '../../ui.jsx';
import { when } from '../../api.js';
import { Json, State, nice, span, stateName } from './shared.jsx';

const W = 188; const H = 60; const GX = 52; const GY = 12; const PAD = 12;

/** Columns by the longest chain of dependencies; inside a column, tasks stay near what they depend on. */
export function place(tasks) {
  const by = new Map(tasks.map((t) => [t.taskId, t]));
  const deps = new Map(tasks.map((t) => [t.taskId, (t.dependencies ?? []).filter((d) => by.has(d) && d !== t.taskId)]));
  const depth = new Map();
  const deep = (id, trail) => {
    if (depth.has(id)) return depth.get(id);
    if (trail.has(id)) return 0; // a loop should not happen, but must not hang the page
    const n = Math.max(-1, ...deps.get(id).map((d) => deep(d, new Set(trail).add(id)))) + 1;
    depth.set(id, n);
    return n;
  };
  const cols = [];
  for (const t of tasks) (cols[deep(t.taskId, new Set())] ??= []).push(t.taskId);
  const tall = Math.max(1, ...cols.map((c) => c.length));
  const at = new Map();
  cols.forEach((col, x) => {
    const pull = (id) => { const ys = deps.get(id).map((d) => at.get(d)?.y ?? 0); return ys.length ? ys.reduce((a, b) => a + b, 0) / ys.length : 0; };
    const from = PAD + ((tall - col.length) * (H + GY)) / 2;
    col.map((id, i) => [id, pull(id), i]).sort((a, b) => a[1] - b[1] || a[2] - b[2]).forEach(([id], i) => at.set(id, { x: PAD + x * (W + GX), y: from + i * (H + GY), col: x, row: i }));
  });
  return { by, deps, at, width: PAD * 2 + cols.length * (W + GX) - GX, height: PAD * 2 + tall * (H + GY) - GY };
}

function Detail({ t, g, users, pick, buttons }) {
  const took = t.status === 'running' && t.startedAt ? Date.now() - new Date(t.startedAt) : t.elapsedMs;
  const links = (ids) => ids.map((id, i) => <span key={id}>{i > 0 && ', '}<button type="button" className="lnk" onClick={() => pick(id)}>{g.by.get(id).title}</button></span>);
  const facts = [['Agent', nice(t.agentId)], ['Action', nice(t.action)], ['Attempts', `${t.attempts ?? 0} of ${t.maxAttempts ?? '?'}`], ['Time', span(took)], ['Started', when(t.startedAt, true)], ['Finished', when(t.finishedAt, true)], ['Needs', g.deps.get(t.taskId).length > 0 && links(g.deps.get(t.taskId))], ['Used by', users.length > 0 && links(users)]].filter(([, v]) => v);
  return (
    <section className="card stack" aria-label={`Task: ${t.title}`}>
      <div className="row between wrap"><div className="row wrap"><h2>{t.title}</h2><State s={t.status} /></div><div className="row">{buttons(t)}</div></div>
      {t.error && <p className="err pre">{t.error}</p>}
      {t.note && <p className="muted sm">{t.note}</p>}
      <dl className="facts sm">{facts.flatMap(([k, v]) => [<dt key={k}>{k}</dt>, <dd key={`${k}v`}>{v}</dd>])}</dl>
      <div className="split collapse"><div><h3>Input</h3><Json value={t.input ?? {}} /></div><div><h3>Output</h3>{t.output == null ? <p className="muted sm">No output yet.</p> : <Json value={t.output} />}</div></div>
    </section>
  );
}

export default function Graph({ tasks, buttons }) {
  const g = useMemo(() => place(tasks), [tasks]);
  const [pick, setPick] = useState(null);
  const nodes = useRef(new Map());
  const on = g.by.get(pick);
  const users = (id) => tasks.filter((t) => g.deps.get(t.taskId).includes(id)).map((t) => t.taskId);
  const focus = (id) => { if (!id) return; setPick(id); const el = nodes.current.get(id); el?.focus({ preventScroll: true }); el?.scrollIntoView({ block: 'nearest', inline: 'nearest' }); };
  const order = useMemo(() => [...g.at].sort(([, a], [, b]) => a.col - b.col || a.row - b.row).map(([id]) => id), [g]);
  const key = (e, id) => {
    const p = g.at.get(id);
    const beside = (d) => order.find((x) => g.at.get(x).col === p.col && g.at.get(x).row === p.row + d);
    const to = { ArrowLeft: () => g.deps.get(id)[0], ArrowRight: () => users(id)[0], ArrowUp: () => beside(-1), ArrowDown: () => beside(1) }[e.key];
    if (!to) return;
    e.preventDefault();
    focus(to());
  };
  return (
    <>
      <section className="card stack tight">
        <p className="muted sm">Each line goes from a task to one that needs its result. Choose a task to see its details{on ? '' : '. Arrow keys follow the lines'}.</p>
        <div className="dag" role="group" aria-label="Task graph">
          <div style={{ width: g.width, height: g.height }}>
            <svg width={g.width} height={g.height} aria-hidden="true">{tasks.flatMap((t) => g.deps.get(t.taskId).map((d) => {
              const a = g.at.get(d); const b = g.at.get(t.taskId); const x1 = a.x + W; const y1 = a.y + H / 2; const y2 = b.y + H / 2; const mid = Math.max(24, (b.x - x1) / 2);
              const hot = pick === d || pick === t.taskId;
              return <path key={`${d}>${t.taskId}`} className={hot ? 'hot' : pick ? 'cold' : ''} data-s={g.by.get(d).status} d={`M${x1} ${y1}C${x1 + mid} ${y1} ${b.x - mid} ${y2} ${b.x} ${y2}`} />;
            }))}</svg>
            {order.map((id) => { const t = g.by.get(id); const p = g.at.get(id); return (
              <button key={id} type="button" ref={(el) => { if (el) nodes.current.set(id, el); else nodes.current.delete(id); }} className={`node ${pick === id ? 'on' : ''}`} data-s={t.status} aria-pressed={pick === id} style={{ left: p.x, top: p.y, width: W, height: H }} title={t.title} onClick={() => setPick(pick === id ? null : id)} onKeyDown={(e) => key(e, id)}>
                <b className="trunc">{t.title}</b><small>{stateName(t.status)}{t.status === 'running' && t.progress > 0 && ` ${Math.round(t.progress * 100)}%`}{t.attempts > 1 && `, try ${t.attempts}`}</small>
              </button>
            ); })}
          </div>
        </div>
      </section>
      {on && <Detail t={on} g={g} users={users(on.taskId)} pick={focus} buttons={(t) => <>{buttons(t)}<Btn onClick={() => { nodes.current.get(t.taskId)?.focus(); setPick(null); }}>Close</Btn></>} />}
    </>
  );
}
