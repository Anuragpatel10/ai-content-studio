/** A visitor comes to a sleeper and waves. The storyboard makes the mistakes an AI makes: the visitor comes from the front, and the sleeper lies with the back to us. */
import { at, film, shot } from '../scripts/parts.mjs';
export default film('greeting', {
  about: 'A visitor arrives, waves, and the sleeper wakes',
  cast: ['bear', 'rabbit'], places: ['forest'], props: ['tree'],
  scenes: [{
    id: 'scene-1', place: 'forest', duration: 10, action: 'The bear sleeps under a tree. The rabbit comes to the bear and waves in a friendly way. The bear wakes up and laughs.',
    lines: [['narrator', 'The bear was asleep.'], ['rabbit', 'Good morning, bear!']],
    shots: [
      shot('wide', 'rabbit', 4, [at('bear', 'sleep', [-0.6, 0], { rotationY: 180 }), at('rabbit', 'walk', [0.7, 3.5], { to: [0.7, 0.2] })], [['tree', [-2, 0, -1]]], { says: [0] }),
      shot('medium', 'rabbit', 3, [at('bear', 'sleep', [-0.6, 0]), at('rabbit', 'wave', [0.7, 0.2], { lookAt: 'bear' })], [['tree', [-2, 0, -1]]], { says: [1] }),
      shot('two-shot', 'bear', 3, [at('bear', 'laugh', [-0.6, 0], { lookAt: 'rabbit' }), at('rabbit', 'laugh', [0.7, 0.2], { lookAt: 'bear' })], [['tree', [-2, 0, -1]]]),
    ],
  }],
  expect: ({ shots, ways }) => [
    ['the visitor comes from the side', ways('rabbit', shots[0]).side],
    ['the bear is first seen asleep, then awake', shots[2].actors.find((a) => a.id === 'bear').wakesAt > 0],
  ],
});
