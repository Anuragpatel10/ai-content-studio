import { AudioLines, Box, Clapperboard, Copy, FileText, Film, Images, Mic, Music, RefreshCw, TriangleAlert, Wrench } from 'lucide-react';
import { Link } from 'react-router';
import { useGet } from '../../api.js';
import { Banner, Btn, Empty, Load, Page, toast } from '../../ui.jsx';
import { Pill, Section, nice, span, words } from './shared.jsx';

/** The parts of a film, in order: icon, title, and what happens when nothing makes it. */
const JOBS = {
  llm: [FileText, 'Script and planning', 'Without it, the studio falls back to a simple built-in script.'],
  image: [Images, 'Pictures'],
  video: [Film, 'Moving shots', 'Nothing is set up, so the studio uses a still picture with a camera move and labels it. Films work without this. It matters most for the “Realistic video” kind.'],
  'image-to-3d': [Box, '3D characters'],
  voice: [Mic, 'Voices', 'Voices are turned off, so films have subtitles only.'],
  music: [Music, 'Music'], 'sound-effects': [AudioLines, 'Sound effects'], render: [Clapperboard, 'Putting the film together'],
};
const PROOF = { run: '', 'fake-server': 'Not tried for real yet. The studio’s part was tested only with a stand-in, so the first use may need a fix.', never: 'Not tried yet.' };

const link = (href, text) => <a className="lnk" href={href} target="_blank" rel="noreferrer">{text}</a>;
const copy = (text) => navigator.clipboard.writeText(text).then(() => toast('Copied'), () => toast('The browser did not allow copying', true));
const Env = ({ children }) => <div><div className="row between"><span>Add this to the file <b>server/.env</b>. Create the file if it is not there.</span><Btn kind="link" onClick={() => copy(children)}><Copy size={14} />Copy</Btn></div><pre className="json mono">{children}</pre></div>;
const RESTART = 'Restart Content Studio, then choose Check again on this page.';
const PRIVATE = 'Keep the key private. Put it only in that file.';
/** How to turn a provider on. The full list of settings is in movie/PROVIDER_CONFIGURATION.md. */
const SETUP = {
  'llm/claude': ['Open System, then AI, choose Claude or Codex, and follow the sign-in steps there.'],
  'image/claude': ['Open System, then AI, choose Claude or Codex, and follow the sign-in steps there.'],
  'image/comfyui': [<>Install {link('https://docs.comfy.org/installation/manual_install', 'ComfyUI')}.</>, <>Put an image model (a “checkpoint”) in the folder <b>ComfyUI/models/checkpoints</b>.</>, <>Start it with <b>python main.py</b>, and leave it running. The studio finds it by itself.</>],
  'video/comfyui': [<>Install and start {link('https://docs.comfy.org/installation/manual_install', 'ComfyUI')}.</>, <>Download the three {link('https://docs.comfy.org/tutorials/video/wan/wan2_2', 'Wan 2.2 5B files')}, about 17 GB together, into the folders its guide names.</>, 'Leave ComfyUI running. The studio finds it by itself. A computer with little memory may be too slow.'],
  'video/runway': ['Make an API key at Runway and buy credits there.', <Env>{'MOVIE_VIDEO_PROVIDER=runway\nRUNWAYML_API_SECRET=your-key'}</Env>, PRIVATE, RESTART, 'In each film, raise the limit for provider credits above 0.'],
  'video/gemini': ['Make a Gemini API key in a Google project with billing.', <Env>{'MOVIE_VIDEO_PROVIDER=gemini\nGEMINI_API_KEY=your-key'}</Env>, PRIVATE, RESTART, 'In each film, raise the limit for money above 0.'],
  'image-to-3d/hunyuan3d': [<>Install {link('https://github.com/Tencent/Hunyuan3D-2', 'Hunyuan3D-2')}.</>, <>Start it with <b>python api_server.py --host 127.0.0.1 --port 8081</b>, and leave it running. The studio finds it by itself.</>],
  'image-to-3d/trellis': [<>Install {link('https://github.com/IgorAherne/trellis-stable-projectorz', 'trellis-stable-projectorz')}. It has an installer for Windows.</>, 'Start its API server and leave it running. The studio finds it by itself.'],
  'voice/ai-voice': [<>Install VoxCPM2 in the AI Voice Studio, under <Link className="lnk" to="/voice-studio/models">Model Manager</Link>.</>, <>Choose a narrator in the <Link className="lnk" to="/voice-studio/voices">Voice Library</Link>. Characters with the same name as in the film use their own voice. Without a narrator, one is made for you.</>, <>Choose <b>With feeling</b> when you make a film.</>],
  'voice/command': ['Use any program that writes a 16-bit WAV file.', <Env>{'MOVIE_VOICE_PROVIDER=command\nMOVIE_VOICE_COMMAND=\'["my-tts","--voice","{voice}","--out","{out}","{text}"]\''}</Env>, RESTART],
};

