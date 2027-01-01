/** The film page: the order of its tabs, and a film that stopped at a limit can be given more without another page. */
import assert from 'node:assert/strict';

export default {
  async 'a film that reached a limit gets more from the message'({ page, go, made, shot }) {
    const { Project } = await import('../../../../movie/src/db.ts'); const _id = made.film._id;
    await Project.updateOne({ _id }, { status: 'paused', error: 'The limit of 60 AI calls is reached', limits: { usd: 0, credits: 0, calls: 60, minutes: 240, repairs: 2 } });
    await go(`/movies/${_id}/overview`); await page.getByText('Production paused').waitFor();
    const tabs = (await page.locator('a[href^="/movies/' + _id + '/"]').allInnerTexts()).map((x) => x.trim()); const at = (x) => tabs.indexOf(x);
    assert.ok(at('Assets') > 0 && at('Assets') < at('Tasks') && at('Tasks') < at('Video') && at('Video') < at('Editor'), tabs.join(', '));
    for (const gone of ['Kind and limits', 'Approvals', 'Repairs']) assert.equal(await page.getByRole('heading', { name: gone, exact: true }).count(), 0, gone);
    await shot('film-paused');
    await page.getByRole('button', { name: 'Change limits' }).click(); await page.getByLabel('AI calls').fill('90'); await page.getByRole('button', { name: 'Save limits' }).click();
    await page.getByText('Limits changed').waitFor(); assert.equal((await Project.findById(_id).lean()).limits.calls, 90);
  },
};
