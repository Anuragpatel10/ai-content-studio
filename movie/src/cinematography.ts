/** Turns "close-up of the rabbit, dolly in" into camera positions. Pure geometry, so framing is the same every time and never random. */
import { ActorCue, MOVES, PropCue, SHOT_TYPES, TRANSITIONS, LIGHTS } from './contracts.ts';
import type { Camera, Shot, Vec3 } from './contracts.ts';
import { z } from 'zod';

/** What the storyboard decides. Times and cameras are worked out afterwards. */
export const Board = z.object({
  type: z.enum(SHOT_TYPES), movement: z.enum(MOVES), purpose: z.string().describe('Why this shot is here, in one short sentence'), duration: z.number().min(0.5).max(60),
  subject: z.string().describe('Id of the character or prop the camera is about'),
  actors: z.array(ActorCue), props: z.array(PropCue), lighting: z.enum(LIGHTS).optional(),
  transition: z.object({ type: z.enum(TRANSITIONS), duration: z.number().min(0).max(3) }),
});
export type Board = z.infer<typeof Board>;

const FILM = 36; const ASPECT = 16 / 9;
const add = (a: Vec3, b: Vec3): Vec3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const mix = (a: Vec3, b: Vec3, t: number): Vec3 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const round = (v: Vec3): Vec3 => v.map((x) => Math.round(x * 1000) / 1000) as Vec3;
const flat = (a: Vec3, b: Vec3) => Math.hypot(b[0] - a[0], b[2] - a[2]);
const turn = (v: Vec3, deg: number): Vec3 => { const r = (deg * Math.PI) / 180; const c = Math.cos(r); const s = Math.sin(r); return [v[0] * c + v[2] * s, v[1], v[2] * c - v[0] * s]; };
const heading = (deg: number): Vec3 => [Math.sin((deg * Math.PI) / 180), 0, Math.cos((deg * Math.PI) / 180)];
/** How far away a lens must be to show `height` metres from top to bottom. */
const distance = (height: number, mm: number) => (height * mm * ASPECT) / FILM;

/** Lens, how much of the subject fills the frame (in body heights) and where to aim (share of the height). */
const FRAME = { wide: [28, 2.6, 0.75], medium: [45, 1.55, 0.6], 'close-up': [70, 0.8, 0.76], 'extreme-close-up': [90, 0.42, 0.8], 'over-the-shoulder': [40, 1.7, 0.75], tracking: [38, 1.9, 0.6] } as const;

/** Middle of the face as a share of the full height. Long ears count as height, so a rabbit's face is much lower than a bear's. */
export const faceAt = (species?: string) => (species === 'rabbit' ? 0.52 : 0.7);

export function facing(cue: ActorCue, at: (id: string) => Vec3 | null): number {
  if (cue.rotationY !== undefined) return cue.rotationY;
  if (flat(cue.from, cue.to) > 0.05) return (Math.atan2(cue.to[0] - cue.from[0], cue.to[2] - cue.from[2]) * 180) / Math.PI;
  const o = cue.lookAt ? at(cue.lookAt) : null;
  return o ? (Math.atan2(o[0] - cue.to[0], o[2] - cue.to[2]) * 180) / Math.PI : 0;
}

