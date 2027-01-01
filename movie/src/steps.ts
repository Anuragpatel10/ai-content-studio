/**
 * The steps that make a film, and in which order: which agent does what, what waits for what, and where a person approves.
 * Every version is frozen once films were made with it (test/steps.test.ts compares it with its recorded plan). A film notes the newest version when it starts and keeps it.
 */
import type { TaskSpec } from './agents/base.ts';
import type { Script } from './contracts.ts';
import type { LibraryDoc, ProjectDoc } from './db.ts';
import { FatalError } from './errors.ts';
import type { AnimeScript } from './anime.ts';
import type { Mode, MotionScript } from './media.ts';
import { v1 } from './steps/v1.ts';
import { v2 } from './steps/v2.ts';

export interface Steps {
  version: number; /** What is different from the version before, for the creator. */ change: string;
  opening(film: Pick<ProjectDoc, 'mode' | 'library' | 'characters'>): TaskSpec[];
  /** `flat`: a film of slides, pictures and clips. Otherwise a 3D story. */
  writing(flat: boolean, mode?: Mode | null): TaskSpec[];
  /** Everything after the script. Anything not linked runs in parallel. */
  story(script: Script, kept?: LibraryDoc[]): TaskSpec[];
  slides(script: MotionScript): TaskSpec[];
  /** Since version 2. */
  anime?(script: AnimeScript): TaskSpec[];
}
/** Oldest first. Never take one away: films in the database may need it. */
export const STEPS: Steps[] = [v1, v2];
export const newestSteps = () => STEPS.at(-1)!;
/** The version of a film that has started. Films from before the numbers were made with the steps of version 1. */
export const versionOfSteps = (film: Pick<ProjectDoc, 'steps'>) => film.steps ?? 1;
export function stepsOf(film: Pick<ProjectDoc, 'steps'>): Steps {
  const n = versionOfSteps(film); const s = STEPS.find((x) => x.version === n);
  if (!s) throw new FatalError(`This film was made with version ${n} of the production steps, and this studio only knows up to version ${newestSteps().version}. Update the studio, then try again.`);
  return s;
}
