import { Navigate, useParams, useSearchParams } from 'react-router';
import { Box, Check, Search, SquarePlay } from 'lucide-react';
import { Banner, Btn, Empty, Input, Load, Page, Tabs, Text } from '../ui.jsx';
import { useSummary } from '../Shell.jsx';

const TABS = { start: 'Start here', videos: 'Videos', studio: 'AI studio', plan: 'Plan and grow', help: 'Fix a problem' };

/** Everything on the page except the first steps. The long version is docs/GUIDE.md: change both together. Rows are [name, text, address, link label]. */
const TOPICS = [
  { tab: 'videos', title: 'What each status means', rows: [
    ['Draft', 'The script is there, or the video is still empty. Read it, then produce the video.', '/videos?status=draft', 'See drafts'],
    ['Writing', 'The AI is writing the script. You can leave the page.'],
    ['Working', 'The studio is making the video. Keep the computer on.'],
    ['Needs review', 'The video is finished, or you changed it after it was made.', '/videos?status=review', 'See videos to review'],
    ['Ready', 'You approved it on the Overnight page. Upload it to YouTube.', '/videos?status=ready', 'See ready videos'],
    ['Published', 'You added its YouTube link.'],
    ['Failed', 'A step stopped. Open the video to read why, then try again.', '/videos?status=failed', 'See failed videos'],
  ] },
  { tab: 'videos', title: 'Inside a video', sub: 'Every video has six tabs. Undo and Save work across all of them.', rows: [
    ['Setup', 'Video type, art style, narrator, captions and format.'],
    ['Script', 'Edit each scene: the words, the voice and the picture. You can rewrite a line, or draw or upload a picture.'],
    ['Edit', 'Split or trim scenes on a timeline, and set the voice volume.'],
    ['Video & YouTube', 'Watch and download the video, choose a title and thumbnail, and add the YouTube link.'],
    ['Dub & reshape', 'Make a Short from chosen scenes, change the format, or make a copy for another language.'],
    ['Activity', 'What happened to this video, newest first.'],
  ] },
  { tab: 'videos', title: 'Good to know', rows: [
    ['Changing a finished video', 'After you change a scene, the setup or the volume, produce the video again before you publish it. A new title, description or tags do not need that.'],
    ['Making it again', 'Only changed lines are recorded again, and only missing pictures are drawn. To replace a picture, make a new one in the Script tab.'],
    ['Art style', 'A new style is used for new pictures only.'],
    ['Another language', 'You get a copy to translate yourself. The voices speak Hindi and English.'],
    ['Music', 'These videos have voice only. Add music in a video editor or YouTube Studio.'],
    ['AI voice note', 'The description says the voice is made by AI. The voice licence asks for this, so keep the line.'],
    ['Characters', 'Save a name, a look and a voice. Choose who is in a video, or let the AI use them when the topic fits.', '/characters', 'Open Characters'],
    ['Words said wrongly', 'Add the word on the Network page and write how it sounds in Hindi letters. You can listen to it first.', '/network', 'Open Network'],
  ] },
  { tab: 'studio', title: 'Kinds of film', sub: 'Describe the film in one sentence. You can choose the kind, or let the studio choose.', rows: [
    ['3D animation', 'Stories with characters. Needs Blender.'],
    ['Explainer', 'Teaching with diagrams, charts and narration. Check the listed facts, because nothing is looked up on the web.'],
    ['Advertisement', 'Short product films. Without a video model, clips are pictures with a camera move.'],
    ['2D illustrated story', 'Drawn pictures that move gently as a whole.'],
    ['Realistic video', 'Shots from an AI video model. You have to set one up first.', '/movies/providers', 'Open Providers'],
  ] },
  { tab: 'studio', title: 'How much you decide', rows: [
    ['Autonomous', 'Never stops for approval. You see the finished film.'],
    ['Supervised', 'You approve the script and the final video.'],
    ['Manual', 'Waits for you at every checkpoint.'],
    ['When you reject something', 'The step that caused it runs again with your note, and so does everything built on it.'],
  ] },
  { tab: 'studio', title: 'Cost and limits', sub: 'A film pauses and tells you why when it reaches a limit.', rows: [
    ['Money and credits', 'Both start at 0, so no paid service can run until you raise them.'],
    ['AI calls', 'Starts at 60. Calls count towards your own Claude or ChatGPT usage.'],
    ['Working time', 'Starts at 240 minutes.'],
    ['Repairs', 'Starts at 2. This is how often a failed check may redo work.'],
  ] },
  { tab: 'studio', title: 'After the film is made', rows: [
    ['Editor', 'Cut, reorder and fade scenes, and change subtitles and volume. The original film stays as it is.'],
    ['Tall or square', 'Export 9:16 or 1:1 from the editor. The sides of the picture are cut off.'],
    ['Library', 'Keep a 3D character or place, and use it in another film.', '/movies/library', 'Open Library'],
    ['Remove', 'Takes the film out of the studio. Its files stay in the projects folder.'],
  ] },
  { tab: 'plan', title: 'Plan', rows: [
    ['Ideas', 'Tell the AI what you want ideas about, or start from a festival, a YouTube search or a viewer’s question.', '/ideas', 'Open Ideas'],
    ['Daily ideas', 'Off until you turn them on, because they use your AI limits every day.', '/ideas', 'Open Ideas'],
    ['Launch plan', 'Four weeks for one channel. Choose which video comes out on which day. It does not make or publish them.', '/launch-plan', 'Open Launch plan'],
    ['Overnight', 'Add videos in the evening and put them in order. In the morning, approve or reject each one. Keep the computer on.', '/overnight', 'Open Overnight'],
    ['Series', 'Keep episodes in order. The AI reads the earlier ones, so that names, characters and looks can stay the same.', '/series', 'Open Series'],
  ] },
  { tab: 'plan', title: 'Grow', rows: [
    ['Link a channel', 'Use its handle, such as @yourchannel. The studio reads only what YouTube shows to everyone.', '/channels', 'Open Channels'],
    ['Channel brief', 'The AI reads it for every script and idea, so say who watches and what tone you want.', '/channels', 'Open Channels'],
    ['Public views', 'Your latest 15 videos, checked every six hours while the studio runs. Views per day appear from the second day.', '/analytics', 'Open Analytics'],
    ['What works', 'Your videos that got more views than usual. Needs at least five public videos.', '/ideas/what-works', 'Open What works'],
    ['Watch time and subscribers', 'Not available here. See them in YouTube Studio.'],
  ] },
  { tab: 'help', title: 'Something stopped', rows: [
    ['The AI is not signed in', 'For Claude, run “claude” in a terminal and type /login. For Codex, run “codex login”.', '/system/ai', 'Open AI settings'],
    ['A usage limit is reached', 'Wait, or switch between Claude and Codex. You can also let the studio switch by itself.', '/system/ai', 'Open AI settings'],
    ['The voices did not download', 'Check the internet connection, then choose Try again.', '/system/engines', 'Check engines'],
    ['Renders are paused', 'The graphics card is too hot, the disk is nearly full, or the computer is on battery. Work goes on by itself afterwards.', '/system/protection', 'Open Protection'],
    ['A night video did not start', 'Check that the night queue is on and that the hours are right.', '/overnight', 'Open Overnight'],
    ['Scenes are locked', 'The studio is working on this video. Wait, or cancel the job. Your script is kept.'],
    ['The video file is missing', 'Produce the video again.'],
    ['YouTube will not confirm a link', 'Set the video to Unlisted or Public on YouTube and allow embedding.'],
    ['An AI studio film does nothing', 'Open it and look for an approval, or check whether it is paused.', '/movies', 'Open AI studio'],
    ['The computer or studio stopped', 'Start the studio again. Unfinished jobs continue by themselves.'],
  ] },
  { tab: 'help', title: 'Your files and privacy', rows: [
    ['Backups', 'Made every night, or when you next open the studio. They hold text and settings, not pictures, recordings or videos.', '/system/storage', 'Open Backups'],
    ['Disk space', 'Clean-up removes only files that nothing uses.', '/system/storage', 'Open Storage'],
    ['What the AI receives', 'Your topics, notes, briefs, scripts and character descriptions, and the earlier episodes of a series. For ideas, also your video titles and public view counts.'],
    ['What stays here', 'Voices for your videos and the video files are made on this computer.'],
    ['Publishing', 'The studio never publishes. You upload every video yourself.'],
  ] },
];