export function planCamera(shot: Board, heights: Record<string, number>, index: number, faces: Record<string, number> = {}): Camera {
  const cues = [...shot.actors, ...shot.props];
  const cue = cues.find((c) => c.id === shot.subject) ?? cues[0];
  if (!cue) return { position: [2.5, 1.6, 8], target: [0, 1, 0], toPosition: [1.5, 1.6, 7], toTarget: [0, 1, 0], focalLength: 28 };
  const at = (id: string) => { const c = cues.find((x) => x.id === id); return c ? mix(c.from, c.to, 0.5) : null; };
  const actor = shot.actors.find((a) => a.id === cue.id);
  const h = heights[cue.id] ?? 1; const travel = flat(cue.from, cue.to);
  const [mm, share, usual] = FRAME[shot.type];
  const lower = 0.7 - (faces[cue.id] ?? 0.7); // close shots are about the face: follow it down, and leave room below it for a subtitle
  const aim = shot.type === 'close-up' ? usual - lower * 0.9 : shot.type === 'extreme-close-up' ? usual - lower * 1.45 : usual;
  const follows = shot.type === 'tracking' || shot.movement === 'tracking' || (travel > 0.8 && shot.type !== 'wide');
  // Alternate the angle a little between shots, but stay on one side of the action, so left stays left on screen.
  const lean = [22, -18, 30, -26][index % 4];
  const side: Vec3 = turn([0, 0, 1], lean);
  let view = side;
  if (actor && ['close-up', 'extreme-close-up', 'medium'].includes(shot.type) && travel < 0.8) {
    view = turn(heading(facing(actor, at)), lean); // see the face
  } else if (follows && travel > 0.05) {
    const go = heading(facing({ ...cue, animation: 'walk' } as ActorCue, at));
    const v = add(side, [go[0] * 0.55, 0, go[2] * 0.55]); // a little ahead of the walker
    const n = Math.hypot(v[0], v[2]); view = n > 0.3 ? [v[0] / n, 0, v[2] / n] : side;
  }
  let height = share * h; let aimAt: Vec3 = [0, aim * h, 0];
  if (!actor) { height = Math.max(height * 1.6, 0.8); aimAt = [0, 0, 0]; } // a small flying thing needs air around it
  let target = add(mix(cue.from, cue.to, 0.5), aimAt);
  if (shot.type === 'wide') { // keep the whole path and everyone in it
    const all = cues.flatMap((c) => [c.from, c.to]); const xs = all.map((p) => p[0]); const zs = all.map((p) => p[2]);
    height = Math.max(height, 2.1, (Math.max(...xs) - Math.min(...xs) + 2.2 * h) / ASPECT);
    target = [(Math.max(...xs) + Math.min(...xs)) / 2, Math.max(aim * h, height * 0.32), (Math.max(...zs) + Math.min(...zs)) / 2];
  }
  let d = distance(height, mm); let rise = shot.type === 'wide' ? 0.16 : 0.05;
  const over = shot.type === 'over-the-shoulder' ? shot.actors.find((a) => a.id !== shot.subject) ?? null : null;
  if (shot.type === 'over-the-shoulder' && actor && !over) { // over the subject's own shoulder: see what it sees
    view = turn(heading(facing(actor, at) + 180), 24); rise = 0.24; const see = heading(facing(actor, at)); target = add(target, [see[0] * h * 1.5, -0.15 * h, see[2] * h * 1.5]); d *= 0.95;
  } else if (over) {
    const from = mix(over.from, over.to, 0.5); const v = sub(from, mix(cue.from, cue.to, 0.5)); const n = Math.hypot(v[0], v[2]) || 1;
    view = turn([v[0] / n, 0, v[2] / n], 14); d = n + 1.3 * (heights[over.id] ?? 1); rise = 0.12;
  }
  const place = (dist: number, v = view, up = rise): Vec3 => { const p = add(target, [v[0] * dist, up * dist, v[2] * dist]); return [p[0], Math.max(0.22, p[1]), p[2]]; };
  let position = place(d); let toPosition = position; let toTarget = target;
  const across = turn(view, 90);
  switch (shot.movement) {
    case 'dolly-in': position = place(d * 1.16); toPosition = place(d * 0.88); break;
    case 'dolly-out': position = place(d * 0.88); toPosition = place(d * 1.2); break;
    case 'pan': { const w = height * 0.28; const a = target; target = add(a, [-across[0] * w, 0, -across[2] * w]); toTarget = add(a, [across[0] * w, 0, across[2] * w]); break; }
    case 'tilt': target = add(target, [0, height * 0.2, 0]); toTarget = add(target, [0, -height * 0.24, 0]); break;
    case 'orbit': position = place(d, turn(view, -16)); toPosition = place(d, turn(view, 16)); break;
    case 'crane': position = place(d, view, rise + 0.02); toPosition = place(d * 1.12, view, rise + 0.34); break;
    default: break;
  }
  const c: Camera = { position: round(position), target: round(target), toPosition: round(toPosition), toTarget: round(toTarget), focalLength: mm };
  if (follows && shot.type !== 'wide') { // offsets from the moving subject
    const mid = mix(cue.from, cue.to, 0.5);
    return { position: round(sub(c.position, mid)), target: round(sub(c.target, mid)), toPosition: round(sub(c.toPosition, mid)), toTarget: round(sub(c.toTarget, mid)), focalLength: mm, follow: cue.id };
  }
  return c;
}

