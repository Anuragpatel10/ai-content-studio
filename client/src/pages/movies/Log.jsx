import { useEffect, useState } from 'react';
import { api } from '../../api.js';
import { Select } from '../../ui.jsx';
import { nice } from './shared.jsx';

export default function Log({ p }) {
  const [logs, setLogs] = useState([]);
  const [level, setLevel] = useState('');
  const [error, setError] = useState('');
  useEffect(() => {
    let gone = false; let timer; let last = '';
    const poll = async () => {
      try {
        const { logs: more } = await api(`/movies/${p._id}/logs${last ? `?after=${last}` : ''}`);
        if (gone) return;
        if (more.length) { last = more.at(-1)._id; setLogs((l) => { const seen = new Set(l.map((x) => x._id)); return [...l, ...more.filter((x) => !seen.has(x._id))].slice(-2000); }); }
        setError('');
      } catch (e) { if (!gone) setError(e.message); }
      if (!gone) timer = setTimeout(poll, 2500);
    };
    poll();
    return () => { gone = true; clearTimeout(timer); };
  }, [p._id]);
  const list = logs.filter((l) => !level || l.level === level || (level === 'warn' && l.level === 'error')).toReversed();
  return (
    <div className="stack">
      <div className="row"><Select className="btn" aria-label="Show" options={[['', 'Everything'], ['warn', 'Warnings and errors'], ['error', 'Errors only']]} value={level} onChange={setLevel} /><span className="muted sm">Newest first</span></div>
      {error && <p className="err sm">{error}</p>}
      <section className="card"><ol className="log mono">{list.map((l) => <li key={l._id} data-l={l.level}><time>{new Date(l.at).toLocaleTimeString('en-GB')}</time><span className="log-who">{l.agentId ? nice(l.agentId) : 'Studio'}</span><span>{l.message}</span></li>)}</ol>{!list.length && <p className="muted">Nothing logged yet.</p>}</section>
    </div>
  );
}
