import { Navigate, useParams, useSearchParams } from 'react-router';
import { Check, Search, TriangleAlert } from 'lucide-react';
import { Badge, Banner, Btn, Empty, Input, Load, Page, Tabs, Text, Thumb } from '../ui.jsx';
import { FILM_PICS, stylePic, typePic } from '../looks.js';
import { useSummary } from '../Shell.jsx';

const TABS = { start: 'Start here', videos: 'Videos', studio: 'AI studio', plan: 'Plan and grow', help: 'Fix a problem' };

/** Everything on the page except the first steps. The long version is docs/GUIDE.md: change both together. Rows are [name, text, address, link label]. An address that starts with `:` is a tab of the newest video. */
const TOPICS = [
  { tab: 'videos', title: 'What each status means', badge: true, rows: [
    ['Draft', 'The script is there, or the video is still empty. Read it, then produce the video.', '/videos?status=draft', 'See drafts'],
    ['Writing', 'The AI is writing the script. You can leave the page.'],
    ['Working', 'The studio is making the video. Keep the computer on.'],
    ['Needs review', 'The video is finished, or you changed it after it was made.', '/videos?status=review', 'See videos to review'],
    ['Ready', 'You approved it on the Overnight page. Upload it to YouTube.', '/videos?status=ready', 'See ready videos'],
    ['Published', 'You added its YouTube link.'],
    ['Failed', 'A step stopped. The Videos page shows why. Then try again.', '/videos?status=failed', 'See failed videos'],
  ] },
  { tab: 'videos', title: 'Inside a video', sub: 'Every video has six tabs. Undo and Save work across all of them. Open shows the tab in your newest video.', rows: [
    ['Script', 'Read the whole script, or edit scene by scene: the words, the voice, the picture and the order.', ':script', 'Open'],
    ['Setup', 'Video type, art style, narrator, captions and format.', ':setup', 'Open'],
    ['Timeline', 'Split or trim scenes on a timeline, and set the voice volume.', ':edit', 'Open'],
    ['Video & YouTube', 'Watch and download the video, choose a title and thumbnail, and add the YouTube link.', ':youtube', 'Open'],
    ['Regenerate', 'The button at the top. It makes a new version with a new script, new pictures or new voices. The earlier version stays.'],
    ['Make copies', 'Make a Short from chosen scenes, change the format, or make a copy for another language.', ':dub', 'Open'],
    ['Activity', 'What happened to this video, newest first.', ':activity', 'Open'],
  ] },
  { tab: 'videos', title: 'How long it takes', sub: 'The times depend on your computer and on how busy the AI is.', rows: [
    ['The script', 'Usually a few minutes. You can leave the page.'],
    ['The pictures', 'About one to two minutes each. A video with 8 new pictures needs roughly 8 to 16 minutes.'],
    ['Many videos', 'They are made one after another. Add them to the night queue, and look at them in the morning.', '/overnight', 'Open Overnight'],
  ] },
  { tab: 'videos', title: 'Good to know', rows: [
    ['Changing a finished video', 'After you change a scene, the setup or the volume, produce the video again before you publish it. A new title, description or tags do not need that.'],
    ['Making it again', 'Only changed lines are recorded again, and only missing pictures are drawn. To replace a picture, make a new one in the Script tab.'],
    ['Art style', 'A new style is used for new pictures only.'],
    ['Another language', 'You get a copy to translate yourself. The voices speak Hindi and English.'],
    ['Music', 'These videos have voice only. Add music in a video editor or YouTube Studio.'],
    ['Cost of a video', 'Scripts and pictures use your own Claude or Codex plan and count towards its limits. Voices and the video file are made here, for free.', '/system/ai', 'Open AI settings'],
    ['Voices with feeling', 'The AI Voice Studio speaks with feeling, copies a voice you may use, and gives each character its own. Choose “With feeling” under Voices when you make a video or a film.', '/voice-studio', 'Open AI Voice Studio'],
    ['AI voice note', 'The description says the voice is made by AI. The voice licence asks for this, so keep the line.'],
    ['Characters', 'Save a name, a look and a voice. Choose who is in a video, or let the AI use them when the topic fits.', '/characters', 'Open Characters'],
    ['Files', 'Search all pictures, clips, sounds, 3D models and characters. See where each is used, and give it tags.', '/files', 'Open Files'],
    ['Words said wrongly', 'Add the word on the Network page and write how it sounds in Hindi letters. You can listen to it first.', '/network', 'Open Network'],
  ] },
  { tab: 'studio', title: 'Kinds of film', sub: 'Describe the film in one sentence. You can choose the kind, or let the studio choose.', rows: [
    ['3D animation', 'Stories with characters. Needs Blender.'],
    ['Explainer', 'Teaching with diagrams, charts and narration. Check the listed facts. They are looked up on the web only if you turn that on under System > AI.'],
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
    ['Overview', 'Watch the film, download it, edit it, or make a similar one with the same idea and settings.'],
    ['Regenerate', 'Makes the whole film again as a new version. Say what should be different. The earlier film stays.'],
    ['Editor', 'Cut, reorder and fade scenes, and change subtitles and volume. The original film stays as it is.'],
    ['Tall or square', 'Export 9:16 or 1:1 from the editor. The sides of the picture are cut off.'],
    ['Library', 'Keep 3D characters and places. Choose one or more, and make a new film with them.', '/movies/library', 'Open Library'],
    ['Remove', 'Takes the film out of the studio. Its files stay until you delete them under Storage & backups.', '/system/storage', 'Open Storage'],
  ] },
  { tab: 'plan', title: 'Plan', rows: [
    ['Ideas', 'Tell the AI what you want ideas about, or start from a festival, a YouTube search or a viewer’s question.', '/ideas', 'Open Ideas'],
    ['Daily ideas', 'Off until you turn them on, because they use your AI limits every day.', '/ideas', 'Open Ideas'],
    ['Launch plan', 'Four weeks for one channel. Choose which video comes out on which day. It does not make or publish them.', '/launch-plan', 'Open Launch plan'],
    ['Overnight', 'Add videos in the evening and put them in order. In the morning, approve or reject each one. Keep the computer on.', '/overnight', 'Open Overnight'],
    ['Series', 'Keep episodes in order. The AI reads the earlier ones, so that names, characters and looks can stay the same.', '/series', 'Open Series'],
  ] },
  { tab: 'plan', title: 'Grow', rows: [
    ['Link a channel', 'Type its handle, such as @yourchannel. No sign-in is needed. The studio reads only what YouTube shows to everyone.', '/analytics', 'Open Analytics'],
    ['What a channel still needs', 'See for every channel whether it has a brief, a look, a YouTube link and a next video.', '/network', 'Open Network'],
    ['Channel brief', 'The AI reads it for every script and idea, so say who watches and what tone you want.', '/channels', 'Open Channels'],
    ['What works', 'Compares topics, titles, thumbnails and lengths of your public videos, and says how sure each difference is. It needs eight videos. A new film can use the lessons.', '/analytics/what-works', 'Open What works'],
    ['Public views', 'Your latest 15 videos, checked every six hours while the studio runs. Views per day appear from the second day.', '/analytics', 'Open Analytics'],
    ['What works', 'Your videos that got more views than usual. Needs at least five public videos.', '/ideas/what-works', 'Open What works'],
    ['Other channels', 'Follow public channels like yours. See what does well there now, and which topics you have not made.', '/ideas/channels', 'Open Other channels'],
    ['Watch time and subscribers', 'Not available here. See them in YouTube Studio.'],
  ] },
  { tab: 'help', title: 'Something stopped', rows: [
    ['The AI is not signed in', 'For Claude, run “claude” in a terminal and type /login. For Codex, run “codex login”.', '/system/ai', 'Open AI settings'],
    ['A usage limit is reached', 'Wait, or switch between Claude and Codex. You can also let the studio switch by itself.', '/system/ai', 'Open AI settings'],
    ['The voices did not download', 'Check the internet connection, then choose Try again.', '/system/engines', 'Check engines'],
    ['Videos are paused', 'The graphics card is too hot, the disk is nearly full, or the computer is on battery. Work goes on by itself afterwards.', '/system/protection', 'Open Protection'],
    ['A video does not start', 'Open it. If work is paused, the page gives the reason. Otherwise another video is being made first.', '/overnight', 'See the queue'],
    ['A night video did not start', 'Check that the night queue is on and that the hours are right.', '/overnight', 'Open Overnight'],
    ['Scenes are locked', 'The studio is working on this video. Wait, or cancel the job. Your script is kept.'],
    ['The video file is missing', 'Produce the video again.'],
    ['YouTube will not confirm a link', 'Set the video to Unlisted or Public on YouTube and allow embedding.'],
    ['An AI studio film does nothing', 'Open it and look for an approval, or check whether it is paused.', '/movies', 'Open AI studio'],
    ['The computer or studio stopped', 'Start the studio again. Unfinished jobs continue by themselves.'],
    ['Something else', 'See what a video needs, and what is not right.', '/system', 'Open System'],
  ] },
  { tab: 'help', title: 'Your files and privacy', rows: [
    ['Backups', 'Made every night, or when you next open the studio. They hold your texts, settings, pictures, recordings, voices, videos and films. Copy the folder server/backups to another drive now and then.', '/system/storage', 'Open Backups'],
    ['Restoring a backup', 'This takes one or two commands in the terminal. They are in docs/GUIDE.md, under Data and files. Keep your backup files safe.', '/system/storage', 'Open Backups'],
    ['Disk space', 'See what uses the space, and delete unused files and the files of removed films.', '/system/storage', 'Open Storage'],
    ['What the AI receives', 'Your topics, notes, briefs, scripts and character descriptions, and the earlier episodes of a series. For ideas, also your video titles and public view counts.'],
    ['What stays here', 'Voices for your videos and the video files are made on this computer.'],
    ['Publishing', 'The studio never publishes. You upload every video yourself.'],
  ] },
];

