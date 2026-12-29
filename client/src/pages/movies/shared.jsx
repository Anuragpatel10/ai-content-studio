import { useEffect, useState } from 'react';
import { Box, Clapperboard, FileText, Film, Images, LayoutPanelTop, Mountain, PersonStanding, ShieldCheck, UserRound } from 'lucide-react';

export const STAGES = [
  ['script', 'Script', FileText], ['storyboard', 'Storyboard', LayoutPanelTop], ['characters', 'Characters', UserRound], ['images', 'Images', Images], ['models', '3D models', Box],
  ['animation', 'Animation', PersonStanding], ['scene', 'Scene', Mountain], ['rendering', 'Rendering', Film], ['qa', 'QA', ShieldCheck], ['final', 'Final video', Clapperboard],
];
const STATE = {
  draft: ['Draft', 'wait'], pending: ['Waiting', 'wait'], queued: ['Queued', 'wait'], running: ['Working', 'work'], working: ['Working', 'work'], paused: ['Paused', 'warn'],
  waiting: ['Needs approval', 'warn'], waiting_for_approval: ['Needs approval', 'warn'], completed: ['Done', 'ok'], done: ['Done', 'ok'], approved: ['Approved', 'ok'],
  rejected: ['Rejected', 'bad'], failed: ['Failed', 'bad'], cancelled: ['Cancelled', 'wait'], idle: ['Idle', 'wait'],
};
export const State = ({ s, children }) => { const [label, tone] = STATE[s] ?? [s, 'wait']; return <span className="badge" style={{ '--t': `var(--${tone})` }}>{children ?? label}</span>; };
export const stateName = (s) => STATE[s]?.[0] ?? s;
export const GATES = { script: 'Script', 'character-design': 'Character design', 'environment-design': 'Environment design', 'character-3d': '3D character', 'animation-preview': 'Animation', 'final-video': 'Final video' };

/** "image-to-3d" → "Image to 3d". Used only where the server gives no name. */
export const nice = (s = '') => { const t = s.replaceAll('-', ' ').replace(/\b3d\b/, '3D'); return t.charAt(0).toUpperCase() + t.slice(1); };
export const span = (ms) => {
  if (!ms) return '–';
  const s = Math.round(ms / 1000);
  return s < 1 ? '<1 s' : s < 60 ? `${s} s` : s < 3600 ? `${Math.floor(s / 60)} min ${s % 60} s` : `${Math.floor(s / 3600)} h ${Math.floor((s % 3600) / 60)} min`;
};
export const cost = (c) => [`$${(c?.usd ?? 0).toFixed(2)}`, c?.credits > 0 && `${c.credits} credits`].filter(Boolean).join(' + ');
export const live = (s) => ['running', 'paused', 'waiting_for_approval'].includes(s);

/** Where something really came from. Fallback geometry is always marked. */
export const Origin = ({ a }) => (
  <span className="origin">{a.procedural && <span className="badge" style={{ '--t': 'var(--warn)' }}>Procedural</span>}<span className="muted sm">{a.label || a.provider}</span></span>
);

export const StageStrip = ({ stages }) => (
  <ol className="stage-strip" aria-label="Stages">{STAGES.map(([k, label]) => <li key={k} data-s={stages?.[k] ?? 'pending'} title={`${label}: ${stateName(stages?.[k] ?? 'pending')}`}><span className="sr">{label}: {stateName(stages?.[k] ?? 'pending')}</span></li>)}</ol>
);

/** Newest version of each artifact, in the order given. */
export function latest(artifacts) {
  const top = new Map();
  for (const a of artifacts) { const k = `${a.kind}/${a.name}`; if (!top.has(k) || top.get(k).version < a.version) top.set(k, a); }
  return [...top.values()];
}

/** A JSON file from the project folder. */
export function useFile(url) {
  const [s, set] = useState({});
  useEffect(() => {
    if (!url) return undefined;
    const stop = new AbortController();
    set({});
    fetch(url, { signal: stop.signal }).then((r) => { if (!r.ok) throw new Error('The file could not be read'); return r.json(); }).then((data) => set({ data }), (e) => { if (!stop.signal.aborted) set({ error: e.message }); });
    return () => stop.abort();
  }, [url]);
  return s;
}
export const Json = ({ value }) => <pre className="json mono" tabIndex={0}>{typeof value === 'string' ? value : JSON.stringify(value, null, 2)}</pre>;
