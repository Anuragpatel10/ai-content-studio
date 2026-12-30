import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const root = path.join(import.meta.dirname, '..', 'src', 'features');

test('in a feature, routes leave the data to the service, and the other files know nothing about the web', () => {
  for (const name of fs.readdirSync(root)) {
    const read = (file) => fs.readFileSync(path.join(root, name, file), 'utf8');
    assert.doesNotMatch(read('routes.js'), /models\.js|mongoose/, `${name}/routes.js uses the database`);
    for (const file of fs.readdirSync(path.join(root, name)).filter((f) => f !== 'routes.js')) {
      assert.doesNotMatch(read(file), /from 'express'|\breq\.(body|params|query|headers)\b|\bres\.(status|send|set|on)\(/, `${name}/${file} handles web requests`);
    }
  }
});
