import { Blocks, BookOpen, Flame, Ghost, Leaf, Lightbulb, Moon, PencilLine, Smartphone } from 'lucide-react';

/** Example pictures live in client/public/looks. The icon and colour show if one is missing. */
const pic = (name) => `/looks/${name}.webp`;

/** Every video type: name, icon, colour, example picture. */
export const TYPES = [
  ['Sleep and bedtime', Moon, 'indigo', pic('type-sleep')], ['Short story', BookOpen, 'orange', pic('type-story')], ['Kids cartoon 3D', Blocks, 'pink', pic('type-cartoon')],
  ['Horror and mystery', Ghost, 'violet', pic('type-horror')], ['YouTube Short', Smartphone, 'red', pic('type-short')], ['Facts and explainers', Lightbulb, 'amber', pic('type-facts')],
  ['Devotional', Flame, 'orange', pic('type-devotional')], ['Relax and nature', Leaf, 'green', pic('type-relax')], ['Hand-drawn story', PencilLine, 'teal', pic('type-drawn')],
];
export const TYPE_NAMES = TYPES.map(([name]) => name);
export const typePic = (name) => TYPES.find(([t]) => t === name)?.[3];

/** The same rabbit in every art style, so that only the style differs. */
export const STYLES = ['Storybook', 'Gouache', '3D cartoon', 'Hand-drawn', 'Watercolour', 'Flat and simple'];
export const NARRATORS = ['Asha · Hindi', 'Mohan · Hindi', 'Neel · Hindi'];
export const stylePic = (name) => (STYLES.includes(name) ? pic(`style-${name.toLowerCase().replaceAll(' ', '-')}`) : undefined);

/** Kinds of film in the AI studio. Realistic video has no example, because none has been made here yet. */
export const FILM_PICS = Object.fromEntries(['animation-3d', 'explainer', 'advert'].map((k) => [k, pic(`film-${k}`)]).concat([['animation-2d', pic('type-story')]]));
