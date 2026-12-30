---
name: dashboard-test
description: "Tries this repository's dashboard in a real browser, on a separate studio with an empty temporary database and folders, so that the user's videos and films are never touched. Opens every page on a large and a small screen and reports errors, failed requests, overflow and broken text, and runs tests that click, fill in and delete. Use it after a change in client/ or in a route the dashboard uses, before saying that a button or page works, or when the user asks to test, click through, check or screenshot the dashboard, or says that a page is broken or looks wrong."
---

# Dashboard test

A build and the server tests do not show whether a button works. This does. From the repository folder:

```bash
T=.claude/skills/dashboard-test
node $T/scripts/dashboard.mjs pages                       # every page, large and small screen, about 10 seconds
node $T/scripts/dashboard.mjs pages --only /system        # the pages that begin with this
node $T/scripts/dashboard.mjs run $T/tests/delete.mjs     # a test that clicks
```

`--out DIR` says where the pictures go. Exit code 0: all right; 1: something is broken; 2: it could not run.

## Never test on the user's own studio

The studio on ports 4000 and 5173 holds real videos. Do not open it with a browser that clicks, and do not stop or restart it. The script builds the current code, and starts its own server on a free port with a temporary database, temporary folders, no AI and no YouTube. It deletes them at the end. Nothing is produced: it shows pages for drafts and finished work, but no job ever runs.

## After a change

1. Run `pages`. Fix what it reports, or say why it is no fault.
2. Look at the pictures of the pages you changed, both sizes, with Read. The script finds errors, not ugliness: look for text that is cut off, things that overlap, and an unclear order.
3. If you changed what happens on a click, write or extend a test in `tests/`, and run it.
4. See the test fail once, for example with a wrong expectation. A test that cannot fail proves nothing.

## Write a test

A file exports named tests. They run in order and share one studio, so an earlier one can delete what a later one needs. See [delete.mjs](tests/delete.mjs).

```js
import assert from 'node:assert/strict';
export default {
  async 'the button does what it says'({ page, go, made, db, dir, shot, allow }) {
    await go(`/videos/${made.finished._id}/script`);
    await page.getByRole('button', { name: 'Delete', exact: true }).click();
    assert.equal(await db.collection('videos').countDocuments(), 3);
  },
};
```

- `made` holds the made-up records: `channel`, `finished`, `draft`, `failed` (videos), `character`, `film`. Add more in `fill` in the script.
- `dir('projects', …)` is a path in the temporary folders, `db` the temporary database, `shot('name')` saves a picture.
- Check the result in the database or on the disk, not only the message on the screen.
- Find things as a person does: by role, label and text. Wait for what should appear, never for a fixed time.
- Every error in the page and every refused request fails the test. `allow(/^500 from DELETE/)` permits one that the test causes on purpose.
- To see how the page handles a failure, answer a request yourself with `page.route`.

A new page belongs in the list in `pages()`. The script says when `main.jsx` has a first part of an address that the list lacks; a new tab under a known page you must add yourself.

## Report

Say what you opened and clicked, what failed, and what you did not test. Not covered: real production, sound and video playing, uploads to YouTube, other browsers than Chromium, and screen readers.

If the browser does not start: `npx playwright-core install chromium-headless-shell`, or see `docs/INSTALLATION.md`.
