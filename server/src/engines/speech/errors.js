/** A failure whose message is fit to show in the studio. `again`: trying once more may help. */
export class SpeechError extends Error {
  constructor(message, { code = 'failed', again = false } = {}) { super(message); this.name = 'SpeechError'; this.code = code; this.again = again; }
}
