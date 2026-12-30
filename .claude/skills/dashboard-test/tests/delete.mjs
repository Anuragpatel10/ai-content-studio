/** Deleting a video from its page, and the files of removed films under Storage. Tests run in this order and share one studio. */
import assert from 'node:assert/strict';
import fs from 'node:fs';

const count = (db, id) => db.collection('videos').countDocuments({ _id: id });
const dialog = (page) => page.getByRole('dialog');

export default {
  async 'Keep closes the question and deletes nothing'({ page, go, made, db, shot }) {
    await go(`/videos/${made.finished._id}/script`); await page.getByRole('button', { name: 'Delete', exact: true }).click();
    await dialog(page).getByText('This cannot be undone').waitFor(); await shot('delete-question');
    await dialog(page).getByRole('button', { name: 'Keep' }).click(); await dialog(page).waitFor({ state: 'hidden' }); assert.equal(await count(db, made.finished._id), 1);
  },
  async 'unsaved changes stay when the delete fails'({ page, go, made, db, allow }) {
    allow(/^500 from DELETE/); await go(`/videos/${made.draft._id}/script`);
    const words = page.getByLabel('What is said'); await words.fill('बदली हुई पंक्ति'); await page.getByText('Not saved yet').waitFor();
    await page.route('**/api/videos/*', (r) => (r.request().method() === 'DELETE' ? r.fulfill({ status: 500, contentType: 'application/json', body: '{"error":"The disk is locked"}' }) : r.fallback()));
    await page.getByRole('button', { name: 'Delete', exact: true }).first().click(); await dialog(page).getByRole('button', { name: 'Delete video' }).click();
    await page.getByText('The disk is locked').waitFor(); assert.equal(await words.inputValue(), 'बदली हुई पंक्ति'); assert.equal(await count(db, made.draft._id), 1);
  },
  async 'a video with unsaved changes is deleted, and the list opens without another question'({ page, go, made, db, allow }) {
    allow(/^404 from GET \/api\/videos\/[0-9a-f]{24}$/); // the page asks once more for the video it shows
    await go(`/videos/${made.draft._id}/script`); await page.getByLabel('What is said').fill('एक और पंक्ति'); await page.getByText('Not saved yet').waitFor();
    await page.getByRole('button', { name: 'Delete', exact: true }).first().click(); await dialog(page).getByRole('button', { name: 'Delete video' }).click();
    await page.waitForURL('**/videos'); await page.getByText('Leave without saving?').waitFor({ state: 'hidden' }); assert.equal(await count(db, made.draft._id), 0);
  },
  async 'the Activity tab deletes too, with the finished file'({ page, go, made, db, dir, allow }) {
    allow(/^404 from GET \/api\/videos\/[0-9a-f]{24}$/); await go(`/videos/${made.finished._id}/activity`); assert.ok(fs.existsSync(dir('renders', 'lion.mp4')));
    await page.getByRole('button', { name: 'Delete', exact: true }).last().click(); await dialog(page).getByRole('button', { name: 'Delete video' }).click();
    await page.waitForURL('**/videos'); assert.equal(await count(db, made.finished._id), 0); assert.ok(!fs.existsSync(dir('renders', 'lion.mp4')));
  },
  async 'Storage lists removed films only, and deletes one'({ page, go, dir, shot }) {
    await go('/system/storage'); await page.getByText('Deleted films', { exact: true }).waitFor(); await page.getByText('Show the 2 films').click(); await shot('deleted-films');
    for (const n of ['my-notes', 'the-bear-and-the-ball']) assert.equal(await page.getByText(n, { exact: true }).count(), 0, n);
    await page.getByRole('button', { name: 'Delete the files of removed-one' }).click(); await dialog(page).getByRole('button', { name: 'Delete files' }).click(); await dialog(page).waitFor({ state: 'hidden' });
    assert.ok(!fs.existsSync(dir('projects', 'removed-one'))); assert.ok(fs.existsSync(dir('projects', 'removed-two')));
  },
  async 'Delete all files leaves films in use and other folders alone'({ page, go, dir }) {
    await go('/system/storage'); await page.getByRole('button', { name: 'Delete all files' }).click(); await dialog(page).getByRole('button', { name: 'Delete files' }).click();
    await page.getByText('No files of removed films are left').waitFor(); assert.deepEqual(fs.readdirSync(dir('projects')).sort(), ['my-notes', 'the-bear-and-the-ball']);
  },
};