const wordsOf = (q) => q.toLowerCase().split(/\s+/).filter(Boolean);
/** Rows that contain every word; a topic whose own title matches keeps all its rows. */
function find(q) {
  const words = wordsOf(q);
  const has = (s) => words.every((w) => s.toLowerCase().includes(w));
  return TOPICS.map((t) => ({ ...t, rows: has(t.title) ? t.rows : t.rows.filter(([a, b]) => has(`${t.title} ${a} ${b}`)) })).filter((t) => t.rows.length);
}

const Topic = ({ t, from }) => (
  <section className="card">
    {from && <p className="eyebrow sec">{TABS[t.tab]}</p>}
    <h2>{t.title}</h2>
    {t.sub && <p className="muted">{t.sub}</p>}
    <dl className="guide-rows">{t.rows.map(([name, text, to, label]) => (
      <div key={name}><dt>{name}</dt><dd>{text}</dd>{to && <dd><Btn kind="link" to={to}>{label}</Btn></dd>}</div>
    ))}</dl>
  </section>
);

/** Ticks come from real data. A step nobody can measure counts as done once a later one is. */
function First({ s }) {
  const c = s.counts;
  const made = (c.review ?? 0) + (c.ready ?? 0) + (c.published ?? 0) > 0;
  const steps = [
    [s.channels.all > 0, 'Add a channel', 'Say who it is for and write a short brief. The AI reads the brief for every script.', '/channels', 'Open Channels'],
    [c.all > 0, 'Choose a topic', 'One sentence is enough. You can also paste your own script.', '/videos/new', 'New video'],
    [made, 'Read the script', 'Correct the lines and check the facts. AI can be wrong.', '/videos?status=draft', 'See drafts'],
    [made, 'Produce the video', 'The studio records the voices, draws the pictures and makes the file. Each picture takes a minute or two.', '/videos?status=draft', 'See drafts'],
    [c.published > 0, 'Watch it and upload it', 'Download the video and upload it in YouTube Studio. Then paste its link into the studio.', '/videos?status=review,ready', 'See finished videos'],
  ];
  const next = steps.findIndex(([done]) => !done);
  return (
    <>
      {!s.engines.ok && <Banner tone="warn" title={s.engines.note} sub="Check this before you make a video."><Btn to="/system/engines">Open engines</Btn></Banner>}
      <section>
        <h2 className="sect" style={{ marginTop: 0 }}>{next < 0 ? 'From topic to YouTube' : 'Your first video'}</h2>
        <ol className="steps-first">{steps.map(([done, t, sub, to, go], i) => (
          <li key={t} className={`card row wrap guide-step ${done ? 'done' : ''}`} aria-current={i === next ? 'step' : undefined}>
            <span className="n mono">{done ? <Check size={15} aria-label="Done" /> : i + 1}</span><Text title={t} sub={sub} /><Btn kind={i === next ? 'primary' : ''} to={to}>{go}</Btn>
          </li>
        ))}</ol>
      </section>
    </>
  );
}

