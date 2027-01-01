/** The Assets tab of a film that has files. The film in the list of pages has none, so a fault there would not show. */
import assert from 'node:assert/strict';

export default {
  async 'a film with a character and a script shows both'({ page, go, made, shot }) {
    const { saveArtifact } = await import('../../../../movie/src/storage.ts'); const { Project } = await import('../../../../movie/src/db.ts');
    const p = await Project.findById(made.film._id).lean(); const by = { taskId: 't', authorized: false }; const more = { provider: 'test', label: 'Made for a test' };
    await saveArtifact(p, by, { kind: 'script', name: 'script', folder: 'script', ext: 'json', data: { title: 'T', language: 'Hindi', logline: 'A bear', cast: [], places: [], scenes: [] }, ...more });
    await saveArtifact(p, by, { kind: 'character', name: 'hero', folder: 'characters', ext: 'json', data: { name: 'Hero', species: 'bear', description: 'A brown bear' }, ...more });
    await go(`/movies/${made.film._id}/assets`); await page.getByRole('heading', { name: 'Characters and places' }).waitFor(); await page.getByText('Hero').first().waitFor();
    assert.equal(await page.getByText('Save to library').count(), 0); await shot('assets-with-files');
  },
};
