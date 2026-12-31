'use strict';

/** The graphics card has room for one model at a time. Pictures and voices wait here for their turn, and the one before makes room. */
const IDLE_MS = 2 * 60_000;
let line = Promise.resolve();
let owner = null;
let idle = null;

/** `release` gives the memory of the card back. It is called when another one needs the card, or after a while without work. */
function useGraphicsCard(name, release, work) {
  const inTurn = job => {
    const mine = line.then(job);
    line = mine.catch(() => {});
    return mine;
  };
  return inTurn(async () => {
    clearTimeout(idle);
    if (owner && owner.name !== name) await owner.release();
    owner = { name, release };
    try { return await work(); } finally {
      clearTimeout(idle);
      idle = setTimeout(() => inTurn(async () => {
        const last = owner;
        owner = null;
        await last?.release();
      }).catch(() => {}), IDLE_MS);
      idle.unref();
    }
  });
}

module.exports = { useGraphicsCard };
