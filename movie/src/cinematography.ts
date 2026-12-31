/** Turns "close-up of the rabbit, dolly in" into camera positions. Pure geometry, so framing is the same every time and never random. */
import { lowered } from './clips.ts';
import { ActorCue, MOVES, PropCue, SHOT_TYPES, TRANSITIONS, LIGHTS } from './contracts.ts';
import type { Camera, Shot, Vec3 } from './contracts.ts';
import { z } from 'zod';

/** What the storyboard decides. Times and cameras are worked out afterwards. */
export const Board = z.object({
  type: z.enum(SHOT_TYPES), movement: z.enum(MOVES), purpose: z.string().describe('Why this shot is here, in one short sentence'), duration: z.number().min(0.5).max(60),
  subject: z.string().describe('Id of the character or prop the camera is about'),
  says: z.array(z.number().int().min(0)).max(20).optional().describe('Numbers of the lines of the scene (the first is 0) that are spoken in this shot, because it shows what they say'),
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
const FRAME = { wide: [28, 2.6, 0.75], medium: [45, 1.55, 0.6], 'close-up': [70, 0.8, 0.76], 'extreme-close-up': [90, 0.42, 0.8], 'over-the-shoulder': [40, 1.7, 0.75], tracking: [38, 1.9, 0.6], 'two-shot': [40, 1.35, 0.55], 'low-angle': [20, 1.6, 0.78], 'high-angle': [35, 2, 0.45] } as const;
/** How far the camera is above what it looks at, per metre of distance. */
const RISE: Partial<Record<Board['type'], number>> = { wide: 0.16, 'low-angle': -0.28, 'high-angle': 0.75 };

/** Middle of the face as a share of the full height. Long ears count as height, so a rabbit's face is much lower than a bear's. */
export const faceAt = (species?: string) => (species === 'rabbit' ? 0.52 : species === 'adult' || species === 'crocodile' ? 0.78 : 0.7);

export function facing(cue: ActorCue, at: (id: string) => Vec3 | null): number {
  if (cue.rotationY !== undefined) return cue.rotationY;
  if (flat(cue.from, cue.to) > 0.05) return (Math.atan2(cue.to[0] - cue.from[0], cue.to[2] - cue.from[2]) * 180) / Math.PI;
  const o = cue.lookAt ? at(cue.lookAt) : null;
  return o ? (Math.atan2(o[0] - cue.to[0], o[2] - cue.to[2]) * 180) / Math.PI : 0;
}

/** Swings to the side, in degrees, that are tried when somebody stands before another. */
const SWINGS = [0, 12, -12, 24, -24, 36, -36, 50, -50];
/** Wider ones, only for when somebody still stands right before the lens. */
const WIDER = [65, -65, 80, -80, 100, -100];
/** The camera of a shot. When somebody would hide another, it moves as little to the side as is needed to see both. */
export function planCamera(shot: Board, heights: Record<string, number>, index: number, faces: Record<string, number> = {}): Camera {
  const plain = cameraAt(shot, heights, index, faces, 0); if (shot.type === 'over-the-shoulder') return plain;
  const lost = (camera: Camera) => [0.1, 0.9].some((u) => { const p = onScreen({ ...shot, camera }, shot.subject, heights[shot.subject] ?? 1, u, faces[shot.subject]); return !p || Math.abs(p[0]) > 1 || Math.abs(p[1]) > 1.05; })
    // Whoever is the subject of a wide shot is in it from head to foot, all the way.
    || (shot.type === 'wide' && shot.actors.some((a) => a.id === shot.subject) && [0, 0.5, 1].some((u) => { const p = onScreen({ ...shot, camera }, shot.subject, heights[shot.subject] ?? 1, u, 0); return !p || p[1] < -1; }));
  // A feeling is in the face, so somebody startled is not seen from the side or from behind.
  const feeler = shot.actors.find((a) => a.id === shot.subject && FEELS.includes(a.animation)); const spot = (id: string) => { const c = [...shot.actors, ...shot.props].find((x) => x.id === id); return c ? mix(c.from, c.to, 0.5) : null; };
  const faceless = (camera: Camera) => { if (!feeler) return 0; const d = sub(eyeAt({ ...shot, camera }, 0.5), mix(feeler.from, feeler.to, 0.5)); const n = Math.hypot(d[0], d[2]); const f = heading(facing(feeler, spot)); return n > 0.05 ? Math.max(0, 0.3 - (f[0] * d[0] + f[2] * d[2]) / n) : 0; };
  // Turning towards the face must not lose what everybody looks at: in a shot of several that weighs more, in a near shot the face does.
  const sees = (camera: Camera, id: string) => [0.1, 0.5, 0.9].every((u) => { const p = onScreen({ ...shot, camera }, id, heights[id] ?? 1, u); return p && Math.abs(p[0]) < 1 && Math.abs(p[1]) < 1; });
  const aim = feeler?.lookAt && feeler.lookAt !== feeler.id && spot(feeler.lookAt) && sees(plain, feeler.lookAt) ? feeler.lookAt : null;
  const gone = (camera: Camera) => (aim && !sees(camera, aim) ? (['wide', 'two-shot', 'establishing'].includes(shot.type) ? 2 : 0.5) : 0);
  let best = plain; let least = Infinity; const crowded = () => nearLens({ ...shot, camera: best }, heights).length > 0;
  for (const [back, swing] of [...[1, 1.15, 1.4].flatMap((b) => SWINGS.map((x) => [b, x])), ...WIDER.map((x) => [1, x])]) {
    if (Math.abs(swing) > 50 ? !crowded() : back > 1 && least < 2) continue; // a step back is only for a subject that is outside the picture
    const camera = swing || back > 1 ? cameraAt(shot, heights, index, faces, swing, back) : plain;
    if (swing && !camera.follow && (camera.position[2] < Math.min(-4, plain.position[2]) || Math.abs(camera.position[0]) > Math.max(7, Math.abs(plain.position[0])))) continue; // not into the trees around the stage
    const bad = hidden({ ...shot, camera }, heights).filter((x) => x.share > 0.1).reduce((a, x) => a + x.share * (x.acts || x.id === shot.subject ? 1 : 0.4), 0) + cutOff({ ...shot, camera }, heights) + 1.5 * nearLens({ ...shot, camera }, heights).length + (lost(camera) ? 2 : 0) + faceless(camera) + gone(camera); if (!bad) return camera;
    if (bad + Math.abs(swing) * 0.002 < least) { least = bad + Math.abs(swing) * 0.002; best = camera; }
  }
  return best;
}
function cameraAt(shot: Board, heights: Record<string, number>, index: number, faces: Record<string, number>, swing: number, back = 1): Camera {
  const cues = [...shot.actors, ...shot.props];
  const cue = cues.find((c) => c.id === shot.subject) ?? cues[0];
  if (!cue) return { position: [2.5, 1.6, 8], target: [0, 1, 0], toPosition: [1.5, 1.6, 7], toTarget: [0, 1, 0], focalLength: 28 };
  const at = (id: string) => { const c = cues.find((x) => x.id === id); return c ? mix(c.from, c.to, 0.5) : null; };
  const actor = shot.actors.find((a) => a.id === cue.id);
  const h = heights[cue.id] ?? 1; const travel = flat(cue.from, cue.to);
  // The other one in a shot of two: whoever the subject looks at, else the nearest character, else the nearest thing.
  const gap = (c: { from: Vec3; to: Vec3 }) => flat(mix(c.from, c.to, 0.5), mix(cue.from, cue.to, 0.5)); const near = <T extends { id: string; from: Vec3; to: Vec3 }>(l: T[]) => l.filter((c) => c.id !== cue.id).sort((a, b) => gap(a) - gap(b))[0];
  // Two friends who watch the same thing are the two. While one of them points at it, it is in the picture too; for a feeling the camera comes closer.
  const watched = shot.type === 'two-shot' ? shot.props.find((c) => c.id === actor?.lookAt) : undefined; const friend = watched && near(shot.actors.filter((a) => a.lookAt === watched.id));
  const shown = friend && [actor, friend].some((a) => a?.animation === 'point') ? watched : undefined;
  const other = shot.type !== 'two-shot' ? undefined : friend ?? cues.find((c) => c.id !== cue.id && c.id === actor?.lookAt) ?? near(shot.actors) ?? near(shot.props);
  const type = shot.type === 'two-shot' && !other ? 'medium' as const : shot.type;
  const [mm, share, usual] = FRAME[type]; const down = lowered(actor?.animation, faces[cue.id]);
  const lower = 0.7 - (faces[cue.id] ?? 0.7); // close shots are about the face: follow it down, and leave room below it for a subtitle
  const aim = (type === 'close-up' ? usual - lower * 0.9 : type === 'extreme-close-up' ? usual - lower * 1.45 : usual) - down;
  const beside = !!other && flat(sub(cue.to, cue.from), sub(other.to, other.from)) < 0.3; // both go the same way
  const follows = other ? beside && travel > 0.05 : type === 'tracking' || shot.movement === 'tracking' || (travel > 0.8 && type !== 'wide');
  // Alternate the angle a little between shots, but stay on one side of the action, so left stays left on screen.
  const lean = [22, -18, 30, -26][index % 4];
  const side: Vec3 = turn([0, 0, 1], lean);
  let view = side;
  if (actor && ['close-up', 'extreme-close-up', 'medium', 'low-angle', 'high-angle'].includes(type) && travel < 0.8) {
    view = turn(heading(facing(actor, at)), lean); // see the face
  } else if (follows && travel > 0.05) {
    const go = heading(facing({ ...cue, animation: 'walk' } as ActorCue, at));
    const v = add(side, [go[0] * 0.55, 0, go[2] * 0.55]); // a little ahead of the walker
    const n = Math.hypot(v[0], v[2]); view = n > 0.3 ? [v[0] / n, 0, v[2] / n] : side;
  }
  let height = share * h; let aimAt: Vec3 = [0, aim * h, 0];
  const gate = !actor && 'open' in cue && !!cue.open;
  if (gate) { height = Math.max(height, h * 1.3); aimAt = [0, h * 0.5, 0]; } // poles and banner, from the ground up
  else if (!actor) { height = Math.max(height * 1.6, 0.8); aimAt = [0, 0, 0]; } // a small flying thing needs air around it
  let target = add(mix(cue.from, cue.to, 0.5), aimAt);
  if (other) { // stand beside the line between the two, on the side that sees their faces
    const at2 = (c: { from: Vec3; to: Vec3 }) => (follows ? [mix(c.from, c.to, 0.5)] : [c.from, c.to]); const ends = [...at2(cue), ...at2(other), ...(shown ? [mix(shown.from, shown.to, 0.5)] : [])];
    const line = sub(mix(other.from, other.to, 0.5), mix(cue.from, cue.to, 0.5)); const n = Math.hypot(line[0], line[2]);
    if (n > 0.05) {
      const v = turn([line[0] / n, 0, line[2] / n], 90); const seen = shot.actors.filter((a) => a === actor || a.id === other.id).reduce((a, c) => { const f = heading(facing(c, at)); return a + f[0] * v[0] + f[2] * v[2]; }, 0);
      view = turn(v, (Math.abs(seen) > 0.3 && !friend ? seen : v[2]) < 0 ? 180 : 0); view = turn(view, lean * 0.4);
    }
    const tall = Math.max(...[cue, other, ...(shown ? [shown] : [])].map((c) => { const isActor = shot.actors.some((a) => a === c); return Math.max(c.from[1], c.to[1]) + (heights[c.id] ?? 1) * (isActor ? 1 : 0.5); }));
    const side2 = turn(view, 90); const along = ends.map((p) => p[0] * side2[0] + p[2] * side2[2]);
    height = Math.max(share * tall, (Math.max(...along) - Math.min(...along) + 1.1 * tall) / ASPECT);
    const [xs, zs] = [ends.map((p) => p[0]), ends.map((p) => p[2])]; target = [(Math.max(...xs) + Math.min(...xs)) / 2, usual * tall, (Math.max(...zs) + Math.min(...zs)) / 2];
  }
  if (type === 'wide') { // keep the whole path and everyone in it
    // While somebody walks, the trees need not be in it: the camera can be nearer. The small thing they walk to is.
    // So is the finish line that somebody goes through.
    const line = shot.props.filter((c) => c.open && shot.actors.some((a) => flat(a.from, a.to) > 0.3 && (goesThrough(a, c) || flat(a.to, c.from) < 1.5)));
    // The camera is ahead of whoever goes through it, so that the face of the winner is seen, and between the poles.
    const goer = line.length ? [actor, ...shot.actors].find((x) => x && line.some((l) => goesThrough(x, l))) : undefined; if (goer) view = turn([0, 0, 1], Math.sign(goer.to[0] - goer.from[0]) * 38);
    const goal = (c: { id: string; from: Vec3 }) => line.some((l) => l.id === c.id) || (heights[c.id] ?? 1) < 0.6 && shot.actors.some((a) => flat(a.from, a.to) > 0.3 && flat(a.to, c.from) < 1.2);
    const walks = shot.actors.some((a) => flat(a.from, a.to) > 0.3); const all = cues.filter((c) => c === cue || !walks || !('motion' in c) || c.motion !== 'none' || goal(c)).flatMap((c) => [c.from, c.to]); const xs = all.map((p) => p[0]); const zs = all.map((p) => p[2]);
    height = Math.max(height, 2.1, ...line.map((l) => 1.25 * (heights[l.id] ?? 1)), (Math.max(...xs) - Math.min(...xs) + 2.2 * h) / ASPECT);
    target = [(Math.max(...xs) + Math.min(...xs)) / 2, Math.max(aim * h, height * 0.32), (Math.max(...zs) + Math.min(...zs)) / 2];
  }
  let rise = RISE[type] ?? 0.05; let d = distance(height, mm); if (type === 'high-angle') d /= Math.hypot(1, rise);
  const over = shot.type === 'over-the-shoulder' ? shot.actors.find((a) => a.id !== shot.subject) ?? null : null;
  if (shot.type === 'over-the-shoulder' && actor && !over) { // over the subject's own shoulder: see what it sees
    view = turn(heading(facing(actor, at) + 180), 24); rise = 0.24; const see = heading(facing(actor, at)); target = add(target, [see[0] * h * 1.5, -0.15 * h, see[2] * h * 1.5]); d *= 0.95;
  } else if (over) {
    const from = mix(over.from, over.to, 0.5); const v = sub(from, mix(cue.from, cue.to, 0.5)); const n = Math.hypot(v[0], v[2]) || 1;
    view = turn([v[0] / n, 0, v[2] / n], 14); d = n + 1.3 * (heights[over.id] ?? 1); rise = 0.12;
  }
  if (swing) view = turn(view, swing); d *= back;
  const place = (dist: number, v = view, up = rise): Vec3 => { const p = add(target, [v[0] * dist, up * dist, v[2] * dist]); return [p[0], Math.max(0.22, p[1]), p[2]]; };
  let position = place(d); let toPosition = position; let toTarget = target;
  const across = turn(view, 90); const zoom = ['medium', 'tracking', 'low-angle', 'high-angle', 'over-the-shoulder'].includes(type) ? 1.3 : 1.13; let lens: [number, number] = [mm, mm];
  switch (shot.movement) {
    case 'dolly-in': position = place(d * 1.16); toPosition = place(d * 0.88); break;
    case 'dolly-out': position = place(d * 0.88); toPosition = place(d * 1.2); break;
    case 'pan': { const w = height * (other ? 0.12 : 0.28); const a = target; target = add(a, [-across[0] * w, 0, -across[2] * w]); toTarget = add(a, [across[0] * w, 0, across[2] * w]); break; }
    case 'tilt': target = add(target, [0, height * 0.2, 0]); toTarget = add(target, [0, -height * 0.24, 0]); break;
    case 'orbit': position = place(d, turn(view, -16)); toPosition = place(d, turn(view, 16)); break;
    case 'crane': position = place(d, view, rise + 0.02); toPosition = place(d * 1.12, view, rise + 0.34); break;
    case 'zoom-in': lens = [mm * 0.9, mm * zoom]; break; // the camera stands still, the lens gets longer
    case 'zoom-out': lens = [mm * zoom, mm * 0.9]; break;
    default: break;
  }
  const optics = lens[0] === lens[1] ? { focalLength: mm } : { focalLength: Math.round(lens[0] * 10) / 10, toFocalLength: Math.round(lens[1] * 10) / 10 };
  const c: Camera = { position: round(position), target: round(target), toPosition: round(toPosition), toTarget: round(toTarget), ...optics };
  if (follows && type !== 'wide') { // offsets from the moving subject
    const mid = mix(cue.from, cue.to, 0.5);
    return { position: round(sub(c.position, mid)), target: round(sub(c.target, mid)), toPosition: round(sub(c.toPosition, mid)), toTarget: round(sub(c.toTarget, mid)), ...optics, follow: cue.id };
  }
  return c;
}

type Path = { id: string; from: Vec3; to: Vec3; motion?: string; heldBy?: string; open?: boolean };
/** Whether a way along x leads past the x of a thing. */
const goesThrough = (a: { from: Vec3; to: Vec3 }, c: { from: Vec3 }) => (a.from[0] - c.from[0]) * (a.to[0] - c.from[0]) < 0;
/** A finish line stands where the way of the racers is, so that they go between its poles: `open` has the ids of such things. */
export function across(boards: Board[], open: Set<string>): Board[] {
  const zs = new Map<string, number>();
  for (const id of open) {
    const at = boards.flatMap((b) => b.props.filter((p) => p.id === id).flatMap((p) => b.actors.filter((a) => goesThrough(a, p)).map((a) => mix(a.from, a.to, (p.from[0] - a.from[0]) / (a.to[0] - a.from[0]))[2])));
    if (at.length) zs.set(id, Math.round(((Math.min(...at) + Math.max(...at)) / 2) * 100) / 100);
  }
  return zs.size ? boards.map((b) => ({ ...b, props: b.props.map((p) => { const z = zs.get(p.id); return z === undefined ? p : { ...p, from: [p.from[0], 0, z] as Vec3, to: [p.from[0], 0, z] as Vec3 }; }) })) : boards;
}
/** How near two may come, by their sizes. Things that fly or are small are no obstacle. */
const room = (a: Path, b: Path, heights: Record<string, number>) => {
  const wide = (c: Path) => (c.heldBy || c.open ? 0 : c.motion === undefined ? 0.25 * (heights[c.id] ?? 1) : c.motion !== 'none' || c.from[1] > 0.2 || (heights[c.id] ?? 0) < 0.5 ? 0 : 0.12 * heights[c.id]);
  const [x, y] = [wide(a), wide(b)]; return x && y ? x + y : 0;
};
const STEPS = 24;
/** The nearest that two come to each other while both go their way, and when (0 to 1). */
const nearest = (a: Path, b: Path) => Array.from({ length: STEPS + 1 }, (_, i) => ({ u: i / STEPS, d: flat(mix(a.from, a.to, i / STEPS), mix(b.from, b.to, i / STEPS)) })).reduce((x, y) => (y.d < x.d ? y : x));
/** Whether one walks through the other. Two that begin close together may part. */
const collide = (a: Path, b: Path, heights: Record<string, number>) => { const r = room(a, b, heights); return r > 0 && nearest(a, b).d < Math.min(r, flat(a.from, b.from) + 0.01) - 0.02; };
/**
 * The way for `a` that goes through nobody. Whoever comes to somebody stops in front of them; whoever only passes by takes a lane
 * behind or before them. `free`: it is seen for the first time, so the beginning can move too. A figure on a straight way is all the engine knows.
 */
function around<T extends Path>(a: T, others: Path[], heights: Record<string, number>, free: boolean): T {
  const hits = others.filter((o) => collide(a, o, heights)); if (!hits.length || flat(a.from, a.to) <= 0.05) return a;
  const clear = (c: T) => flat(c.from, c.to) > 0.05 && !others.some((o) => collide(c, o, heights) || (room(c, o, heights) && flat(c.to, o.to) < room(c, o, heights)));
  const n = flat(a.from, a.to); const go: Vec3 = [(a.to[0] - a.from[0]) / n, 0, (a.to[2] - a.from[2]) / n]; const back: Vec3 = go[0] >= 0 ? [go[2], 0, -go[0]] : [-go[2], 0, go[0]]; // away from the camera
  const inside = (p: Vec3) => Math.abs(p[0]) <= 6 && Math.abs(p[2]) <= 4;
  const lanes = [1, -1, 2, -2, 3, -3, 4, -4, 5, -5].map((k) => { const by = back.map((x) => x * k * 0.35) as Vec3; return { ...a, from: free ? add(a.from, by) : a.from, to: add(a.to, by) }; }).filter((c) => inside(c.from) && inside(c.to));
  const stops = Array.from({ length: STEPS }, (_, i) => ({ ...a, to: mix(a.from, a.to, 1 - (i + 1) / STEPS) })).filter((c) => hits.every((o) => flat(c.to, o.to) >= 2 * room(a, o, heights)));
  const meets = hits.some((o) => flat(a.to, o.to) < room(a, o, heights) + 1.2);
  return (meets ? [...stops, ...lanes] : [...lanes, ...stops]).find(clear) ?? { ...a, to: a.from };
}
/** Who walks through whom in a shot. */
export function walksThrough(shot: Shot, heights: Record<string, number>): string[] {
  const all: Path[] = [...shot.actors, ...shot.props];
  return shot.actors.flatMap((a, i) => all.filter((b, k) => (k > i) && collide(a, b, heights)).map((b) => `${shot.shotId}: ${a.id} and ${b.id} walk through each other`));
}

/** Things that can be held, and where they were left at the end of the scene before. */
export interface Small { ids: Set<string>; start?: Map<string, Vec3> }
/** Feelings, which a viewer reads in the face. */
const FEELS = ['sad', 'surprised', 'laugh', 'cheer', 'clap', 'dance'];
/** Who holds what. A thing that was drawn in the air beside somebody, without a word about it, is in their hands. Everybody holds one thing, and nothing that is too big for them. */
function inHands(b: Board, heights: Record<string, number>, small: Set<string>): Board {
  const full = new Set<string>(); const fits = (p: PropCue, id: string) => (heights[p.id] ?? 0.4) <= 0.8 * (heights[id] ?? 1);
  const props = [...b.props].sort((x, y) => Number(!!y.heldBy) - Number(!!x.heldBy)).map((p): PropCue => {
    const { heldBy, ...loose } = p; const mid = mix(p.from, p.to, 0.5); const far = (a: ActorCue) => flat(mix(a.from, a.to, 0.5), mid) / (heights[a.id] ?? 1);
    const by = b.actors.find((a) => a.id === heldBy)?.id ?? (small.has(p.id) && p.motion === 'none' && p.from[1] > 0.1 && p.to[1] > 0.1 ? b.actors.filter((a) => far(a) < 0.8 && p.from[1] < 1.3 * (heights[a.id] ?? 1)).sort((x, y) => far(x) - far(y))[0]?.id : undefined);
    if (!by || !small.has(p.id) || full.has(by) || !fits(p, by)) return loose; full.add(by); return { ...loose, heldBy: by };
  });
  const has = (id: string) => new Set(props.filter((p) => p.heldBy === id).map((p) => p.id));
  const actors = b.actors.map((a) => { if (!full.has(a.id)) return a; const c = { ...a }; if (c.lookAt && has(a.id).has(c.lookAt)) delete c.lookAt; if (c.animation === 'clap') c.animation = 'cheer'; return c; }); // full hands cannot clap
  return { ...b, actors, props: b.props.map((p) => props.find((x) => x.id === p.id)!) };
}

const SHARED = ['laugh', 'cheer', 'clap', 'dance'];
/** What friends do together is seen together: when two who are near each other laugh, and only near shots of one of them show it, such a shot becomes a shot of two. */
export function together(boards: Board[]): Board[] {
  const pair = (b: Board) => { const me = b.actors.find((a) => a.id === b.subject); return me && SHARED.includes(me.animation) && b.actors.some((o) => o !== me && o.animation === me.animation && flat(o.to, me.to) < 2.5) ? me.animation : null; };
  const near = (b: Board) => ['close-up', 'extreme-close-up', 'medium'].includes(b.type); const seen = new Set(boards.filter((b) => !near(b)).flatMap((b) => pair(b) ?? []));
  return boards.map((b) => { const does = near(b) ? pair(b) : null; if (!does || seen.has(does)) return b; seen.add(does); return { ...b, type: 'two-shot' as const }; });
}
/** Make a storyboard playable: one unbroken path per actor, positions on the set, gaits that fit the distance, and the exact length. */
export function settle(boards: Board[], sceneSec: number, heights: Record<string, number>, small: Small = { ids: new Set() }): Board[] {
  const total = boards.reduce((a, b) => a + b.duration, 0); const where = new Map<string, Vec3>([...(small.start ?? [])].filter(([id]) => small.ids.has(id))); const faced = new Map<string, number>();
  const led = new Map<string, { asked: Vec3; got: Vec3 }>(); // who ended elsewhere than the board says
  const keep = (v: Vec3, prop: boolean): Vec3 => [Math.max(-6, Math.min(6, v[0])), prop ? Math.max(0, Math.min(4, v[1])) : 0, Math.max(-4, Math.min(4, v[2]))];
  return together(boards.map((b) => inHands(b, heights, small.ids))).map((b) => {
    const duration = (b.duration / total) * sceneSec;
    const walk = <T extends { id: string; from: Vec3; to: Vec3 }>(c: T, prop: boolean): T => {
      const from = where.get(c.id) ?? keep(c.from, prop); const to = keep(c.to, prop); const l = led.get(c.id);
      return { ...c, from, to: l && flat(l.asked, to) < 0.15 ? l.got : to };
    };
    // A small thing lies where it was left, until somebody takes it or it is said to move.
    const lies = (p: PropCue): PropCue => {
      if (p.heldBy) { const by = b.actors.find((a) => a.id === p.heldBy)!; return { ...p, from: where.get(by.id) ?? keep(by.from, false), to: keep(by.to, false), motion: 'none' }; }
      const was = where.get(p.id); if (!small.ids.has(p.id) || p.motion !== 'none' || flat(p.from, p.to) > 0.05) return walk(p, true);
      const down = keep([p.to[0], 0, p.to[2]], true); const at = !was ? down : was[1] < 0.1 ? was : flat(was, down) < 1.6 ? down : keep([was[0], 0, was[2] + 0.2], true); // put down near whoever had it
      return { ...p, from: at, to: at };
    };
    let props = b.props.map(lies);
    const ways = b.actors.map((x) => walk(x, false)).map((x, i, all) => {
      // Whoever comes to somebody for the first time comes from the side, so that their face is seen and not their back.
      const [dx, dz] = [x.from[0] - x.to[0], x.from[2] - x.to[2]]; const n = Math.hypot(dx, dz); if (where.has(x.id) || n < 0.5) return x;
      const host = all.find((o, k) => k !== i && flat(o.from, o.to) <= 0.05 && flat(o.to, x.to) < 2.5); if (!host) return x;
      if (dz < 0.5 * n) return n <= 2.5 ? x : { ...x, from: mix(x.to, x.from, 2.5 / n) }; // a short way, so that the camera can be near
      const side = Math.sign(x.to[0] - host.to[0]) || Math.sign(dx) || 1; const way = Math.min(n, 2.5); return { ...x, from: keep([x.to[0] + side * way * 0.97, 0, x.to[2] + way * 0.24], false) };
    });
    for (const [i, a] of ways.entries()) {
      const way = around(a, [...ways.filter((_, k) => k !== i), ...props], heights, !where.has(a.id)); if (way === a) continue;
      led.set(a.id, { asked: keep(b.actors[i].to, false), got: way.to }); ways[i] = way;
    }
    for (const c of ways) where.set(c.id, c.to);
    const ends = (id: string, p: Vec3) => { where.set(id, p); const l = led.get(id); if (l) l.got = p; return p; };
    const actors = ways.map((a) => {
      const speed = flat(a.from, a.to) / duration / (heights[a.id] ?? 1);
      if (speed < 0.05) return { ...a, to: ends(a.id, a.from), animation: ['walk', 'run'].includes(a.animation) ? 'idle' as const : a.animation };
      if (speed > 3) { const to = ends(a.id, mix(a.from, a.to, 3 / speed)); return { ...a, to, animation: 'run' as const }; } // too far for the time
      return { ...a, animation: a.animation === 'jump' ? 'jump' as const : speed > 1.7 ? 'run' as const : 'walk' as const };
    });
    props = props.map((p) => { const by = p.heldBy && actors.find((a) => a.id === p.heldBy); return by ? { ...p, from: by.from, to: by.to } : p; });
    const all = [...actors, ...props]; const at = (id: string) => { const c = all.find((x) => x.id === id); return c ? mix(c.from, c.to, 0.5) : null; };
    // Someone who stands still with no direction keeps the last one, as the engine does. Said here, so that the camera finds the face.
    // Whoever looks at someone turns to them, and whoever walks faces the way they go, whatever direction was also written down.
    const turned = actors.map((x) => {
      const goal = x.lookAt && x.lookAt !== x.id ? at(x.lookAt) : null; const goes = flat(x.from, x.to) > 0.05; const { rotationY: _, ...free } = x;
      const a: ActorCue = { ...(goes || (goal && flat(goal, x.to) > 0.05) ? free : x) };
      // "look" turns the head to all sides. Whoever looks at someone keeps their face on them.
      if (a.animation === 'look' && goal && !goes) a.animation = 'idle';
      const last = faced.get(a.id); const open = a.rotationY === undefined && flat(a.from, a.to) <= 0.05 && !(a.lookAt && a.lookAt !== a.id && at(a.lookAt));
      let c: ActorCue = open && last !== undefined ? { ...a, rotationY: Math.round(last) } : a;
      if (c.animation === 'sleep') { // sees nothing, so what it looks at does not matter, but the viewer must see its face
        const now = ((facing(c, at) + 540) % 360) - 180; const { lookAt: __, ...lies } = c; if (Math.abs(now) > 75) c = { ...lies, rotationY: now < 0 ? -45 : 45 };
      } else if (['cheer', 'clap', 'dance'].includes(c.animation) && !goes && c.lookAt && at(c.lookAt)) { // raised arms do not show from the side, so they turn half to the viewer
        const now = ((facing(c, at) + 540) % 360) - 180; const { lookAt: __, ...glad } = c; if (Math.abs(now) > 40) c = { ...glad, rotationY: now < 0 ? -35 : 35 };
      }
      faced.set(a.id, facing(c, at)); return c;
    });
    // A feeling is for the viewer, also at a river, where everybody faces the water. A near shot stands before the face of its subject, elsewhere the camera is in front of the stage.
    const star = turned.find((a) => a.id === b.subject); const close = !['wide', 'two-shot', 'tracking', 'over-the-shoulder'].includes(b.type); const sees = (a: ActorCue) => !!a.lookAt && !!at(a.lookAt);
    const awayFrom = (a: ActorCue, side: number) => (((facing(a, at) - side + 540) % 360) + 360) % 360 - 180;
    for (const a of [...turned].sort((x, y) => Number(y === star) - Number(x === star))) { // the subject first, because in a near shot the camera follows its face
      if (!FEELS.includes(a.animation) || flat(a.from, a.to) > 0.05 || (b.type === 'two-shot' && turned.some((o) => o.id === a.lookAt))) continue; // the camera of a shot of two stands beside them
      const lead = turned.find((x) => x.id === b.subject); const side = lead && close && flat(lead.from, lead.to) < 0.05 && (a !== star || sees(a)) ? facing(lead, at) : 0;
      const off = awayFrom(a, side); if (Math.abs(off) <= (sees(a) ? 100 : a === star && close ? 75 : 50)) continue;
      // Half to the viewer, and half to whoever is nearest.
      const other = turned.filter((o) => o.id !== a.id).sort((x, y) => flat(x.to, a.to) - flat(y.to, a.to))[0]; const across = other ? (other.to[0] - a.to[0]) * Math.cos((side * Math.PI) / 180) : 0; const way = Math.abs(across) > 0.2 ? Math.sign(across) : off < 0 ? -1 : 1;
      const { lookAt: _, ...felt } = a; turned[turned.indexOf(a)] = { ...felt, rotationY: Math.round((((side + way * 35 + 540) % 360) + 360) % 360 - 180) }; if (Math.abs(side) < 90) faced.set(a.id, side + way * 35);
    }
    // In the hands: before the body. The engine finds the exact place, this one is for the camera.
    props = props.map((p) => { const by = p.heldBy && turned.find((a) => a.id === p.heldBy); if (!by) return p; const h = heights[by.id] ?? 1; const go = heading(facing(by, at)); const off: Vec3 = [go[0] * 0.3 * h, 0.4 * h, go[2] * 0.3 * h]; return { ...p, from: round(add(by.from, off)), to: round(add(by.to, off)) }; });
    for (const p of props) where.set(p.id, p.to);
    return { ...b, duration, actors: turned, props };
  });
}
/** Who does not see what they look at, and who stands back to back in a shot of two. */
export function turnedAway(shot: Shot): string[] {
  const all = [...shot.actors, ...shot.props]; const at = (id: string) => { const c = all.find((x) => x.id === id); return c ? mix(c.from, c.to, 0.5) : null; };
  const off = (a: ActorCue, p: Vec3) => { const d = sub(p, mix(a.from, a.to, 0.5)); const n = Math.hypot(d[0], d[2]); if (n < 0.05) return 0; const f = heading(facing(a, at)); return (Math.acos(Math.max(-1, Math.min(1, (f[0] * d[0] + f[2] * d[2]) / n))) * 180) / Math.PI; };
  const still = shot.actors.filter((a) => flat(a.from, a.to) <= 0.05); const bad: string[] = [];
  for (const a of still) { const p = a.lookAt && a.lookAt !== a.id ? at(a.lookAt) : null; if (p && off(a, p) > 60) bad.push(`${shot.shotId}: ${a.id} is turned away from ${a.lookAt}`); }
  if (shot.type === 'two-shot' && !bad.length && still.length === 2 && shot.actors.length === 2) { const [a, b] = still; if (off(a, at(b.id)!) > 100 && off(b, at(a.id)!) > 100) bad.push(`${shot.shotId}: ${a.id} and ${b.id} stand back to back`); }
  return bad;
}
/** Movements in which somebody does something that the viewer should see. */
const acts = (a: ActorCue) => !['idle', 'look', 'walk', 'run'].includes(a.animation);
type Seen = Pick<Shot, 'type' | 'actors' | 'props' | 'camera'>;
const eyeAt = (shot: Seen, u: number): Vec3 => { const f = shot.camera.follow ? [...shot.actors, ...shot.props].find((x) => x.id === shot.camera.follow) : null; return add(mix(shot.camera.position, shot.camera.toPosition, u), f ? mix(f.from, f.to, u) : [0, 0, 0]); };
/** Who is behind somebody or something, and how much of the part that is in the picture (0 to 1). In close shots only the one the camera is on counts. */
export function hidden(shot: Seen, heights: Record<string, number>): { id: string; by: string; share: number; acts: boolean }[] {
  const size = (id: string) => heights[id] ?? 1; const top = (a: ActorCue) => size(a.id) * (1 - lowered(a.animation));
  const blocks = [...shot.actors.map((a) => ({ c: a as Path, r: 0.25 * size(a.id), top: top(a) })), ...shot.props.filter((p) => !p.open && p.motion === 'none' && p.from[1] <= 0.2 && size(p.id) >= 0.5).map((p) => ({ c: p as Path, r: (size(p.id) > 1.5 ? 0.07 : 0.4) * size(p.id), top: size(p.id) }))];
  const aim = add(mix(shot.camera.target, shot.camera.toTarget, 0.5), sub(eyeAt(shot, 0.5), mix(shot.camera.position, shot.camera.toPosition, 0.5)));
  const who = ['wide', 'two-shot', 'tracking'].includes(shot.type) ? shot.actors : [...shot.actors].sort((a, b) => flat(mix(a.from, a.to, 0.5), aim) - flat(mix(b.from, b.to, 0.5), aim)).slice(0, 1);
  const at = (id: string) => { const c = [...shot.actors, ...shot.props].find((x) => x.id === id); return c ? mix(c.from, c.to, 0.5) : null; };
  return who.flatMap((a) => {
    let all = 0; const by = new Map<string, number>(); let covered = 0;
    for (const u of [0.1, 0.5, 0.9]) {
      const eye = eyeAt(shot, u); const me = mix(a.from, a.to, u); const n = flat(eye, me); if (n < 0.05) continue; const side: Vec3 = [(me[2] - eye[2]) / n, 0, (eye[0] - me[0]) / n]; const h = size(a.id);
      const body = [0.15, 0.35, 0.55, 0.75, 0.95].flatMap((y) => [-0.2, -0.1, 0, 0.1, 0.2].map((x): Vec3 => [side[0] * x * h, y * top(a), side[2] * x * h]));
      const to = heading(facing(a, at)); const arm = a.animation === 'point' ? [0.2, 0.25, 0.3, 0.35, 0.4].map((x): Vec3 => [to[0] * x * h, 0.5 * h, to[2] * x * h]) : [];
      for (const part of [...body, ...arm]) {
        const p = add(me, part); const s = project(shot, p, u); if (!s || Math.abs(s[0]) > 1 || Math.abs(s[1]) > 1) continue; all++;
        const hit = blocks.find((b) => {
          if (b.c.id === a.id) return false; const q = mix(b.c.from, b.c.to, u); const l = flat(eye, p); const go: Vec3 = [(p[0] - eye[0]) / l, 0, (p[2] - eye[2]) / l];
          const along = (q[0] - eye[0]) * go[0] + (q[2] - eye[2]) * go[2]; if (along < -b.r || along > n - 0.05) return false; // behind the camera, or behind the one we look at
          return Math.abs((q[0] - eye[0]) * go[2] - (q[2] - eye[2]) * go[0]) < b.r && eye[1] + ((p[1] - eye[1]) * Math.max(0, along)) / l < b.top;
        });
        if (hit) { covered++; by.set(hit.c.id, (by.get(hit.c.id) ?? 0) + 1); }
      }
    }
    return covered ? [{ id: a.id, by: [...by].sort((x, y) => y[1] - x[1])[0][0], share: covered / all, acts: acts(a) }] : [];
  });
}
/** How much it disturbs that a piece of somebody else stands at the edge of a near shot: 0 when they are in the picture or outside it. */
export function cutOff(shot: Seen & { subject?: string }, heights: Record<string, number>): number {
  if (!['close-up', 'extreme-close-up', 'medium', 'low-angle'].includes(shot.type)) return 0;
  return shot.actors.filter((a) => a.id !== shot.subject).reduce((sum, a) => sum + Math.max(...[0.1, 0.5, 0.9].map((u) => {
    const h = heights[a.id] ?? 1; const me = mix(a.from, a.to, u); const eye = eyeAt(shot, u); const n = flat(eye, me); if (n < 0.05) return 0.2; const side: Vec3 = [(me[2] - eye[2]) / n, 0, (eye[0] - me[0]) / n];
    const p = [-0.25, -0.12, 0, 0.12, 0.25].map((x) => project(shot, add(me, [side[0] * x * h, 0.65 * h * (1 - lowered(a.animation)), side[2] * x * h]), u)); const inside = p.filter((q) => q && Math.abs(q[0]) < 1 && Math.abs(q[1]) < 1).length; return inside > 0 && inside < 5 ? 0.2 : 0; // less than being hidden
  })), 0);
}
/** Who stands right before the lens, so that a piece of them fills a side of the picture, though the shot is about somebody farther away. */
export function nearLens(shot: Seen & { subject?: string }, heights: Record<string, number>): string[] {
  if (shot.type === 'over-the-shoulder') return [];
  const cues = [...shot.actors, ...shot.props]; const aim = (u: number) => add(mix(shot.camera.target, shot.camera.toTarget, u), sub(eyeAt(shot, u), mix(shot.camera.position, shot.camera.toPosition, u)));
  return shot.actors.filter((a) => a.id !== shot.subject && [0.1, 0.5, 0.9].some((u) => {
    const h = heights[a.id] ?? 1; const me = mix(a.from, a.to, u); const eye = eyeAt(shot, u); const n = flat(eye, me); const s = cues.find((c) => c.id === shot.subject);
    if (n > 1.2 * h || n > 0.6 * flat(eye, s ? mix(s.from, s.to, u) : aim(u))) return false; if (n < 0.3 * h) return true; const side: Vec3 = [(me[2] - eye[2]) / n, 0, (eye[0] - me[0]) / n];
    return [0.2, 0.45, 0.7].some((y) => [-0.25, 0, 0.25].some((x) => { const q = project(shot, add(me, [side[0] * x * h, y * h * (1 - lowered(a.animation)), side[2] * x * h]), u); return !!q && Math.abs(q[0]) < 1 && Math.abs(q[1]) < 1; }));
  })).map((a) => a.id);
}
/** The same, in words for the report. The finished film no longer knows the subject: it is whoever is nearest to where the camera looks. */
export function crowds(shot: Shot, heights: Record<string, number>): string[] {
  const aim = add(mix(shot.camera.target, shot.camera.toTarget, 0.5), sub(eyeAt(shot, 0.5), mix(shot.camera.position, shot.camera.toPosition, 0.5)));
  const subject = [...shot.actors].sort((a, b) => flat(mix(a.from, a.to, 0.5), aim) - flat(mix(b.from, b.to, 0.5), aim))[0]?.id;
  return nearLens({ ...shot, subject }, heights).map((id) => `${shot.shotId}: ${id} stands right before the camera`);
}
/** Who does something that nobody can see because another is in the way. */
export const outOfSight = (shot: Shot, heights: Record<string, number>): string[] => (shot.type === 'over-the-shoulder' ? [] : hidden(shot, heights).filter((x) => x.acts && x.share > 0.5).map((x) => `${shot.shotId}: ${x.by} hides ${x.id}, who should be seen (${shot.actors.find((a) => a.id === x.id)!.animation})`));
/** Who shows a feeling with the back to the camera. */
export function feelsAway(shot: Shot): string[] {
  const at = (id: string) => { const c = [...shot.actors, ...shot.props].find((x) => x.id === id); return c ? mix(c.from, c.to, 0.5) : null; }; if (shot.type === 'over-the-shoulder') return [];
  return shot.actors.filter((a) => { const seen = onScreen(shot, a.id, 1, 0.5); if (!seen || Math.abs(seen[0]) > 1) return false; const d = sub(eyeAt(shot, 0.5), mix(a.from, a.to, 0.5)); const n = Math.hypot(d[0], d[2]); const f = heading(facing(a, at)); return FEELS.includes(a.animation) && n > 0.05 && (f[0] * d[0] + f[2] * d[2]) / n < -0.25; }).map((a) => `${shot.shotId}: ${a.id} has their back to the viewer (${a.animation})`);
}
/** Small things that hang in the air, or lie somewhere else than in the shot before though nobody took them. */
export function strayThings(shots: Shot[], small: Set<string>): string[] {
  const last = new Map<string, PropCue>();
  return shots.flatMap((s) => s.props.filter((p) => small.has(p.id)).flatMap((p) => {
    const was = last.get(p.id); last.set(p.id, p); if (p.heldBy) return s.actors.some((a) => a.id === p.heldBy) ? [] : [`${s.shotId}: ${p.id} is held by ${p.heldBy}, who is not there`];
    if (p.motion === 'none' && flat(p.from, p.to) <= 0.05 && p.from[1] > 0.1) return [`${s.shotId}: ${p.id} hangs in the air`];
    return was && !was.heldBy && was.to[1] < 0.1 && flat(was.to, p.from) > 0.3 ? [`${s.shotId}: ${p.id} jumps to another place`] : [];
  }));
}
/** Who sleeps with their back to the camera. */
export function sleepsAway(shot: Shot): string[] {
  const at = (id: string) => { const c = [...shot.actors, ...shot.props].find((x) => x.id === id); return c ? mix(c.from, c.to, 0.5) : null; }; const eye = eyeAt(shot, 0.5);
  return shot.actors.filter((a) => { if (a.animation !== 'sleep') return false; const d = sub(eye, a.to); const n = Math.hypot(d[0], d[2]); const f = heading(facing(a, at)); return n > 0.05 && (f[0] * d[0] + f[2] * d[2]) / n < -0.35; }).map((a) => `${shot.shotId}: ${a.id} sleeps with their back to the camera`);
}
/** Whoever sleeps goes on sleeping while somebody comes to them, and wakes when that one is there. `asleep`: who sleeps already, and afterwards who still does. */
export function sleepOn(shots: Board[], asleep: Set<string>): Board[] {
  return shots.map((b, k) => {
    const comes = (me: ActorCue) => b.actors.some((o) => o.id !== me.id && flat(o.from, o.to) > 0.3 && flat(o.to, me.to) < flat(o.from, me.to) && flat(o.to, me.to) < 2.5);
    const actors = b.actors.map((a) => {
      if (!asleep.has(a.id) || a.animation === 'sleep' || a.animation === 'talk' || flat(a.from, a.to) > 0.05 || !shots[k + 1]?.actors.some((x) => x.id === a.id) || !comes(a)) return a;
      const { lookAt: _, wakesAt: __, ...lies } = a; return { ...lies, animation: 'sleep' as const };
    }).map((a) => { // whoever wakes is first seen asleep, and opens their eyes in the picture
      const { wakesAt, ...plain } = a; const wakes = asleep.has(a.id) && a.animation !== 'sleep' && flat(a.from, a.to) <= 0.05 && b.duration >= 1.5;
      return wakes ? { ...plain, wakesAt: Math.min(wakesAt ?? 0.45, 0.6) } : plain;
    });
    for (const a of actors) if (a.animation === 'sleep') asleep.add(a.id); else asleep.delete(a.id);
    return { ...b, actors };
  });
}
/**
 * Things that stand, such as a tree, stay where they are: in every shot of a scene, and in later scenes at the same spot. It is the same spot
 * when somebody begins the scene where they were at the end of the last one in that place. `stands`: the ids of such things in the scene.
 * `open`: those of them that people walk through. `settled` also gets where every other thing was left, for the small ones that lie on the ground.
 */
export function stay(scenes: { place: string; stands: string[]; shots: Board[] }[], heights: Record<string, number>, settled: (shots: Board[], i: number, start: Map<string, Vec3>) => Board[], open: Set<string> = new Set()): Board[][] {
  const known = new Map<string, { things: Map<string, Vec3>; left: Map<string, Vec3>; people: Map<string, Vec3>; asleep: Set<string> }>();
  return scenes.map((s, i) => {
    const was = known.get(s.place); const same = !!was && s.shots[0].actors.some((a) => was.people.has(a.id) && flat(was.people.get(a.id)!, a.from) < 0.6);
    const things = new Map<string, Vec3>(same ? was.things : []); let shots = s.shots;
    for (const id of s.stands) {
      const own = shots.flatMap((b) => b.props).find((p) => p.id === id); const at = (same ? was.things.get(id) : undefined) ?? own?.from; if (!at) continue;
      const cue: z.infer<typeof PropCue> = { id, from: at, to: at, motion: 'none', ...(open.has(id) ? { open: true } : {}) }; const inside = shots.some((b, k) => b.actors.some((a) => { const r = room(cue, a, heights); return (k === 0 && flat(a.from, at) < r) || (flat(a.from, a.to) <= 0.05 && flat(a.to, at) < r); }));
      if (inside && !own) continue; // somebody has their place there now
      things.set(id, at); shots = shots.map((b) => ({ ...b, props: [...b.props.filter((p) => p.id !== id), cue] }));
    }
    const asleep = new Set(same ? was.asleep : []); const left = new Map(same ? was.left : []); const done = settled(sleepOn(shots, asleep), i, left); for (const b of done) for (const p of b.props) left.set(p.id, p.to); const people = new Map(same ? was.people : []); for (const b of done) for (const a of b.actors) people.set(a.id, a.to);
    known.set(s.place, { things, left, people, asleep }); return done;
  });
}
/** Where the subject's head is in the picture at a moment, as −1…1 across and up; null when it is behind the camera. */
export function onScreen(shot: Seen, id: string, height: number, u: number, share = 0.7): [number, number] | null {
  const c = [...shot.actors, ...shot.props].find((x) => x.id === id); if (!c) return null; const actor = shot.actors.find((a) => a.id === id);
  return project(shot, add(mix(c.from, c.to, u), [0, actor ? height * (share - lowered(actor.animation, share)) : 0, 0]), u);
}
/** A point of the stage in the picture, as −1…1 across and up; null when it is behind the camera. */
function project(shot: Seen, p: Vec3, u: number): [number, number] | null {
  const cues = [...shot.actors, ...shot.props]; const f = shot.camera.follow ? cues.find((x) => x.id === shot.camera.follow) : null; const base: Vec3 = f ? mix(f.from, f.to, u) : [0, 0, 0];
  const eye = add(mix(shot.camera.position, shot.camera.toPosition, u), base); const look = add(mix(shot.camera.target, shot.camera.toTarget, u), base);
  const z0 = sub(look, eye); const n = Math.hypot(...z0); const zf = z0.map((x) => x / n) as Vec3;
  const rn = Math.hypot(zf[2], zf[0]) || 1; const xr: Vec3 = [-zf[2] / rn, 0, zf[0] / rn];
  const up: Vec3 = [xr[1] * zf[2] - xr[2] * zf[1], xr[2] * zf[0] - xr[0] * zf[2], xr[0] * zf[1] - xr[1] * zf[0]];
  const v = sub(p, eye); const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; const depth = dot(v, zf);
  if (depth < 0.05) return null;
  const { focalLength: mm, toFocalLength = mm } = shot.camera; const k = (2 * (mm + (toFocalLength - mm) * u)) / FILM;
  return [(dot(v, xr) / depth) * k, (dot(v, up) / depth) * k * ASPECT];
}