/** Other words people search for, by row name. They are not shown. */
const ALSO = {
  Draft: 'unfinished', 'Needs review': 'check approve', Failed: 'error broken', Setup: 'subtitles ratio size', Script: 'text image photo dialogue read', Timeline: 'cut shorten volume', 'Video & YouTube': 'mp4 save cover upload file',
  'Make copies': 'vertical reels translate language', 'The script': 'slow time long', 'The pictures': 'slow time long image', 'Many videos': 'batch bulk slow several', 'Making it again': 'redo replace image', Music: 'song sound background',
  'Voices with feeling': 'clone copy my voice emotion sad happy angry dialogue tts text to speech narrator', 'Another language': 'translate english hindi tamil', 'Cost of a video': 'price pay free money paid', Characters: 'person hero face same', 'Words said wrongly': 'pronunciation pronounce speak voice', 'Money and credits': 'price pay free cost', 'AI calls': 'usage tokens',
  Overnight: 'night queue sleep', Series: 'episode part', 'Link a channel': 'connect youtube account', 'Public views': 'analytics statistics numbers', 'Watch time and subscribers': 'analytics retention comments',
  'The AI is not signed in': 'login log in claude codex password', 'A usage limit is reached': 'quota tokens too many', 'The voices did not download': 'audio sound internet', 'Videos are paused': 'render stuck hot heat battery waiting', 'A video does not start': 'stuck waiting queue slow nothing happens',
  'The computer or studio stopped': 'crash restart closed power shutdown', Backups: 'copy lost save data', 'Restoring a backup': 'restore recover get back lost data', 'Disk space': 'full storage delete clean', 'What the AI receives': 'privacy private data', 'What stays here': 'privacy private offline', Publishing: 'upload automatic post',
};
const FILLER = new Set('a an and are at be can cannot can’t can\'t do does doesn\'t for from get have how i in is it me my not of on or please should so that the this to was what when where which who why will with you your'.split(' '));
const wordsOf = (q) => { const all = q.toLowerCase().split(/[\s?.!,]+/).filter(Boolean); const real = all.filter((w) => !FILLER.has(w)); return real.length ? real : all; };
/** The part of a word that stays the same: "videos" finds "video", "restoring" finds "restore". */
const stem = (w) => { const short = w.replace(/(ing|ed|es|s|e)$/, ''); return short.length >= 4 ? short : w; };
const startsIn = (text, w) => new RegExp(`(?<![\\p{L}\\p{N}])${w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`, 'iu').test(text);

