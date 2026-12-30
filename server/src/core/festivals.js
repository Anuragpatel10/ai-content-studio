import { dayKey } from './lib.js';

/**
 * Real dates to plan around. `day` is month-day for dates that are the same every year;
 * `dates` lists the known years of festivals that follow the lunar calendar (New Delhi panchang).
 * Add the next year's dates here when they are published.
 */
const FESTIVALS = [
  { key: 'makar-sankranti', title: 'Makar Sankranti', topic: 'मकर संक्रांति क्यों मनाते हैं?', why: 'Kites, til-gud and harvest traditions', dates: ['2027-01-14'] },
  { key: 'republic-day', title: 'Republic Day', topic: 'गणतंत्र दिवस की कहानी', why: 'How the Constitution came into force', day: '01-26' },
  { key: 'maha-shivaratri', title: 'Maha Shivaratri', topic: 'महाशिवरात्रि की कथा', why: 'Stories of Shiva and the night of fasting', dates: ['2027-03-06'] },
  { key: 'holi', title: 'Holi', topic: 'होली क्यों मनाते हैं?', why: 'Colours, and the story of Prahlad and Holika', dates: ['2027-03-22'] },
  { key: 'ram-navami', title: 'Ram Navami', topic: 'राम जन्म की कथा', why: 'The birth of Ram', dates: ['2027-04-15'] },
  { key: 'independence-day', title: 'Independence Day', topic: 'आज़ादी की कहानी', why: 'People and moments of the freedom movement', day: '08-15' },
  { key: 'raksha-bandhan', title: 'Raksha Bandhan', topic: 'रक्षाबंधन की कहानी', why: 'Brothers, sisters and the thread of rakhi', dates: ['2027-08-17'] },
  { key: 'janmashtami', title: 'Janmashtami', topic: 'कृष्ण जन्म की कथा', why: 'The birth and childhood of Krishna', dates: ['2027-08-25'] },
  { key: 'ganesh-chaturthi', title: 'Ganesh Chaturthi', topic: 'गणेश जी की कहानी', why: 'How Ganesha got his elephant head', dates: ['2027-09-04'] },
  { key: 'navratri', title: 'Navratri begins', topic: 'नवरात्रि और माँ दुर्गा की कथा', why: 'Nine nights and the forms of Durga', dates: ['2027-09-30'] },
  { key: 'gandhi-jayanti', title: 'Gandhi Jayanti', topic: 'गांधी जी के बचपन की कहानी', why: 'Episodes from Gandhi’s life', day: '10-02' },
  { key: 'dussehra', title: 'Dussehra', topic: 'दशहरा क्यों मनाते हैं?', why: 'Ram, Ravan and the victory of good', dates: ['2027-10-09'] },
  { key: 'diwali', title: 'Diwali', topic: 'दिवाली क्यों मनाते हैं?', why: 'Diyas, homecoming and family traditions', dates: ['2027-10-29'] },
  { key: 'childrens-day', title: 'Children’s Day', topic: 'बाल दिवस की कहानी', why: 'Nehru’s birthday, and stories for children', day: '11-14' },
  { key: 'christmas', title: 'Christmas', topic: 'क्रिसमस की कहानी', why: 'The Nativity, and how India celebrates', day: '12-25' },
];

/** Dates from today up to `days` ahead, soonest first. */
export function upcoming(now = new Date(), days = 366) {
  const from = dayKey(now);
  const end = new Date(now); end.setDate(end.getDate() + days);
  const to = dayKey(end);
  const years = [now.getFullYear(), now.getFullYear() + 1];
  return FESTIVALS.flatMap(({ key, title, topic, why, day, dates }) => (dates ?? years.map((y) => `${y}-${day}`))
    .filter((d) => d >= from && d <= to)
    // Noon keeps the calendar day the same in every nearby time zone.
    .map((d) => ({ _id: `${key}-${d.slice(0, 4)}`, kind: 'date', title, topic, why, date: new Date(`${d}T12:00`), moves: !!dates, format: 'long' })))
    .sort((a, b) => a.date - b.date);
}