/** Make a storyboard playable: one unbroken path per actor, positions on the set, gaits that fit the distance, and the exact length. */
export function settle(boards: Board[], sceneSec: number, heights: Record<string, number>): Board[] {
  const total = boards.reduce((a, b) => a + b.duration, 0); const where = new Map<string, Vec3>();
  const keep = (v: Vec3, prop: boolean): Vec3 => [Math.max(-6, Math.min(6, v[0])), prop ? Math.max(0, Math.min(4, v[1])) : 0, Math.max(-4, Math.min(4, v[2]))];
  return boards.map((b) => {
    const duration = (b.duration / total) * sceneSec;
    const walk = <T extends { id: string; from: Vec3; to: Vec3 }>(c: T, prop: boolean): T => {
      const from = where.get(c.id) ?? keep(c.from, prop); const to = keep(c.to, prop); where.set(c.id, to);
      return { ...c, from, to };
    };
    const actors = b.actors.map((x) => {
      const a = walk(x, false); const speed = flat(a.from, a.to) / duration / (heights[a.id] ?? 1);
      if (speed < 0.05) return { ...a, to: a.from, animation: ['walk', 'run'].includes(a.animation) ? 'idle' as const : a.animation };
      if (speed > 3) { const to = mix(a.from, a.to, 3 / speed); where.set(a.id, to); return { ...a, to, animation: 'run' as const }; } // too far for the time
      return { ...a, animation: a.animation === 'jump' ? 'jump' as const : speed > 1.7 ? 'run' as const : 'walk' as const };
    });
    return { ...b, duration, actors, props: b.props.map((p) => walk(p, true)) };
  });
}
/** Where the subject's head is in the picture at a moment, as −1…1 across and up; null when it is behind the camera. */
export function onScreen(shot: Shot, id: string, height: number, u: number, share = 0.7): [number, number] | null {
  const cues = [...shot.actors, ...shot.props]; const c = cues.find((x) => x.id === id); if (!c) return null;
  const f = shot.camera.follow ? cues.find((x) => x.id === shot.camera.follow) : null; const base: Vec3 = f ? mix(f.from, f.to, u) : [0, 0, 0];
  const eye = add(mix(shot.camera.position, shot.camera.toPosition, u), base); const look = add(mix(shot.camera.target, shot.camera.toTarget, u), base);
  const p = add(mix(c.from, c.to, u), [0, shot.actors.some((a) => a.id === id) ? height * share : 0, 0]);
  const z0 = sub(look, eye); const n = Math.hypot(...z0); const zf = z0.map((x) => x / n) as Vec3;
  const rn = Math.hypot(zf[2], zf[0]) || 1; const xr: Vec3 = [-zf[2] / rn, 0, zf[0] / rn];
  const up: Vec3 = [xr[1] * zf[2] - xr[2] * zf[1], xr[2] * zf[0] - xr[0] * zf[2], xr[0] * zf[1] - xr[1] * zf[0]];
  const v = sub(p, eye); const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; const depth = dot(v, zf);
  if (depth < 0.05) return null;
  const k = (2 * shot.camera.focalLength) / FILM;
  return [(dot(v, xr) / depth) * k, (dot(v, up) / depth) * k * ASPECT];
}
