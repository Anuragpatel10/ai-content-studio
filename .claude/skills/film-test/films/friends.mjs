/** Two friends in two scenes of one place: they talk, one walks past the other, they cheer together, and the tree stays. */
import { at, film, shot } from '../scripts/parts.mjs';
export default film('friends', {
  about: 'Friends talk, pass each other and cheer beside a tree',
  cast: ['rabbit', 'mouse'], places: ['forest'], props: ['tree', 'butterfly'],
  scenes: [
    { id: 'scene-1', place: 'forest', duration: 8, action: 'The rabbit and the mouse talk by a tree. The mouse points at a butterfly.',
      lines: [['rabbit', 'What a lovely day.'], ['mouse', 'Look over there!']], shots: [
      shot('two-shot', 'rabbit', 4, [at('rabbit', 'talk', [-0.7, 0], { rotationY: 90 }), at('mouse', 'look', [0.6, 0], { rotationY: 90 })], [['tree', [2.4, 0, -1.4]]], { says: [0] }),
      shot('medium', 'mouse', 4, [at('rabbit', 'look', [-0.7, 0], { lookAt: 'butterfly' }), at('mouse', 'point', [0.6, 0], { lookAt: 'butterfly' })], [['tree', [2.4, 0, -1.4]], ['butterfly', [1.8, 1, 0.6], [2.2, 1.2, 0.8], 'flutter']], { says: [1] })] },
    { id: 'scene-2', place: 'forest', duration: 8, action: 'The mouse walks past the rabbit. They cheer.', shots: [
      shot('wide', 'mouse', 4, [at('rabbit', 'look', [-0.7, 0], { lookAt: 'mouse' }), at('mouse', 'walk', [0.6, 0], { to: [-2.7, 0] })], [['tree', [-3, 0, 1]]]),
      shot('close-up', 'rabbit', 4, [at('rabbit', 'cheer', [-0.7, 0], { lookAt: 'mouse' }), at('mouse', 'cheer', [-2.7, 0], { lookAt: 'rabbit' })], [['tree', [-3, 0, 1]]])] },
  ],
  expect: ({ shots }) => [['the mouse gets past the rabbit', shots[2].actors.find((a) => a.id === 'mouse').to[0] < -1.5], ['whoever cheers together is shown together', shots.some((s) => s.type !== 'close-up' && s.actors.filter((a) => a.animation === 'cheer').length === 2)]],
});