/** What the last jobs in films showed. Nothing is said before the first one. */
const past = (m) => m && [
  `${m.done + m.failed} ${m.done + m.failed === 1 ? 'job' : 'jobs'}, ${m.failed ? `${m.failed} failed` : 'none failed'}`,
  m.typicalMs != null && `usually ${span(m.typicalMs)}`,
  m.peakGb != null && `up to ${m.peakGb} of ${m.totalGb} GB of graphics memory in use, other programs included`,
].filter(Boolean).join('; ');
const Facts = ({ p }) => {
  const list = [['Makes', words((p.capabilities ?? []).map(nice))], ['Cost', words(p.cost)], ['Runs', p.local ? 'On this computer' : p.paid ? 'Online. Your descriptions and pictures are sent to the company.' : 'Online, with your own sign-in'], ['Lately', past(p.measured)]].filter(([, v]) => v);
  return <dl className="facts sm">{list.flatMap(([a, b]) => [<dt key={a}>{a}</dt>, <dd key={`${a}v`}>{b}</dd>])}</dl>;
};
const Badges = ({ p }) => <span className="row wrap pills">{p.active && <Pill tone={p.ready ? 'ok' : 'bad'}>{p.ready ? 'In use' : 'Chosen, but not ready'}</Pill>}{!p.active && <Pill tone="wait">{p.ready ? 'Ready' : 'Not set up'}</Pill>}{p.paid && <Pill tone="warn">Paid</Pill>}</span>;

function Tool({ p }) {
  const steps = SETUP[`${p.category}/${p.id}`];
  return (
    <li className="stack tight"><div className="row wrap between"><h3>{p.name}</h3><Badges p={p} /></div>
      {p.why && <p className="sm"><b>Why this one:</b> {p.why}</p>}
      <Facts p={p} />
      {!p.ready && <p className="muted sm">{p.note}</p>}
      {PROOF[p.verified] && <p className="sm">{PROOF[p.verified]}</p>}
      {!p.ready && (steps ? <details className="pv-more"><summary>How to set it up</summary><ol className="pv-steps" style={{ marginTop: 8 }}>{steps.map((x, i) => <li key={i}>{x}</li>)}</ol></details> : p.needs && <p className="sm">Needs: {words(p.needs)}</p>)}
    </li>
  );
}

function Job({ k, list }) {
  const [Icon, title, none] = JOBS[k] ?? [Wrench, nice(k)];
  const now = list.filter((p) => p.active);
  const others = list.filter((p) => !p.active);
  return (
    <section className="card pv-job"><span className="icon-box"><Icon size={19} /></span>
      <div>
        <h2>{title}</h2>
        {now.length ? <ul className="list last">{now.map((p) => <Tool key={p.id} p={p} />)}</ul> : <p className="muted sm">{none ?? 'Nothing is set up for this yet.'}</p>}
        {others.length > 0 && <details className="pv-more"><summary>Other choices ({others.length})</summary><ul className="list last">{others.map((p) => <Tool key={p.id} p={p} />)}</ul></details>}
      </div>
    </section>
  );
}

export default function Providers() {
  const q = useGet('/movies/providers', { refetchInterval: 15_000 });
  return (
    <Page crumb="AI studio / Providers" eyebrow="Make / AI studio" title="Providers" sub="The tool that makes each part of a film, and what it costs." action={<Btn disabled={q.isFetching} onClick={() => q.refetch()}><RefreshCw size={15} />Check again</Btn>}>
      <Section />
      <Load q={q}>{({ providers = [] }) => {
        if (!providers.length) return <Empty title="No providers listed" sub="The server sent an empty list." />;
        const groups = Map.groupBy(providers, (p) => p.category);
        const keys = [...Object.keys(JOBS).filter((k) => groups.has(k)), ...[...groups.keys()].filter((k) => !(k in JOBS))];
        const now = providers.filter((p) => p.active);
        const broken = now.filter((p) => !p.ready);
        const paid = now.filter((p) => p.paid);
        const cost = paid.length ? `${paid.map((p) => p.name).join(' and ')} ${paid.length === 1 ? 'costs' : 'cost'} money.` : 'None of the tools in use is paid. Writing and drawing count towards your Claude or ChatGPT limits.';
        return (
          <div className="stack">
            {broken.length ? <Banner tone="bad" icon={TriangleAlert} title={`Not ready: ${broken.map((p) => p.name).join(', ')}`} sub="Films that need this will stop or use something simpler. The steps are below." /> : <Banner title="Everything in use is ready" sub={cost} />}
            {keys.map((k) => <Job key={k} k={k} list={groups.get(k)} />)}
            <p className="muted sm">The studio never starts using a paid tool by itself. You have to choose it in the settings file first. A film keeps the tool it began with, unless that tool stops working.</p>
          </div>
        );
      }}</Load>
    </Page>
  );
}
