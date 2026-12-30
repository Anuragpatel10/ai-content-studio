/**
 * How a line is delivered: the same words for every speech model. An adapter translates them into what its model understands.
 * `say` is the instruction for models that take one in plain English, for a low, a medium and a high intensity.
 */
const E = (id, name, tone, low, mid, high) => ({ id, name, tone, say: [low, mid, high] });
export const EMOTIONS = [
  E('neutral', 'Neutral', 'sky', '', '', ''),
  E('happy', 'Happy', 'amber', 'slightly cheerful tone', 'happy, cheerful tone with a smile', 'very happy, joyful, beaming'),
  E('sad', 'Sad', 'blue', 'a little sad, soft', 'sad, sorrowful, slow', 'deeply sad, heartbroken, voice trembling'),
  E('angry', 'Angry', 'red', 'annoyed, firm tone', 'angry, harsh tone', 'furious, shouting with rage'),
  E('excited', 'Excited', 'orange', 'lively, interested', 'excited, energetic, fast', 'extremely excited, thrilled, very energetic'),
  E('fearful', 'Fearful', 'indigo', 'uneasy, nervous', 'scared, trembling voice', 'terrified, panicked, breathless'),
  E('curious', 'Curious', 'teal', 'mildly curious', 'curious, wondering tone', 'very curious, fascinated'),
  E('surprised', 'Surprised', 'pink', 'mildly surprised', 'surprised, astonished', 'shocked, amazed, gasping'),
  E('romantic', 'Romantic', 'pink', 'warm, affectionate', 'romantic, tender, intimate', 'deeply in love, passionate, soft'),
  E('serious', 'Serious', 'sky', 'composed, matter-of-fact', 'serious, grave tone', 'very serious, solemn, weighty'),
  E('calm', 'Calm', 'teal', 'relaxed', 'calm, soothing, unhurried', 'very calm, peaceful, meditative'),
  E('confident', 'Confident', 'green', 'assured', 'confident, strong, clear', 'very confident, commanding'),
  E('emotional', 'Emotional', 'violet', 'touched', 'emotional, heartfelt', 'overwhelmed with emotion, voice breaking'),
  E('dramatic', 'Dramatic', 'red', 'slightly dramatic', 'dramatic, expressive', 'intensely dramatic, theatrical'),
  E('sarcastic', 'Sarcastic', 'lime', 'dry tone', 'sarcastic, mocking tone', 'heavily sarcastic, scornful'),
  E('inspirational', 'Inspirational', 'amber', 'encouraging', 'inspiring, uplifting', 'powerfully inspiring, rousing speech'),
  E('mysterious', 'Mysterious', 'violet', 'slightly secretive', 'mysterious, low voice, slow', 'very mysterious, hushed, eerie'),
  E('suspenseful', 'Suspenseful', 'indigo', 'a hint of tension', 'suspenseful, tense, slow', 'extremely tense, breathless suspense'),
  E('playful', 'Playful', 'lime', 'light-hearted', 'playful, teasing', 'very playful, mischievous, bouncy'),
  E('gentle', 'Gentle', 'green', 'soft', 'gentle, kind, soft voice', 'very gentle, tender, almost a whisper'),
];

/** `loose`: the model was not made for this and may only hint at it. */
const S = (id, name, say, extra = {}) => ({ id, name, say, ...extra });
export const STYLES = [
  S('normal', 'Normal', ''),
  S('storytelling', 'Storytelling', 'storytelling narration, expressive'),
  S('cinematic', 'Cinematic', 'cinematic movie trailer narration, deep and dramatic'),
  S('documentary', 'Documentary', 'documentary narration, measured and clear'),
  S('news', 'News', 'news anchor, formal and crisp'),
  S('educational', 'Educational', 'teacher explaining, clear and friendly'),
  S('children', 'Children’s story', 'telling a story to small children, warm and animated'),
  S('whisper', 'Whisper', 'whispering, very quiet breathy voice', { loose: true }),
  S('shout', 'Shout', 'shouting loudly', { loose: true }),
  S('cry', 'Crying', 'crying, sobbing while speaking', { loose: true }),
  S('laugh', 'Laughing', 'laughing while speaking', { loose: true, tag: '[laughing]' }),
  S('singing', 'Singing-like', 'melodic, sing-song voice', { loose: true }),
  S('slow', 'Slow and dramatic', 'speaking slowly with dramatic pauses', { speed: 0.9 }),
  S('fast', 'Fast and energetic', 'speaking fast, energetic', { speed: 1.1 }),
];
export const emotionOf = (id) => EMOTIONS.find((e) => e.id === id) ?? EMOTIONS[0];
export const styleOf = (id) => STYLES.find((s) => s.id === id) ?? STYLES[0];
export const EMOTION_IDS = EMOTIONS.map((e) => e.id);
export const STYLE_IDS = STYLES.map((s) => s.id);