/** The answers that have every word, best first. When there are none, those that have most of them. */
function find(q) {
  const words = wordsOf(q).map(stem);
  const rows = TOPICS.flatMap((t) => t.rows.map((row) => {
    const [name, text] = row;
    const rest = `${text} ${t.title} ${TABS[t.tab]}`;
    const points = words.map((w) => (startsIn(name, w) ? 4 : startsIn(ALSO[name] ?? '', w) ? 3 : startsIn(rest, w) ? 1 : 0));
    return { t, row, hits: points.filter(Boolean).length, score: points.reduce((a, b) => a + b, 0) };
  })).filter((x) => x.hits).sort((a, b) => b.hits - a.hits || b.score - a.score);
  const exact = rows.filter((x) => x.hits === words.length);
  return { exact: exact.length > 0, words, rows: exact.length ? exact : rows.filter((x) => x.hits === rows[0].hits).slice(0, 5) };
}

/** Text with the searched words marked. */
function Marked({ text, words }) {
  if (!words?.length) return text;
  const parts = text.split(new RegExp(`(?<![\\p{L}\\p{N}])((?:${words.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})[\\p{L}\\p{M}\\p{N}]*)`, 'giu'));
  return parts.map((x, i) => (i % 2 ? <mark key={i}>{x}</mark> : x));
}

