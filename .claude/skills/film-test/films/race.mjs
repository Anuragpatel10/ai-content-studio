/** The hare and the tortoise, as the AI drew them: somebody before the lens, a finish line on the way, and a sorry that was said while still asleep. */
import { at, film, shot } from '../scripts/parts.mjs';
const line = ['finish-line', [2.2, 0, 1.4]]; const tree = ['tree', [-1, 0, -2]]; const asleep = at('rabbit', 'sleep', [0.2, -1.2], { rotationY: 0 });
export default film('race', {
  about: 'Rabbit and tortoise in a race: a finish line, a sleeper who runs in late, and a low camera',
  cast: ['rabbit', 'tortoise'], places: ['meadow'], props: ['tree', 'finish-line'],
  scenes: [
    { id: 'scene-1', place: 'meadow', duration: 6, action: 'The rabbit runs up to the tortoise and laughs.', lines: [['rabbit', 'You are so slow today!'], ['tortoise', 'Let us race!']], shots: [
      shot('wide', 'tortoise', 1.6, [at('rabbit', 'run', [-2.3, -1.2], { to: [0.6, 0] }), at('tortoise', 'walk', [-1.6, 0], { to: [-0.7, 0] })]),
      shot('low-angle', 'rabbit', 2.3, [at('rabbit', 'laugh', [0.6, 0], { lookAt: 'tortoise' }), at('tortoise', 'idle', [-0.7, 0], { lookAt: 'rabbit' })], [], { says: [0] }),
      shot('two-shot', 'tortoise', 2.1, [at('rabbit', 'idle', [0.6, 0], { lookAt: 'tortoise' }), at('tortoise', 'nod', [-0.7, 0], { lookAt: 'rabbit' })], [], { says: [1] }),
    ] },
    { id: 'scene-2', place: 'meadow', duration: 9, action: 'The rabbit sleeps under the tree. The tortoise walks through the finish line. The rabbit runs in late.', lines: [['rabbit', 'Sorry, my friend!'], ['tortoise', 'Friends!'], ['narrator', 'Slow and steady wins.']], shots: [
      shot('wide', 'tortoise', 2, [at('tortoise', 'walk', [1.2, 0.2], { to: [3.8, 0.2] }), asleep], [line, tree]),
      shot('wide', 'rabbit', 1.5, [at('rabbit', 'run', [0.2, -1.2], { to: [2.9, 0.1] }), at('tortoise', 'idle', [3.8, 0.2], { lookAt: 'rabbit' })], [line, tree]),
      shot('two-shot', 'rabbit', 2.5, [at('rabbit', 'sad', [2.9, 0.1], { lookAt: 'tortoise' }), at('tortoise', 'nod', [3.8, 0.2], { lookAt: 'rabbit' })], [line, tree], { says: [0, 1] }),
      shot('two-shot', 'tortoise', 2, [at('rabbit', 'dance', [2.9, 0.1], { rotationY: 35 }), at('tortoise', 'dance', [3.8, 0.2], { rotationY: -35 })], [line, tree], { says: [2] }),
    ] },
  ],
  expect: ({ movie, shots }) => {
    const win = shots[3]; const gate = win.props.find((p) => p.id === 'finish-line'); const walker = win.actors.find((a) => a.id === 'tortoise');
    const sorry = movie.subtitles.find((s) => s.text.startsWith('Sorry')); const there = movie.scenes[0].duration + shots[4].end;
    return [['the tortoise goes between the poles', walker.from[0] < gate.from[0] && walker.to[0] > gate.from[0] && Math.abs(walker.to[2] - gate.from[2]) < 0.8], ['the rabbit says sorry when it is there', !!sorry && sorry.start >= there]];
  },
});
