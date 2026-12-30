import { Fragment, useEffect, useState } from 'react';
import { Copy } from 'lucide-react';
import { api } from '../../api.js';
import { Btn, Select, toast } from '../../ui.jsx';
import { nice } from './shared.jsx';

const MANY = 100;
export default function Log({ d, p }) {
  const names = Object.fromEntries(d.tasks.map((t) => [t.taskId, t.title]));
  const [all, setAll] = useState(false);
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
  const finished = new Set(logs.filter((l) => /^Finished "/.test(l.message)).map((l) => l.taskId));
  // The short view leaves out saved files, and the start of a task that has finished.
  const minor = (l) => l.level === 'info' && l.taskId && (/^Saved /.test(l.message) || (finished.has(l.taskId) && names[l.taskId] === l.message));
  const list = logs.filter((l) => (level === '' ? !minor(l) : level === 'all' || l.level === level || (level === 'warn' && l.level === 'error'))).toReversed();
  const days = new Set(list.map((l) => new Date(l.at).toDateString()));
  const show = all ? list : list.slice(0, MANY);
  const copy = () => navigator.clipboard.writeText(list.toReversed().map((l) => `${l.at} ${l.level} ${l.agentId || 'studio'} ${l.message}`).join('\n')).then(() => toast('Log copied'), () => toast('The browser did not allow copying', true));
  return (
    <div className="stack">
      <div className="row wrap"><Select className="btn" aria-label="Show" options={[['', 'Main events'], ['all', 'Everything'], ['warn', 'Warnings and errors'], ['error', 'Errors only']]} value={level} onChange={setLevel} /><span className="muted sm grow">{list.length} {list.length === 1 ? 'line' : 'lines'}, newest first</span><Btn disabled={!list.length} onClick={copy}><Copy size={15} />Copy</Btn></div>
      {error && <p className="err sm">{error}</p>}
      <section className="card stack tight"><ol className="log">{show.map((l, i) => {
        const day = days.size > 1 && new Date(l.at).toDateString() !== (i > 0 && new Date(show[i - 1].at).toDateString()) && new Date(l.at).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
        return <Fragment key={l._id}>{day && <li className="log-day"><b>{day}</b></li>}<li data-l={l.level}><time className="mono">{new Date(l.at).toLocaleTimeString('en-GB')}</time><span className="log-who">{l.agentId ? nice(l.agentId) : 'Studio'}</span><span>{l.message}</span></li></Fragment>;
      })}</ol>{list.length > show.length && <div><Btn onClick={() => setAll(true)}>Show all {list.length}</Btn></div>}
        {!list.length && <p className="muted">{logs.length ? (level === 'warn' ? 'No warnings or errors.' : 'No errors.') : 'Nothing logged yet.'}</p>}</section>
    </div>
  );
}