const PICS = { ...Object.fromEntries([['3D animation', FILM_PICS['animation-3d']], ['Explainer', FILM_PICS.explainer], ['Advertisement', FILM_PICS.advert]]), '2D illustrated story': stylePic('Gouache'), 'Realistic video': '' };
const STATUS = { Draft: 'draft', Writing: 'writing', Working: 'working', 'Needs review': 'review', Ready: 'ready', Published: 'published', Failed: 'failed' };

function Row({ row: [name, text, to, label], badge, words, where, newest }) {
  // A tab of a video can be opened only when there is a video.
  const at = to?.startsWith(':') ? newest && `/videos/${newest}/${to.slice(1)}` : to;
  return (
    <div className={name in PICS ? 'pic-row' : undefined}>
      <dt>{name in PICS && <Thumb art={PICS[name]} label={name} size={84} />}{badge ? <Badge s={STATUS[name]} /> : <Marked text={name} words={words} />}</dt>
      <dd>{where && <small className="muted">{where}</small>}<Marked text={text} words={words} /></dd>
      {at && <dd><Btn kind="link" to={at}>{label}</Btn></dd>}
    </div>
  );
}
const useNewest = () => useSummary().data?.recent?.[0]?._id;

function Topic({ t }) {
  const newest = useNewest();
  return <section className="card"><h2>{t.title}</h2>{t.sub && <p className="muted">{t.sub}</p>}<dl className="guide-rows">{t.rows.map((row) => <Row key={row[0]} row={row} badge={t.badge} newest={newest} />)}</dl></section>;
}

const ASKED = ['How long does it take?', 'Add music', 'Make a Short', 'Video is paused', 'Words said wrongly', 'What does it cost?'];

