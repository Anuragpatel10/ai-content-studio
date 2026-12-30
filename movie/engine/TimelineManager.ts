import gsap from 'gsap';
import type { Movie, SceneConfig, Shot } from '../src/contracts.ts';

export interface Beat {
  scene: SceneConfig; sceneIndex: number; shot: Shot; shotIndex: number;
  /** Seconds since the scene began. */
  t: number;
  /** Eased camera progress of this shot, 0 to 1. */
  camera: number;
}
export interface Moment extends Beat {
  /** The shot being dissolved from, and how much of the new one shows. */
  from: Beat | null; mix: number;
  /** 0 = black, 1 = full picture. */
  light: number;
}
interface Entry { scene: SceneConfig; sceneIndex: number; shot: Shot; shotIndex: number; sceneStart: number; start: number; end: number; cam: { p: number }; mix: { v: number } }

const EASE: Record<string, string> = { tracking: 'none', orbit: 'sine.inOut', pan: 'sine.inOut', tilt: 'sine.inOut', crane: 'power2.inOut', 'dolly-in': 'sine.inOut', 'dolly-out': 'sine.inOut', 'zoom-in': 'sine.inOut', 'zoom-out': 'sine.inOut', static: 'none' };

/** Maps film time to scenes and shots. A paused GSAP timeline holds the easing, so any moment can be read in any order. */
export class TimelineManager {
  readonly duration: number;
  private entries: Entry[] = [];
  private tl = gsap.timeline({ paused: true });
  private fps: number;

  constructor(movie: Movie) {
    this.fps = movie.fps;
    const snap = (s: number) => Math.round(s * movie.fps) / movie.fps; // cuts fall on frames
    let at = 0;
    movie.scenes.forEach((scene, sceneIndex) => {
      scene.shots.forEach((shot, shotIndex) => {
        const e: Entry = { scene, sceneIndex, shot, shotIndex, sceneStart: snap(at), start: snap(at + shot.start), end: snap(at + shot.end), cam: { p: 0 }, mix: { v: 0 } };
        this.entries.push(e);
        const length = Math.max(1 / movie.fps, e.end - e.start);
        this.tl.fromTo(e.cam, { p: 0 }, { p: 1, duration: length, ease: EASE[shot.movement] ?? 'none', immediateRender: false }, e.start);
        const d = Math.min(shot.transition.duration, length);
        if (d > 0) this.tl.fromTo(e.mix, { v: 0 }, { v: 1, duration: d, ease: 'sine.inOut', immediateRender: false }, e.start);
      });
      at += scene.duration;
    });
    this.duration = snap(at);
  }

  private beat(e: Entry, time: number): Beat {
    return { scene: e.scene, sceneIndex: e.sceneIndex, shot: e.shot, shotIndex: e.shotIndex, t: Math.max(0, time - e.sceneStart), camera: e.cam.p };
  }

  at(time: number): Moment {
    const t = Math.min(Math.max(0, time), Math.max(0, this.duration - 0.5 / this.fps));
    this.tl.time(t, true);
    let i = this.entries.findLastIndex((e) => e.start <= t + 1e-4);
    if (i < 0) i = 0;
    const e = this.entries[i]; const prev = this.entries[i - 1]; const next = this.entries[i + 1];
    const out: Moment = { ...this.beat(e, t), from: null, mix: 1, light: 1 };
    const { type, duration } = e.shot.transition;
    if (type === 'dissolve' && prev && duration > 0 && t < e.start + duration) { out.from = this.beat(prev, t); out.mix = e.mix.v; }
    // A fade between shots goes through black: half on each side of the cut. The film itself opens with the whole fade.
    const into = prev ? duration / 2 : duration;
    if (type === 'fade' && into > 0) out.light = Math.min(1, (t - e.start) / into);
    if (next?.shot.transition.type === 'fade' && next.shot.transition.duration > 0) out.light = Math.min(out.light, (next.start - t) / (next.shot.transition.duration / 2));
    out.light = Math.max(0, out.light) ** 1.5;
    return out;
  }

  dispose() { this.tl.kill(); }
}
