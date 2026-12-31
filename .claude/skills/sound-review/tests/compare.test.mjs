/** node --test .claude/skills/sound-review/tests/compare.test.mjs   (needs no model and no film) */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { differences, readSrt, sound, wordsOf } from '../scripts/compare.mjs';

const diff = (a, b) => differences(wordsOf(a), wordsOf(b)).list;
test('spellings that sound the same are no difference', () => {
  for (const [a, b] of [['ज़मीन', 'जमीन'], ['चाँद', 'चांद'], ['अन्दर', 'अंदर'], ['हिन्दी', 'हिंदी'], ['गये', 'गए'], ['गयी', 'गई'], ['लिये', 'लिए'], ['ये', 'यह'], ['पानी', 'पानि'], ['कृपा', 'क्रिपा'], ['बच्चा', 'बचा']]) assert.equal(sound(a), sound(b), `${a} and ${b}`);
  assert.deepEqual(diff('थोड़े से प्यार से दोस्त मुस्कुरा उठा।', 'थोडे से प्यार से दोस्त मुस्कुराउठा'), []);
  assert.deepEqual(diff('नमस्ते भोलू! यह गेंद तुम्हारे लिए है।', 'नमस्ते, भोलु। ये गेंद तुम्हारे लिये है'), []);
});
test('numbers are compared as they are spoken', () => { assert.deepEqual(diff('उसके पास 25 आम थे', 'उसके पास पच्चीस आम थे'), []); assert.deepEqual(diff('५ बजे', 'पांच बजे'), []); });
test('a missing word, another word and more words are found', () => {
  assert.equal(diff('मिनी को घास में लाल गेंद दिखी', 'मिनी को घास में दिखी')[0].written, 'लाल गेंद');
  const [d] = diff('मिनी को घास में लाल किताब दिखी', 'मिनी को घास में लाल गेंद दिखी'); assert.equal(d.written, 'किताब'); assert.equal(d.heard, 'गेंद');
  assert.equal(diff('मिनी को गेंद दिखी', 'मिनी को गेंद दिखी और वह नाचने लगी').at(-1).first, -1);
});
test('a swallowed little word alone is not reported', () => { assert.deepEqual(diff('यह गेंद तुम्हारे लिए है', 'यह गेंद तुम्हारे लिए'), []); });
test('a letter that is easily misheard is not reported, another word is', () => { assert.deepEqual(diff('यह गेंद तुम्हारे लिए है', 'ये गेन तुम्हारे लिए है'), []); assert.deepEqual(diff('धन्यवाद, मिनी!', 'थन्यवाद मिनी'), []); assert.equal(diff('राम घर गया', 'राम वन गया')[0].written, 'घर'); });
test('subtitles are read', () => { assert.deepEqual(readSrt('1\r\n00:00:02,143 --> 00:01:04,950\r\nएक\r\nदो\r\n\r\n2\n00:00:05,000 --> 00:00:06,000\nतीन\n').map((c) => [c.start, c.end, c.text]), [[2.143, 64.95, 'एक दो'], [5, 6, 'तीन']]); });
