/** Short words for writing a test film. A film is a script and the storyboard an AI could have drawn for it, mistakes included. */
export const LOOKS = {
  bear: { height: 1.5, body: '#8a5a34', clothes: '#c0392b' }, mouse: { height: 0.7, body: '#9a9aa5', clothes: '#2e86de' }, rabbit: { height: 1, body: '#e8dccb', clothes: '#3d9a6a' },
  tiger: { height: 1.4, body: '#ee9038', clothes: '#2e86de', accent: '#33211a' }, cow: { height: 1.5, body: '#f5eee2', clothes: '#c0392b', accent: '#7a4d30' }, tortoise: { height: 0.6, body: '#8fae5c', clothes: '#d98a1f', accent: '#7a5a34' }, crocodile: { height: 1.45, body: '#6aa653', clothes: '#8e44ad', accent: '#41763a' },
};
export const THINGS = { ball: '#e2453c', tree: '#4e8f3f', butterfly: '#ff9d3c', lantern: '#c98a2b', flower: '#e86aa6', 'finish-line': '#e2453c' };
/** Somebody in a shot: at('bear', 'sad', [x, z], { to: [x, z], lookAt, rotationY }). */
export const at = (id, animation, [x, z], { to, ...more } = {}) => ({ id, animation, from: [x, 0, z], to: to ? [to[0], 0, to[1]] : [x, 0, z], ...more });
/** Things are [id, from, to, motion, who holds it]; all but the first two may be left out. */
export const shot = (type, subject, duration, actors, things = [], more = {}) => ({ type, subject, duration, movement: 'static', purpose: '', transition: { type: 'cut', duration: 0 }, actors, props: things.map(([id, from, to = from, motion = 'none', heldBy]) => ({ id, from, to, motion, ...(heldBy ? { heldBy } : {}) })), ...more });
/** `surfaces`: with pictures on the ground, the bark and so on. `expect` gets the finished film and returns [what should be true, whether it is]. Faults that every film is checked for need no line here. */
export const film = (id, { about, cast, places, props = [], scenes, surfaces = false, expect = () => [] }) => ({
  id, about, surfaces, expect,
  script: {
    title: id, language: 'English', logline: about,
    cast: cast.map((c) => ({ id: c, name: c, species: c, role: '', look: '' })), places: places.map((p) => ({ id: p, name: p, kind: p, look: '' })), props: props.map((p) => ({ id: p, name: p, kind: p, look: '' })),
    scenes: scenes.map((s) => { const used = new Set(s.shots.flatMap((x) => x.props.map((p) => p.id))); return { id: s.id, title: s.id, place: s.place, duration: s.duration, action: s.action, cast, props: props.filter((p) => used.has(p)), lines: (s.lines ?? []).map(([speaker, text]) => ({ speaker, text })) }; }),
  },
  boards: { scenes: scenes.map((s) => ({ sceneId: s.id, shots: s.shots })) },
});
