import {
  iterateAllQuestions,
  getTotalQuestions,
  TOPICS,
  getTopicCounts,
  getExamCounts
} from './data/questionBank.js';

const ids = new Set();
const seenQ = new Set();
const answerDist = [0, 0, 0, 0];
const validTopics = new Set(TOPICS.map(t => t.id));
let errors = 0;
let checked = 0;

for (const q of iterateAllQuestions()) {
  checked++;
  if (!q.id || ids.has(q.id)) {
    if (errors < 20) console.error('Duplicate/missing id:', q.id);
    errors++;
  }
  ids.add(q.id);

  const normQ = String(q.question || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  if (!normQ || seenQ.has(normQ)) {
    if (errors < 20) console.error('Duplicate/empty question:', q.id, q.question);
    errors++;
  }
  seenQ.add(normQ);

  if (!validTopics.has(q.topic)) {
    if (errors < 20) console.error('Invalid topic:', q.id, q.topic);
    errors++;
  }
  if (!Array.isArray(q.options) || q.options.length !== 4) {
    if (errors < 20) console.error('Expected 4 options:', q.id);
    errors++;
  } else if (new Set(q.options.map(o => String(o || '').trim().toLowerCase())).size !== 4) {
    if (errors < 20) console.error('Duplicate/empty options:', q.id);
    errors++;
  }
  if (typeof q.answer !== 'number' || q.answer < 0 || q.answer > 3) {
    if (errors < 20) console.error('Invalid answer index:', q.id, q.answer);
    errors++;
  } else {
    answerDist[q.answer]++;
  }
  if (!q.question?.trim() || !q.explanation?.trim()) {
    if (errors < 20) console.error('Missing question/explanation:', q.id);
    errors++;
  }
  if (/[\uFFFD\u0080-\u009F]/.test(q.question + ' ' + (q.options || []).join(' '))) {
    if (errors < 20) console.error('Encoding glitch:', q.id);
    errors++;
  }
}

console.log(`Verified ${checked.toLocaleString()} / ${getTotalQuestions().toLocaleString()} questions.`);
console.log('By topic:', getTopicCounts());
console.log('By examTag:', getExamCounts());
console.log('Answer distribution [A,B,C,D]:', answerDist);
console.log(`Errors: ${errors}`);
if (errors > 0 || checked !== getTotalQuestions()) process.exit(1);
