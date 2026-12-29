# Troubleshooting

| Seen | Cause and fix |
|---|---|
| Film is `paused` with "the limit is …" | a limit was reached: raise it, then resume |
| "… is chosen but cannot be used" | the named video provider is not ready or not allowed: read the reason, or set `MOVIE_VIDEO_PROVIDER=auto` |
| All shots are still pictures | no video model; this is the labelled fallback |
| "Not repaired: it would replace work you approved" | redo that task yourself and confirm |
| "all 2 repairs are used" | read the report, fix the script or design, then redo the task |
| "needs 2 to 5 items" and similar | the slide does not fit its template; table in [production-workflows](production-workflows.md) |
| Script by "rules" instead of Claude | Claude Code is not signed in, or `MOVIE_LLM=off` |
| "The media-router agent cannot do …", or an unknown agent | an old server process is still running: restart it |
| The edit has version 0 again | the film was remade and the saved edit no longer fits |
| `movie.dead` has messages | the reason is in the header `why`; the task itself is safe in MongoDB |

3D, Blender and browser problems: [troubleshooting](../../image-to-3d-video/references/troubleshooting.md). The log of a film is on its Logs tab; `MOVIE_LOG=1` prints it.
