/** The switch for photographed surfaces on the page Library, its pictures, and what it says without internet. */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const setting = async (db) => (await db.collection('settings').findOne()).films?.surfaces;
const wait = async (what, f) => { for (let i = 0; i < 100; i++) { if (await f()) return; await new Promise((ok) => setTimeout(ok, 50)); } assert.fail(`Waited too long for: ${what}`); };
export default {
  async 'the switch is saved and stays'({ page, go, db }) {
    await go('/movies/library'); const box = page.getByRole('checkbox', { name: /Real surfaces in new 3D films/ }); assert.equal(await box.isChecked(), true);
    await box.click(); await wait('off in the database', async () => (await setting(db)) === false); await go('/movies/library'); assert.equal(await box.isChecked(), false);
    await box.click(); await wait('on in the database', async () => (await setting(db)) === true);
  },
  async 'without internet it says why, and can be tried again'({ page, go, allow, shot }) {
    allow(/502/); await go('/movies/library'); await page.getByRole('button', { name: 'Load them now' }).click();
    await page.getByText(/Poly Haven did not answer/).first().waitFor(); assert.equal(await page.getByRole('button', { name: 'Load them now' }).isEnabled(), true); await shot('surfaces-missing');
  },
  async 'loaded surfaces show their picture and where they come from'({ page, go, dir, shot }) {
    const { SURFACES } = await import('../../../../movie/src/surfaces.ts'); const jpg = fs.readFileSync(process.env.SURFACE_PICTURE || path.join(import.meta.dirname, 'grain.jpg'));
    for (const s of Object.values(SURFACES)) {
      const to = dir('library', 'surfaces', s.id); fs.mkdirSync(to, { recursive: true }); const files = {};
      for (const f of ['color.jpg', 'normal.jpg']) { fs.writeFileSync(path.join(to, f), jpg); files[f] = { md5: '', size: jpg.length, from: '' }; }
      fs.writeFileSync(path.join(to, 'about.json'), JSON.stringify({ id: s.id, name: s.id, authors: ['Some One'], url: `https://polyhaven.com/a/${s.id}`, licence: 'CC0', loadedAt: '', files }));
    }
    await go('/movies/library'); assert.equal(await page.locator('.surf-list li').count(), 5); assert.equal(await page.getByRole('button', { name: 'Load them now' }).count(), 0);
    await wait('the pictures', () => page.locator('.surf-list img').evaluateAll((l) => l.length === 5 && l.every((i) => i.naturalWidth > 0)));
    assert.equal(await page.getByRole('link', { name: 'leafy_grass' }).getAttribute('href'), 'https://polyhaven.com/a/leafy_grass'); assert.equal(await page.getByRole('link', { name: 'Poly Haven', exact: true }).count(), 1);
    await page.locator('.surfaces').scrollIntoViewIfNeeded(); await shot('surfaces-loaded');
  },
};
