import { useEffect, useRef, useState } from 'react';
import { Link, Outlet, useLocation } from 'react-router';
import { AudioLines, BookOpen, Box, CalendarDays, ChartColumn, Check, Clapperboard, Cpu, Files, House, Lightbulb, Menu, Moon, Network, Palette, Pause, Plus, SquarePlay, Sun, TvMinimalPlay, UserRound } from 'lucide-react';
import { useGet, videoLink } from './api.js';
import { adopt } from './theme.js';
import { Art, Badge, Bar, CrumbContext, Toasts } from './ui.jsx';

export const NAV = [
  [null, [['/', 'Home', House, 'blue']]],
  ['MAKE', [['/videos', 'Videos', SquarePlay, 'red'], ['/movies', 'AI studio', Box, 'violet'], ['/voice-studio', 'AI Voice Studio', AudioLines, 'pink'], ['/series', 'Series', TvMinimalPlay, 'indigo'], ['/characters', 'Characters', UserRound, 'teal'], ['/files', 'Files', Files, 'amber']]],
  ['PLAN', [['/ideas', 'Ideas', Lightbulb, 'amber'], ['/launch-plan', 'Launch plan', CalendarDays, 'orange'], ['/overnight', 'Overnight', Moon, 'indigo']]],
  ['GROW', [['/channels', 'Channels', SquarePlay, 'pink'], ['/network', 'Network', Network, 'violet'], ['/analytics', 'Analytics', ChartColumn, 'green']]],
  ['STUDIO', [['/system', 'System', Cpu, 'sky'], ['/guide', 'Guide', BookOpen, 'lime'], ['/theme', 'Theme', Palette, 'pink']]],
];

export const useSummary = () => useGet('/summary', { refetchInterval: 3000 });

export default function Shell() {
  const { pathname } = useLocation();
  const [crumb, setCrumb] = useState('Home');
  const [open, setOpen] = useState(false);
  const main = useRef(null);
  const { data: s, isError } = useSummary();
  const items = NAV.flatMap(([, l]) => l);
  const active = items.find(([to]) => to !== '/' && pathname.startsWith(to)) ?? items[0];
  const name = s?.brand?.name || 'Content Studio';
  const m = s?.metrics;

  useEffect(() => adopt(s?.appearance), [s?.appearance]);
  useEffect(() => { setOpen(false); window.scrollTo(0, 0); main.current?.focus({ preventScroll: true }); }, [pathname]);
  useEffect(() => {
    if (!open) return undefined;
    const esc = (e) => e.key === 'Escape' && setOpen(false);
    document.body.style.overflow = 'hidden';
    addEventListener('keydown', esc);
    return () => { document.body.style.overflow = ''; removeEventListener('keydown', esc); };
  }, [open]);

  return (
    <CrumbContext value={setCrumb}>
      <a className="skip" href="#main">Skip to content</a>
      <header className="top">
        <button type="button" className="menu" aria-label="Menu" aria-expanded={open} aria-controls="side" onClick={() => setOpen(!open)}><Menu size={21} /></button>
        <Link to="/" className="brand"><span><Clapperboard size={17} /></span><span className="trunc">{name}</span></Link>
        <p className="crumb">Studio &nbsp;/&nbsp; {crumb}</p>
        {s?.job && <Link to={`/videos/${s.job.video._id}/producing`} className="top-job mono"><Badge s="working" />{s.job.phase} {s.job.pct}%</Link>}
        <span className="local"><Cpu size={14} color="var(--sky)" />{isError ? 'Server not responding' : 'Runs on this machine'}</span>
        <Link className="btn primary" to="/videos/new" aria-label="New video"><Plus size={15} />New<span className="long" style={{ marginLeft: -3 }}>video</span></Link>
        <Link className="btn theme-btn" to="/theme"><Sun size={16} />Theme</Link>
      </header>
      <div className="frame">
        <aside id="side" className={`side ${open ? 'open' : ''}`}>
          <nav aria-label="Main">
            {NAV.map(([group, list]) => (
              <div key={group ?? 'top'}>
                {group && <h2>{group}</h2>}
                {list.map(([to, label, Icon, c]) => (
                  <Link key={to} to={to} className={`nav ${active[0] === to ? 'on' : ''}`} style={{ '--c': `var(--${c})` }} aria-current={active[0] === to ? 'page' : undefined}>
                    <Icon size={17} />{label}{to === '/videos' && s?.counts.review > 0 && <b><span className="sr">Needs review: </span>{s.counts.review}</b>}
                  </Link>
                ))}
              </div>
            ))}
          </nav>
          {s && (
            <div className="extra">
              <hr />{s.recent.length > 0 && <h2>RECENT VIDEOS</h2>}
              {s.recent.map((v) => <Link key={v._id} className="recent" to={videoLink(v)}><Art art={v.art} label={v.title} /><span>{v.title}</span></Link>)}
              <Link className="engine" to={s.engines && !s.engines.ok ? '/system/engines' : '/system'}>
                <div>{s.hold ? <Pause size={16} color="var(--warn)" /> : s.engines?.ok ? <Check size={16} color="var(--ok)" /> : <Cpu size={16} color="var(--warn)" />}{s.hold ? 'Videos paused' : s.engines ? (s.engines.ok ? 'All engines ready' : s.engines.note || 'Check the engines') : 'This computer'}</div>
                <div className="meters mono">{[['GPU', m.gpu?.pct], ['CPU', m.cpu?.pct], ['RAM', m.memory?.pct], ['Disk', m.disk?.pct]].map(([k, v]) => <div key={k}>{k}<Bar v={v ?? 0} c="sky" label={k} /></div>)}</div>
              </Link>
            </div>
          )}
        </aside>
        <main id="main" ref={main} tabIndex={-1} style={{ '--sec': `var(--${active[3]})` }}><Outlet /></main>
      </div>
      <Toasts />
    </CrumbContext>
  );
}
