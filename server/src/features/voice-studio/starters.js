/** Voices the studio can make from a description, so that nobody needs a recording to begin. They belong to no real person. */
const V = (id, name, about, design) => ({ id, name, about, design });
export const STARTERS = [
  V('storyteller', 'Storyteller', 'Warm woman, for stories', 'a warm, friendly Indian woman in her thirties, clear natural storytelling voice'),
  V('narrator-man', 'Deep narrator', 'Deep calm man, for documentaries', 'an Indian man in his forties, deep, calm and confident narrator voice'),
  V('grandmother', 'Grandmother', 'Old and kind', 'an elderly Indian grandmother, kind, slow and gentle voice'),
  V('grandfather', 'Grandfather', 'Old and wise', 'an elderly Indian man, wise, slightly raspy and slow voice'),
  V('young-woman', 'Young woman', 'Bright and lively', 'a young Indian woman in her early twenties, bright and lively voice'),
  V('young-man', 'Young man', 'Clear and energetic', 'a young Indian man in his twenties, clear and energetic voice'),
  V('news', 'News reader', 'Formal and crisp', 'a professional Indian news anchor, formal, crisp and clear voice'),
  V('cartoon', 'Cartoon character', 'Small and funny', 'a small cute cartoon character with a high-pitched, playful voice'),
];
export const sampleText = (language) => (/english/i.test(language ?? '')
  ? 'Hello! Today we will hear a new story. Once upon a time, in a small village, there stood a very old tree.'
  : 'नमस्ते! आज हम एक नई कहानी सुनेंगे। एक समय की बात है, एक छोटे से गाँव में एक बहुत पुराना पेड़ था।');