const WAYS = [
  [SquarePlay, 'red', 'Videos', 'Narrated picture stories for a channel.', ['Pictures with a slow camera move, voice and captions', 'Landscape or Short', 'Can be made overnight', 'Prepares the title, tags and thumbnail for YouTube'], '/videos/new', 'New video'],
  [Box, 'violet', 'AI studio', 'Animated films, explainers and adverts.', ['Moving scenes with voice, music and subtitles', 'Landscape first, then tall or square from the editor', 'Starts from one sentence', 'Not linked to a channel'], '/movies/new', 'New production'],
];

const Start = () => {
  const q = useSummary();
  return (
    <>
      <Load q={q}>{(s) => <div className="stack"><First s={s} /></div>}</Load>
      <section>
        <h2 className="sect" style={{ marginTop: 0 }}>Two ways to make a video</h2>
        <div className="grid" style={{ '--n': 2 }}>{WAYS.map(([I, tone, t, sub, points, to, go]) => (
          <section className="card stack tight" key={t}>
            <div className="row"><span className="icon-box" style={{ color: `var(--${tone})` }}><I size={17} /></span><Text title={t} sub={sub} /></div>
            <ul className="guide-points">{points.map((p) => <li key={p}>{p}</li>)}</ul>
            <div><Btn to={to}>{go}</Btn></div>
          </section>
        ))}</div>
      </section>
    </>
  );
};

export default function Guide() {
  const { tab = 'start' } = useParams();
  const [params, setParams] = useSearchParams();
  const q = params.get('q') ?? '';
  if (!Object.hasOwn(TABS, tab)) return <Navigate to="/guide" replace />;
  const searching = wordsOf(q).length > 0;
  const found = searching ? find(q) : [];
  const n = found.reduce((a, t) => a + t.rows.length, 0);
  const search = (x) => setParams(x ? { q: x } : {}, { replace: true });
  return (
    <Page crumb={searching ? 'Guide / Search' : `Guide / ${TABS[tab]}`} eyebrow="Studio / Help" title="Guide" sub="How the studio works, and what to do when something stops.">
      <div className="guide-search" role="search"><Search size={16} aria-hidden /><Input type="search" aria-label="Search the guide" placeholder="Search, for example: captions, backup, paused" value={q} onChange={search} /></div>
      <Tabs items={Object.entries(TABS).map(([k, l]) => [k === 'start' ? '/guide' : `/guide/${k}`, l, !searching && k === tab])} />
      <p className="sr" role="status">{searching ? `${n} ${n === 1 ? 'answer' : 'answers'}` : ''}</p>
      <div className="stack">
        {searching ? (found.length ? found.map((t) => <Topic key={t.title} t={t} from />) : <Empty icon={Search} title={`Nothing about “${q.trim()}”`} sub="Try one simpler word, or open Fix a problem."><Btn onClick={() => search('')}>Clear search</Btn><Btn to="/guide/help">Fix a problem</Btn></Empty>)
          : tab === 'start' ? <Start /> : TOPICS.filter((t) => t.tab === tab).map((t) => <Topic key={t.title} t={t} />)}
      </div>
    </Page>
  );
}