function Results({ q, search }) {
  const newest = useNewest();
  const { rows, exact, words } = find(q);
  const n = rows.length;
  return (
    <>
      <p className="sr" role="status">{n ? `${n} ${n === 1 ? 'answer' : 'answers'}` : 'No answers'}</p>
      {n ? <section className="card"><h2>{exact ? `${n} ${n === 1 ? 'answer' : 'answers'}` : 'No exact answer. These are the closest'}</h2><dl className="guide-rows">{rows.map(({ t, row }) => <Row key={`${t.title} ${row[0]}`} row={row} words={words} where={`${TABS[t.tab]} · ${t.title}`} newest={newest} />)}</dl></section>
        : <Empty icon={Search} title={`Nothing about “${q.trim()}”`} sub="Try one simpler word, or open Fix a problem."><Btn onClick={() => search('')}>Clear search</Btn><Btn to="/guide/help">Fix a problem</Btn></Empty>}
    </>
  );
}

/** What is wrong at this moment, before the list of everything that can go wrong. */
function Now() {
  const q = useSummary();
  if (!q.data) return null;
  const { hold, engines, counts } = q.data;
  const found = [
    ...(hold ? [['Videos are paused', `${hold}. Work goes on by itself when this is over.`, '/system/protection', 'Change the limits']] : []),
    ...(!engines.ok ? [[engines.note, 'Check this before you make a video.', '/system', 'Open System']] : []),
    ...(counts.failed ? [[`${counts.failed} ${counts.failed === 1 ? 'video' : 'videos'} failed`, 'Open a failed video to read why, then try again.', '/videos?status=failed', 'See failed videos']] : []),
  ];
  if (!found.length) return <Banner title="Nothing is wrong right now" sub="The studio is ready to make videos. The answers below are for when something stops."><Btn to="/system">Open System</Btn></Banner>;
  return found.map(([t, sub, to, go]) => <Banner key={t} tone="warn" icon={TriangleAlert} title={t} sub={sub}><Btn to={to}>{go}</Btn></Banner>);
}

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
  [typePic('Short story'), 'Videos', 'Narrated picture stories for a channel.', ['Pictures with a slow camera move, voice and captions', 'Landscape or Short', 'Can be made overnight', 'Prepares the title, tags and thumbnail for YouTube'], '/videos/new', 'New video'],
  [FILM_PICS['animation-3d'], 'AI studio', 'Animated films, explainers and adverts.', ['Moving scenes with voice, music and subtitles', 'Landscape first, then tall or square from the editor', 'Starts from one sentence', 'Not linked to a channel'], '/movies/new', 'New production'],
];

const Start = () => {
  const q = useSummary();
  return (
    <>
      <Load q={q}>{(s) => <div className="stack"><First s={s} /></div>}</Load>
      <section>
        <h2 className="sect" style={{ marginTop: 0 }}>Two ways to make a video</h2>
        <div className="grid" style={{ '--n': 2 }}>{WAYS.map(([art, t, sub, points, to, go]) => (
          <section className="card stack tight" key={t}>
            <div className="row"><Thumb art={art} label={t} size={112} /><Text title={t} sub={sub} /></div>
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
  const search = (x) => setParams(x ? { q: x } : {}, { replace: true });
  return (
    <Page crumb={searching ? 'Guide / Search' : `Guide / ${TABS[tab]}`} eyebrow="Studio / Help" title="Guide" sub="How the studio works, and what to do when something stops.">
      <div className="guide-search" role="search"><Search size={16} aria-hidden /><Input type="search" aria-label="Search the guide" placeholder="Ask a question, or type a word" value={q} onChange={search} /></div>
      {!searching && <div className="asked"><span className="muted sm">Often asked:</span>{ASKED.map((x) => <button type="button" key={x} onClick={() => search(x)}>{x}</button>)}</div>}
      <Tabs items={Object.entries(TABS).map(([k, l]) => [k === 'start' ? '/guide' : `/guide/${k}`, l, !searching && k === tab])} />
      <div className="stack">
        {searching ? <Results q={q} search={search} />
          : tab === 'start' ? <Start /> : <>{tab === 'help' && <Now />}{TOPICS.filter((t) => t.tab === tab).map((t) => <Topic key={t.title} t={t} />)}</>}
      </div>
    </Page>
  );
}
