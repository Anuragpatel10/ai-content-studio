import { useEffect, useRef, useState } from 'react';
import { Pause, Play, SkipBack, SkipForward, Volume2, VolumeX } from 'lucide-react';
import { api, mmss, src } from './api.js';
import { Art, Btn, Modal } from './ui.jsx';
import Grade from './Grade.jsx';

/** The rendered MP4 still matches the scenes. */
export const isFresh = (v) => !!v.output?.file && !v.changed;
export const fileUrl = (v, download) => `/api/videos/${v._id}/video.mp4?v=${new Date(v.output.at).getTime()}${download ? '&download=1' : ''}`;

/** The finished video when there is an up-to-date one, otherwise a picture that opens the storyboard preview. */
export function Watch({ v, onStoryboard, ratio = '742/306' }) {
  const vertical = v.format === 'short';
  const art = v.thumbnails?.[0]?.art || v.art;
  if (isFresh(v)) {
    return (
      <video key={v.output.at} controls playsInline preload="metadata" src={fileUrl(v)} poster={art ? src(art) : undefined} aria-label={v.title}
        style={{ display: 'block', background: '#000', borderRadius: 10, margin: '0 auto', aspectRatio: vertical ? '9/16' : '16/9', ...(vertical ? { width: 'min(100%, 260px)' } : { width: '100%' }) }} />
    );
  }
  return (
    <>
      <Art art={art} ratio={vertical ? '9/16' : ratio} style={vertical ? { width: 199, margin: '0 auto' } : undefined} onPlay={onStoryboard} playLabel="Play storyboard" />
      <p className="muted sm" style={{ marginTop: 6 }}>{v.output?.file ? 'Changed since the video was made. Play shows the storyboard.' : 'Storyboard. The video file is made when you produce it.'}</p>
    </>
  );
}

const speech = (s) => api('/speech', { method: 'POST', body: { text: s.narration, voice: s.voice, take: s.take, takeText: s.takeText } });

/** Plays the storyboard: pictures, captions and the studio voices. A scene waits for its line to finish. */
export default function Player({ title, scenes, art, durationSec = 10, format, start = 0, only = false, captions = true, grade, volume = 1, onClose }) {
  const list = scenes?.length ? scenes : [{ art, narration: title, durationSec }];
  const starts = list.reduce((a, s) => [...a, a.at(-1) + s.durationSec], [0]);
  const first = only ? starts[start] : 0;
  const end = only ? starts[start + 1] : starts.at(-1);
  const [t, setT] = useState(starts[start] ?? 0);
  const [on, setOn] = useState(true);
  const [sound, setSound] = useState(true);
  const [voice, setVoice] = useState({ state: 'loading' }); // loading | ready | failed | none
  const audio = useRef(null);
  const now = useRef(t);
  now.current = t;
  const i = Math.max(0, starts.findIndex((_, k) => t < (starts[k + 1] ?? Infinity)));
  const at = Math.min(i, list.length - 1);
  const scene = list[at];
  const from = starts[at];
  const waiting = sound && voice.state === 'loading';

  // Load the line for this scene, and get the next one ready.
  useEffect(() => {
    if (!sound || !scene.narration?.trim()) { setVoice({ state: 'none' }); return undefined; }
    let gone = false;
    let a;
    setVoice({ state: 'loading' });
    speech(scene).then(({ url }) => {
      if (gone) return;
      a = new Audio(url);
      a.preload = 'auto';
      a.volume = Math.min(1, Math.max(0, volume));
      a.currentTime = Math.max(0, now.current - from);
      audio.current = a;
      setVoice({ state: 'ready' });
      const next = list[at + 1];
      if (!only && next?.narration?.trim()) speech(next).catch(() => {});
    }).catch((e) => { if (!gone) setVoice({ state: 'failed', why: e.message }); });
    return () => { gone = true; a?.pause(); audio.current = null; };
  }, [at, sound, scene.narration, scene.voice]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const a = audio.current;
    if (!a) return;
    if (on && voice.state === 'ready') { if (!a.ended) a.play().catch((e) => { if (e.name === 'NotAllowedError') setOn(false); }); } else a.pause();
  }, [on, voice]);

  useEffect(() => {
    if (!on || waiting) return undefined;
    let last = performance.now();
    const id = setInterval(() => {
      const n = performance.now();
      const d = (n - last) / 1000;
      last = n;
      const a = audio.current;
      const talking = a && !a.ended && !a.error;
      // While a line is spoken, stay in its scene even if the line is longer than the scene.
      setT((x) => Math.min(end, talking ? Math.max(x, Math.min(from + a.currentTime, starts[at + 1] - 0.05)) : x + d));
    }, 100);
    return () => clearInterval(id);
  }, [on, waiting, end, at, from]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (t >= end) setOn(false); }, [t, end]);

  const seek = (x) => {
    setT(x);
    const a = audio.current;
    if (!a || x < from || x >= starts[at + 1]) return; // another scene loads its own line
    a.currentTime = Math.min(x - from, a.duration || Infinity);
    if (on) a.play().catch(() => {});
  };
  const go = (k) => seek(starts[Math.min(list.length - 1, Math.max(0, k))]);
  return (
    <Modal title={title} onClose={onClose} wide>
      <div className={`stage ${format === 'short' ? 'v' : ''}`}>
        {scene.art || art ? <Grade id="grade-player" mood={grade}>{(look) => <img key={at} src={src(scene.art || art)} alt={scene.shows || ''} style={{ ...look, ...(!on && { animationPlayState: 'paused' }) }} />}</Grade> : <div role="img" aria-label="No picture yet" style={{ position: 'absolute', inset: 0, display: 'grid', placeItems: 'center', background: 'linear-gradient(135deg, #17305a, #11182b)', color: '#b4c0d4', fontSize: 13 }}>No picture yet</div>}
        {captions && scene.narration && <p><span>{scene.narration}</span></p>}
      </div>
      <input type="range" aria-label="Position" min={first} max={end} step="0.1" value={t} onChange={(e) => seek(Number(e.target.value))} />
      <div className="row between">
        <div className="row">
          {!only && <Btn aria-label="Previous scene" onClick={() => go(at - 1)}><SkipBack size={16} /></Btn>}
          <Btn aria-label={on ? 'Pause' : 'Play'} onClick={() => { if (t >= end) seek(first); setOn(!on); }}>{on ? <Pause size={16} /> : <Play size={16} />}</Btn>
          {!only && <Btn aria-label="Next scene" onClick={() => go(at + 1)}><SkipForward size={16} /></Btn>}
          <Btn aria-label={sound ? 'Mute' : 'Unmute'} onClick={() => setSound(!sound)}>{sound ? <Volume2 size={16} /> : <VolumeX size={16} />}</Btn>
        </div>
        <span className="mono muted">{mmss(t)} / {mmss(starts.at(-1))}</span>
      </div>
      <p className="muted sm" role="status">Storyboard preview{list.length > 1 ? ` · Scene ${at + 1} of ${list.length}` : ''}. {waiting ? 'Recording this line. The first time takes a few seconds…' : voice.state === 'failed' && sound ? `No voice: ${voice.why}` : 'Voices are AI-generated on this computer.'}</p>
    </Modal>
  );
}
