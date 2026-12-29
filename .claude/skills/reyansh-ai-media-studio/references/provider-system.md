# Providers

`node scripts/studio.mjs doctor` or the Providers page shows each one with `ready`, `cost` and `verified`:
`run` = has worked on this computer, `fake-server` = only tested against a copy of its protocol, `never` = not tested.

- Settings are in `server/.env`; every variable is explained in `movie/PROVIDER_CONFIGURATION.md`. Never print or commit a key.
- `auto` only picks local or included tools. A paid one must be named by the user **and** allowed by the film's limits.
- A provider the user named is never replaced silently: if it cannot run, the task fails and says why.

## Add one

1. Read the provider's current official documentation. Do not write an API from memory.
2. Implement the interface in `providers/{image,video,model3d,voice}.ts`: `status()` that names what is missing, `estimate()`, `generate()` that honours the abort signal and reports real cost through its hook.
3. Send keys only to the configured address, and keep them out of errors.
4. Check the file that comes back (size, frames, format) before returning.
5. Test against a fake server: success, failure, wrong key, cancel, damaged file. Register it with `verified: 'fake-server'`; use `run` only after a real result.
