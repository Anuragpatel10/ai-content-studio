/** The characters of an anime film. The writer describes each one for its story, and Blender builds it: workers/blender/anime/figure.py and bird.py. */
import { z } from 'zod';

const color = z.string().regex(/^#[0-9a-fA-F]{6}$/, 'write colours as #rrggbb');
export const EXTRAS = ['whiskers', 'lashes', 'mane', 'horns', 'antlers', 'shell', 'crest', 'glasses', 'hat', 'cap', 'turban', 'crown', 'bow', 'beard', 'moustache', 'scarf'] as const;
export const Design = z.object({
  what: z.string().min(1).max(80).describe('what it is, in English, such as "a young lion" or "a grandmother"'),
  kind: z.enum(['animal', 'bird', 'person']), size: z.number().min(0.7).max(1.3).describe('1 is usual; 0.75 a mouse or a small child, 1.25 an elephant or a tall man'),
  body: z.enum(['slim', 'normal', 'round']),
  colors: z.object({
    main: color.describe('fur, feathers or skin'), second: color.describe('belly and snout of an animal, chest of a bird'), hair: color.describe('hair, mane, beard, crest, end of a tufted tail'),
    clothes: color.describe('upper clothes, hat and scarf'), clothes2: color.describe('trousers, hem, sash or shell'), eyes: color, nose: color.describe('nose, or beak of a bird'),
  }),
  marks: z.enum(['none', 'belly', 'stripes', 'spots']).describe('pattern of the fur; "belly" is a light belly and snout, and stripes and spots have it too'),
  ears: z.enum(['none', 'round', 'pointed', 'long', 'floppy', 'large', 'human']), snout: z.enum(['short', 'long', 'trunk', 'pig', 'human']), tail: z.enum(['none', 'thin', 'bushy', 'puff', 'tuft', 'curly']),
  hair: z.enum(['none', 'short', 'curly', 'long', 'bun', 'ponytail', 'braids']), outfit: z.enum(['none', 'shirt', 'dress', 'kurta', 'robe', 'sari']), extras: z.array(z.enum(EXTRAS)).max(5),
});
export type Design = z.infer<typeof Design>;
export const flies = (d: Design) => d.kind === 'bird';

/** What a design says that cannot be built, for the writer to correct. */
export function checkDesign(d: Design): string[] {
  const bad: string[] = []; const person = d.kind === 'person';
  if (person && (d.snout !== 'human' || !['human', 'none'].includes(d.ears))) bad.push('a person has the snout and ears "human"');
  if (person && d.tail !== 'none') bad.push('a person has no tail');
  if (person && d.outfit === 'none') bad.push('a person wears clothes: choose an outfit');
  if (d.kind === 'animal' && (d.snout === 'human' || d.ears === 'human')) bad.push('an animal does not have a human snout or ears');
  if (d.kind === 'bird' && d.outfit !== 'none') bad.push('a bird has the outfit "none", because its wings are free');
  if (d.extras.filter((x) => ['hat', 'cap', 'turban', 'crown'].includes(x)).length > 1) bad.push('only one thing is worn on the head');
  return bad;
}

const make = (what: string, kind: Design['kind'], main: string, second: string, more: Partial<Omit<Design, 'colors'>> & { colors?: Partial<Design['colors']> } = {}): Design => ({
  what, kind, size: 1, body: 'normal', marks: kind === 'animal' ? 'belly' : 'none', ears: kind === 'person' ? 'human' : kind === 'bird' ? 'none' : 'round', snout: kind === 'person' ? 'human' : 'short', tail: 'none', hair: kind === 'person' ? 'short' : 'none', outfit: kind === 'person' ? 'shirt' : 'none', extras: [], ...more,
  colors: { main, second, hair: '#2a1a14', clothes: '#d8432f', clothes2: '#2f5fa8', eyes: '#7a4a22', nose: kind === 'bird' ? '#f0a030' : '#3a2226', ...more.colors },
});
/** Examples for the writer, and what is used without an AI. The first whose words are in a text is taken. */
export const EXAMPLES: { words: RegExp; design: Design }[] = [
  { words: /\bgirl|लड़की|बच्ची|बेटी/i, design: make('a little girl', 'person', '#d79a6b', '#d79a6b', { size: 0.9, hair: 'braids', outfit: 'dress', extras: ['lashes'], colors: { clothes: '#f2b632', clothes2: '#d8432f' } }) },
  { words: /grandmother|grandma|\bwoman|mother|queen|दादी|नानी|औरत|माँ|रानी/i, design: make('a woman', 'person', '#c98a5c', '#c98a5c', { size: 1.15, hair: 'bun', outfit: 'sari', extras: ['lashes'], colors: { clothes: '#2f9a7a', clothes2: '#f2b632' } }) },
  { words: /grandfather|old man|\bman\b|farmer|father|\bking\b|दादा|आदमी|किसान|राजा|पिता/i, design: make('an old farmer', 'person', '#b97a4e', '#b97a4e', { size: 1.2, hair: 'none', outfit: 'kurta', extras: ['turban', 'moustache'], colors: { hair: '#e8e4dc', clothes: '#f4ead2', clothes2: '#d8432f' } }) },
  { words: /\blion|शेर(?!नी)|सिंह/i, design: make('a lion', 'animal', '#e0a040', '#f6e0b0', { size: 1.2, tail: 'tuft', extras: ['mane'], colors: { hair: '#8a4416' } }) },
  { words: /tiger|बाघ/i, design: make('a tiger', 'animal', '#ee8a2a', '#fff2dc', { size: 1.2, marks: 'stripes', tail: 'thin', extras: ['whiskers'] }) },
  { words: /elephant|हाथी/i, design: make('an elephant', 'animal', '#8f9fb5', '#b4c0d0', { size: 1.25, body: 'round', marks: 'none', ears: 'large', snout: 'trunk', tail: 'tuft' }) },
  { words: /mouse|\brat\b|चूहा|चूहे/i, design: make('a mouse', 'animal', '#a89a98', '#efe2da', { size: 0.75, body: 'slim', tail: 'thin', extras: ['whiskers'], colors: { nose: '#e88a90' } }) },
  { words: /rabbit|bunny|\bhare\b|khargosh|खरगोश/i, design: make('a rabbit', 'animal', '#ecebf0', '#f6f4f6', { size: 0.95, ears: 'long', tail: 'puff', extras: ['whiskers'], colors: { nose: '#e8808a' } }) },
  { words: /squirrel|gilahri|गिलहरी/i, design: make('a squirrel', 'animal', '#d8813c', '#f6e0c0', { size: 0.85, ears: 'pointed', tail: 'bushy', extras: ['whiskers'] }) },
  { words: /\bfox|लोमड़ी/i, design: make('a fox', 'animal', '#dd6a25', '#fff0de', { body: 'slim', ears: 'pointed', snout: 'long', tail: 'bushy' }) },
  { words: /\bcats?\b|kitten|बिल्ली/i, design: make('a cat', 'animal', '#9a9aa6', '#f4f0ee', { marks: 'stripes', ears: 'pointed', tail: 'thin', extras: ['whiskers'], colors: { eyes: '#4f9a3c', nose: '#e88a90' } }) },
  { words: /\bdogs?\b|puppy|कुत्ता|कुत्ते/i, design: make('a dog', 'animal', '#c08a50', '#f6e6cc', { ears: 'floppy', snout: 'long', tail: 'thin' }) },
  { words: /\bbears?\b|भालू/i, design: make('a bear', 'animal', '#8a5a34', '#d8b084', { size: 1.2, body: 'round', snout: 'long', tail: 'puff' }) },
  { words: /monkey|बंदर/i, design: make('a monkey', 'animal', '#8a5c3a', '#f0cda4', { size: 0.95, body: 'slim', tail: 'curly' }) },
  { words: /\bcow\b|गाय/i, design: make('a cow', 'animal', '#f2eee8', '#f4c9b8', { size: 1.15, body: 'round', marks: 'spots', ears: 'floppy', snout: 'long', tail: 'tuft', extras: ['horns'], colors: { nose: '#d88a88' } }) },
  { words: /tortoise|turtle|कछुआ|कछुए/i, design: make('a tortoise', 'animal', '#7fae5a', '#e6e2a8', { size: 0.9, body: 'round', ears: 'none', extras: ['shell'], colors: { clothes2: '#8a5c2c' } }) },
  { words: /\bdeer|हिरण|हिरन/i, design: make('a deer', 'animal', '#c0803f', '#fbe9cf', { body: 'slim', marks: 'spots', ears: 'pointed', snout: 'long', tail: 'puff', extras: ['antlers'] }) },
  { words: /\bpigs?\b|सूअर/i, design: make('a pig', 'animal', '#f2a8a8', '#f6bcbc', { body: 'round', marks: 'none', ears: 'pointed', snout: 'pig', tail: 'curly' }) },
  { words: /crow|kauwa|कौआ|कौए|कौवा|कौवे/i, design: make('a crow', 'bird', '#39405a', '#6a6f86', { colors: { nose: '#9a9cac' } }) },
  { words: /parrot|तोता|तोते/i, design: make('a parrot', 'bird', '#3fae49', '#f2d64a', { size: 0.95, colors: { nose: '#e0432f' } }) },
  { words: /\bhen\b|rooster|chicken|मुर्गी|मुर्गा/i, design: make('a hen', 'bird', '#f4ead8', '#ffffff', { extras: ['crest'], colors: { hair: '#d8322a' } }) },
  { words: /bird|sparrow|चिड़िया|पक्षी/i, design: make('a small bird', 'bird', '#4a90d8', '#fbe9cf', { size: 0.85 }) },
  { words: /./, design: make('a little boy', 'person', '#d79a6b', '#d79a6b', { size: 0.9, colors: { clothes: '#3f8fd0', clothes2: '#4a3a5a' } }) },
];
export const exampleFor = (text: string): Design => structuredClone((EXAMPLES.find((x) => x.words.test(text)) ?? EXAMPLES.at(-1)!).design);
