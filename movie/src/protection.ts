/** The limits for heat, disk space and battery, for films that are made outside the studio's own server (which measures them itself). */
import { settings } from '../../server/src/core/models.js';
import { holdReason, sample } from '../../server/src/core/system.js';
import { messageOf } from './errors.ts';

/** Measures now and then every five seconds. The answer is why heavy work must wait, or null. */
export async function watchComputer(say: (line: string) => void = console.log): Promise<() => string | null> {
  let why: string | null = null;
  const look = async () => {
    await sample();
    const now: string | null = holdReason((await settings())!.protection);
    if (!!now !== !!why) say(now ? `Heavy work waits: ${now}` : 'Heavy work goes on');
    why = now;
  };
  await look();
  setInterval(() => { look().catch((e) => console.error('[protection]', messageOf(e))); }, 5000).unref();
  return () => why;
}
