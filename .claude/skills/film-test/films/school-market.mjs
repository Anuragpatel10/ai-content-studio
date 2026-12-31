/** Shapes that differ from the others: a shell, a long snout with a thick tail, horns and stripes, in the classroom and the market. */
import { at, film, shot } from '../scripts/parts.mjs';
const ball = (heldBy, x = 0) => ['ball', [x, 0, 0.4], [x, 0, 0.4], 'none', heldBy];
export default film('school-market', {
  about: 'Tortoise, crocodile, cow and tiger in the classroom and the market',
  cast: ['tortoise', 'crocodile', 'cow', 'tiger'], places: ['school', 'market'], props: ['ball'],
  scenes: [
    { id: 'scene-1', place: 'school', duration: 9, action: 'The tortoise walks in and waves. The crocodile waves back.', shots: [
      shot('wide', 'tortoise', 3, [at('tortoise', 'walk', [-3, 0.5], { to: [-0.9, 0.5] }), at('crocodile', 'idle', [1.3, 0], { lookAt: 'tortoise' })]),
      shot('medium', 'crocodile', 3, [at('tortoise', 'idle', [-0.9, 0.5], { lookAt: 'crocodile' }), at('crocodile', 'wave', [1.3, 0], { lookAt: 'tortoise' })]),
      shot('close-up', 'tortoise', 3, [at('tortoise', 'talk', [-0.9, 0.5], { lookAt: 'crocodile' }), at('crocodile', 'idle', [1.3, 0], { lookAt: 'tortoise' })]),
    ] },
    { id: 'scene-2', place: 'market', duration: 9, action: 'The cow holds a ball. The tiger is surprised, and both cheer.', shots: [
      shot('wide', 'cow', 3, [at('cow', 'idle', [-0.9, 0], { lookAt: 'tiger' }), at('tiger', 'surprised', [1.1, 0], { lookAt: 'cow' })], [ball('cow')]),
      shot('close-up', 'tiger', 3, [at('cow', 'idle', [-0.9, 0], { lookAt: 'tiger' }), at('tiger', 'talk', [1.1, 0], { lookAt: 'cow' })], [ball('cow')]),
      shot('two-shot', 'cow', 3, [at('cow', 'cheer', [-0.9, 0], { lookAt: 'tiger' }), at('tiger', 'cheer', [1.1, 0], { lookAt: 'cow' })], [ball(undefined, 2.6)]),
    ] },
  ],
  expect: ({ shots }) => [['the cow holds the ball', shots[3].props[0].heldBy === 'cow']],
});