/** Plain sentences for a model that follows instructions. Short ones work best, so it says only what differs from neutral. */
export function instruction({ emotion, intensity = 50, style, energy = 50, accent, instructions } = {}) {
  const level = intensity < 34 ? 0 : intensity < 67 ? 1 : 2;
  const parts = [emotionOf(emotion).say[level], styleOf(style).say, energy >= 70 ? 'high energy' : energy <= 30 ? 'low energy' : '', accent, instructions];
  // Brackets would end the instruction early, and the rest would be read aloud.
  return parts.map((p) => String(p ?? '').replace(/[()[\]（）]/g, ' ').replace(/\s+/g, ' ').trim()).filter(Boolean).join(', ').slice(0, 300);
}
/** What is said in the sample of a mood. It is English, because a saved voice follows instructions there. The words fit the feeling, which helps. */
const MOOD_WORDS = {
  happy: 'Oh wow, this is wonderful! I am so happy today!', excited: 'Come quickly, look at this! This is amazing!', playful: 'Catch me if you can! You will never catch me!', surprised: 'Oh! What is this? I cannot believe it!',
  sad: 'He is gone forever... and now I am all alone.', emotional: 'You did all of this for me... I will never forget it.',
  angry: 'Enough! Get out of here, right now! I have had enough!', sarcastic: 'Oh yes, of course, you know everything, how very clever.', dramatic: 'And then, suddenly, everything changed!',
  fearful: 'Somebody is there... I am so scared, please help me!', suspenseful: 'Walk slowly... somebody is right behind us.', mysterious: 'This old house has a secret that nobody knows.',
};
export const moodWords = (emotion) => MOOD_WORDS[emotion] ?? 'Today we will finish this work together, so listen carefully.';
const HINDI_MOODS = {
  happy: 'अरे वाह, आज तो मज़ा आ गया! मैं बहुत खुश हूँ!', excited: 'जल्दी आओ, देखो तो सही! यह तो कमाल हो गया!', playful: 'पकड़ो मुझे, पकड़ो! तुम मुझे नहीं पकड़ सकते!', surprised: 'अरे! यह क्या हो गया? मुझे यकीन नहीं हो रहा!',
  sad: 'वह हमेशा के लिए चला गया, और अब कोई नहीं है।', emotional: 'आपने मेरे लिए इतना सब किया, मैं यह कभी भूल नहीं सकता।',
  angry: 'बस, बहुत हो गया! चले जाओ यहाँ से, अभी इसी वक्त!', sarcastic: 'हाँ हाँ, तुम तो बहुत बड़े विद्वान हो, सब जानते हो।', dramatic: 'और तभी, अचानक, सब कुछ बदल गया!',
  fearful: 'वहाँ कोई है! मुझे बहुत डर लग रहा है, मुझे बचाओ!', suspenseful: 'धीरे चलो, कोई हमारे पीछे आ रहा है।', mysterious: 'इस हवेली में एक राज़ छुपा है, जो कोई नहीं जानता।',
};
/** For a sample in another voice. Hindi for English lines too: a sample in the same language took over the voice completely there. */
export const hindiMoodWords = (emotion) => HINDI_MOODS[emotion] ?? 'आज हम सब मिलकर यह काम पूरा करेंगे, ध्यान से सुनो।';
/** Speed is exact: it is applied to the finished sound, together with the pace that belongs to the style. */
export const speedOf = ({ speed = 1, style } = {}) => Math.min(1.6, Math.max(0.6, speed * (styleOf(style).speed ?? 1)));
