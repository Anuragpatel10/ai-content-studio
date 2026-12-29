// Shot lengths in frames (30 fps) and where each recording is cut, from the measured pauses in the recordings.
export const FPS = 30;
export const SCENES = [ // frames, seconds trimmed from the start of the recording, seconds where it ends
  { frames: 277, from: 0.357, to: 9.60 },
  { frames: 372, from: 0.206, to: 12.59 },
  { frames: 377, from: 0.452, to: 13.00 },
  { frames: 315, from: 0.265, to: 7.94 },
];
let f = 0;
for (const s of SCENES) { s.start = f / FPS; f += s.frames; }
export const DURATION = f / FPS;
// [scene, start, end, text]: times inside the recording
const LINES = [
  [0, 0.56, 1.76, 'घड़े में पानी था,'], [0, 2.17, 3.56, 'पर कौए की चोंच वहाँ तक'], [0, 3.68, 4.97, 'पहुँच ही नहीं रही थी!'],
  [0, 5.34, 6.38, 'तपती दोपहर थी।'], [0, 6.81, 9.25, 'कालू कौआ सुबह से पानी ढूँढ रहा था।'],
  [1, 0.41, 2.49, 'उसने गर्दन और अंदर डाली।'], [1, 2.82, 3.65, 'फिर भी नहीं!'], [1, 4.08, 5.37, 'घड़े को धक्का दिया।'],
  [1, 5.81, 7.02, 'घड़ा हिला तक नहीं!'], [1, 7.45, 8.90, 'कालू थककर बैठ गया।'], [1, 9.32, 10.51, 'तभी उसे ज़मीन पर'], [1, 10.70, 12.24, 'छोटे-छोटे कंकड़ दिखे।'],
  [2, 0.65, 3.02, 'उसने एक कंकड़ उठाया और घड़े में डाला।'], [2, 3.20, 3.56, 'टप!'], [2, 4.24, 5.67, 'पानी ज़रा-सा ऊपर आया।'],
  [2, 6.12, 7.31, 'फिर दूसरा कंकड़।'], [2, 7.87, 8.10, 'टप!'], [2, 8.52, 9.21, 'फिर तीसरा।'], [2, 9.68, 10.07, 'टप!'], [2, 10.52, 12.65, 'पानी धीरे-धीरे ऊपर चढ़ने लगा।'],
  [3, 0.47, 1.96, 'अब पानी चोंच तक आ गया।'], [3, 2.41, 4.12, 'गट, गट, गट!'], [3, 4.58, 5.73, 'जो ज़ोर से नहीं हुआ,'], [3, 5.98, 7.59, 'वो नन्हे कंकड़ों ने कर दिया।'],
];
export const CUES = LINES.map(([s, a, b, text]) => ({ start: SCENES[s].start + a - SCENES[s].from, end: SCENES[s].start + b - SCENES[s].from + 0.22, text }))
  .map((c, i, all) => ({ ...c, end: Math.min(c.end, all[i + 1]?.start ?? Infinity) }));
// Scene-local moments shared by the picture and the sound
export const PLOPS = [3.20, 7.87, 9.68].map((t) => t - 0.452);
export const RAIN = Array.from({ length: 56 }, (_, i) => 9.95 + (i / 55) * 2.1);   // the time-lapse at the end of scene 3
export const GULPS = [2.41, 3.05, 3.78].map((t) => t - 0.265);
