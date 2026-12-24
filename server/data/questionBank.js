import fs from 'node:fs';
import { historyQuestions } from './questions/history.js';
import { geographyQuestions } from './questions/geography.js';
import { mathematicsQuestions } from './questions/mathematics.js';
import { codingQuestions } from './questions/coding.js';
import { aptitudeQuestions } from './questions/aptitude.js';
import { competitiveQuestions } from './questions/competitive.js';
import { TOPICS, EXAM_TAGS, BOTS, TITLES, AVATARS, TAUNT_EMOTES } from './meta.js';

const expandedQuestions = JSON.parse(
  fs.readFileSync(new URL('./questions/expanded.json', import.meta.url), 'utf8')
);

export const ALL_QUESTIONS = [
  ...historyQuestions,
  ...geographyQuestions,
  ...mathematicsQuestions,
  ...codingQuestions,
  ...aptitudeQuestions,
  ...competitiveQuestions,
  ...expandedQuestions
];

export { TOPICS, EXAM_TAGS, BOTS, TITLES, AVATARS, TAUNT_EMOTES };

export function shuffle(arr) {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

export function getTopicCounts() {
  const counts = {};
  for (const t of TOPICS) counts[t.id] = 0;
  for (const q of ALL_QUESTIONS) {
    counts[q.topic] = (counts[q.topic] || 0) + 1;
  }
  return counts;
}

export function getExamCounts() {
  const counts = { All: ALL_QUESTIONS.length };
  for (const q of ALL_QUESTIONS) {
    counts[q.examTag] = (counts[q.examTag] || 0) + 1;
  }
  return counts;
}

/**
 * Selects a balanced set of questions matching multi-topic, difficulty, and exam filters.
 * Falls back gracefully to broader examTag / difficulty only if pool is smaller than count.
 */
export function selectQuestions({
  topics = [],
  difficulty = 'mixed',
  examTag = 'All',
  count = 10
} = {}) {
  const validTopicIds = new Set(TOPICS.map(t => t.id));
  const activeTopics = Array.isArray(topics)
    ? topics.filter(t => validTopicIds.has(t))
    : [];

  let pool = activeTopics.length
    ? ALL_QUESTIONS.filter(q => activeTopics.includes(q.topic))
    : [...ALL_QUESTIONS];

  if (examTag && examTag !== 'All') {
    const examFiltered = pool.filter(q => q.examTag === examTag);
    if (examFiltered.length >= Math.min(count, 5)) {
      pool = examFiltered;
    } else if (examFiltered.length > 0) {
      // Prioritize matching examTag questions first, then top up from same topics
      const rest = pool.filter(q => q.examTag !== examTag);
      pool = [...shuffle(examFiltered), ...shuffle(rest)];
      return pool.slice(0, Math.min(count, pool.length));
    }
  }

  if (difficulty && difficulty !== 'mixed') {
    const diffFiltered = pool.filter(q => q.difficulty === difficulty);
    if (diffFiltered.length >= count) {
      pool = diffFiltered;
    } else if (diffFiltered.length > 0) {
      const rest = pool.filter(q => q.difficulty !== difficulty);
      pool = [...shuffle(diffFiltered), ...shuffle(rest)];
      return pool.slice(0, Math.min(count, pool.length));
    }
  }

  // Round-robin across selected topics for fair multi-topic representation
  if (activeTopics.length > 1) {
    const buckets = activeTopics
      .map(id => shuffle(pool.filter(q => q.topic === id)))
      .filter(b => b.length > 0);
    const chosen = [];
    let round = 0;
    while (chosen.length < count && buckets.some(b => round < b.length)) {
      for (const bucket of shuffle(buckets)) {
        if (chosen.length >= count) break;
        if (round < bucket.length) chosen.push(bucket[round]);
      }
      round++;
    }
    return shuffle(chosen);
  }

  return shuffle(pool).slice(0, Math.min(count, pool.length));
}
