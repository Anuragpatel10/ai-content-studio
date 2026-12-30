import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const root = path.join(import.meta.dirname, '..', 'src', 'features');

test('in a feature, routes leave the data to the service, and the service knows nothing about the web', () => {
  for (const name of fs.readdirSync(root)) {
    const read = (file) => fs.readFileSync(path.join(root, name, file), 'utf8');
    assert.doesNotMatch(read('routes.js'), /models\.js|mongoose/, `${name}/routes.js uses the database`);
    assert.doesNotMatch(read('service.js'), /from 'express'|\b(req|res)\./, `${name}/service.js handles web requests`);
  }
});
