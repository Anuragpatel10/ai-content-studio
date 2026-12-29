import { Check, Download, TriangleAlert, X } from 'lucide-react';
import { mmss } from '../../api.js';
import { Banner, Bar, Btn, Empty } from '../../ui.jsx';
import { Origin, latest } from './shared.jsx';

export function Report({ r }) {
  const list = [...r.checks].sort((a, b) => a.ok - b.ok);
  const bad = list.filter((c) => !c.ok).length;
  return (
    <section className="card stack tight">
      <h2>Quality report</h2>
      <p className="muted sm">{bad ? `${bad} of ${list.length} checks need a look.` : `All ${list.length} checks passed.`}</p>
      <ul className="list last checks">{list.map((c) => <li key={c.name} className="row"><span className="icon-box" style={{ color: `var(--${c.ok ? 'ok' : c.severity === 'warning' ? 'warn' : 'bad'})` }}>{c.ok ? <Check size={15} /> : c.severity === 'warning' ? <TriangleAlert size={15} /> : <X size={15} />}</span><div className="grow"><h3>{c.name}<span className="sr">{c.ok ? ': passed' : ': problem'}</span></h3>{c.detail && <p className="muted sm">{c.detail}</p>}</div></li>)}</ul>
    </section>
  );
}

export default function VideoTab({ d, p }) {
  const videos = d.artifacts.filter((a) => a.kind === 'video').sort((a, b) => b.version - a.version);
  const film = latest(videos)[0];
  const url = p.video?.url ?? film?.url;
  const [done, total] = d.renders.reduce((a, r) => [a[0] + r.done, a[1] + r.total], [0, 0]);
  if (!url) return total > 0 ? <section className="card stack tight"><h2>Rendering</h2><Bar v={(done / total) * 100} label="Rendering" /><p className="muted sm mono">{done} of {total} frames</p></section> : <Empty title="No video yet" sub="The finished film appears here after rendering." />;
  return (
    <div className="stack">
      {p.status === 'waiting_for_approval' && <Banner tone="warn" title="Watch it, then approve it" sub="The final video needs your approval."><Btn kind="primary" to={`/movies/${p._id}/overview`}>Go to approval</Btn></Banner>}
      <section className="card stack">
        <video className="film" controls preload="metadata" src={url} aria-label={p.title} />
        <div className="row between wrap"><div>{p.video?.sec > 0 && <p className="mono sm">{mmss(p.video.sec)}</p>}{film && <Origin a={film} />}</div><a className="btn primary" href={url} download={`${p.slug}.mp4`}><Download size={15} />Download MP4</a></div>
      </section>
      {d.report && <Report r={d.report} />}
      {videos.length > 1 && <section className="card stack tight"><h2>Earlier versions</h2><ul className="list last">{videos.slice(1).map((v) => <li key={v._id} className="row between"><span>Version {v.version}</span><a className="lnk" href={v.url} target="_blank" rel="noreferrer">Watch</a></li>)}</ul></section>}
    </div>
  );
}
