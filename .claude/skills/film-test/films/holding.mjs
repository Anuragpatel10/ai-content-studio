/** Things in the hands of somebody who walks, waves, talks and is sad; one is given away, and one is put down. */
import { at, film, shot } from '../scripts/parts.mjs';
const lit = (heldBy, x = 0) => ['lantern', [x, 0, 0], [x, 0, 0], 'none', heldBy];
const rose = (heldBy) => ['flower', [2.2, 0, 0.6], [2.2, 0, 0.6], 'none', heldBy];
export default film('holding', {
  about: 'A lantern and a flower are carried, given and put down',
  cast: ['bear', 'rabbit'], places: ['meadow'], props: ['lantern', 'flower'],
  scenes: [
    { id: 'scene-1', place: 'meadow', duration: 12, action: 'The bear carries the lantern and waves. The rabbit is sad and holds a flower.', shots: [
      shot('wide', 'bear', 3, [at('bear', 'walk', [-3, 0], { to: [-0.6, 0] }), at('rabbit', 'idle', [1.6, 0], { lookAt: 'bear' })], [lit('bear'), rose()]),
      shot('medium', 'bear', 3, [at('bear', 'wave', [-0.6, 0], { lookAt: 'rabbit' }), at('rabbit', 'idle', [1.6, 0], { lookAt: 'bear' })], [lit('bear'), rose()]),
      shot('medium', 'rabbit', 3, [at('bear', 'idle', [-0.6, 0], { lookAt: 'rabbit' }), at('rabbit', 'sad', [1.6, 0], { rotationY: 180 })], [lit('bear'), rose('rabbit')]),
      shot('two-shot', 'rabbit', 3, [at('bear', 'clap', [-0.6, 0], { lookAt: 'rabbit' }), at('rabbit', 'talk', [1.6, 0], { lookAt: 'bear' })], [rose('bear'), lit(undefined, 0)]),
    ] },
    { id: 'scene-2', place: 'meadow', duration: 3, action: 'The bear laughs.', shots: [
      shot('wide', 'bear', 3, [at('bear', 'laugh', [-0.6, 0], { lookAt: 'rabbit' }), at('rabbit', 'jump', [1.6, 0], { lookAt: 'bear' })], [rose('bear'), lit(undefined, 4)])] },
  ],
  expect: ({ shots }) => {
    const thing = (i, id) => shots[i].props.find((p) => p.id === id);
    return [['the lantern stays where the bear put it', thing(3, 'lantern').to[1] === 0 && thing(3, 'lantern').to[0] === thing(4, 'lantern').to[0]], ['the bear has the flower at the end', thing(4, 'flower').heldBy === 'bear'], ['full hands do not clap', shots[3].actors[0].animation === 'cheer']];
  },
});
