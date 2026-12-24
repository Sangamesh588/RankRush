import fs from 'node:fs';
import zlib from 'node:zlib';
import { historyQuestions } from './questions/history.js';
import { geographyQuestions } from './questions/geography.js';
import { mathematicsQuestions } from './questions/mathematics.js';
import { codingQuestions } from './questions/coding.js';
import { aptitudeQuestions } from './questions/aptitude.js';
import { competitiveQuestions } from './questions/competitive.js';
import { TOPICS, EXAM_TAGS, BOTS, TITLES, AVATARS, TAUNT_EMOTES } from './meta.js';

const CORE_QUESTIONS = [
  ...historyQuestions,
  ...geographyQuestions,
  ...mathematicsQuestions,
  ...codingQuestions,
  ...aptitudeQuestions,
  ...competitiveQuestions
];

// Load compact gzipped 100k+ bank once per process (9.25 MB on disk)
const bankRaw = zlib.gunzipSync(
  fs.readFileSync(new URL('./questions/bank.json.gz', import.meta.url))
);
const bank = JSON.parse(bankRaw.toString('utf8'));
const BANK_ROWS = bank.rows;
const BANK_TOPICS = bank.topics;
const BANK_SUBTOPICS = bank.subtopics;
const BANK_EXAMS = bank.examTags;
const BANK_DIFFS = bank.difficulties;
const BANK_SOURCES = bank.sources;

export const TOTAL_QUESTIONS = CORE_QUESTIONS.length + BANK_ROWS.length;

// Precompute counts and per-topic index buckets for sub-millisecond selection
const TOPIC_COUNTS = {};
const EXAM_COUNTS = { All: TOTAL_QUESTIONS };
const CORE_BY_TOPIC = {};
const BANK_BY_TOPIC = {};

for (const t of TOPICS) {
  TOPIC_COUNTS[t.id] = 0;
  CORE_BY_TOPIC[t.id] = [];
  BANK_BY_TOPIC[t.id] = [];
}

for (const q of CORE_QUESTIONS) {
  TOPIC_COUNTS[q.topic] = (TOPIC_COUNTS[q.topic] || 0) + 1;
  EXAM_COUNTS[q.examTag] = (EXAM_COUNTS[q.examTag] || 0) + 1;
  if (CORE_BY_TOPIC[q.topic]) CORE_BY_TOPIC[q.topic].push(q);
}

for (let i = 0; i < BANK_ROWS.length; i++) {
  const r = BANK_ROWS[i];
  const topic = BANK_TOPICS[r[0]];
  const examTag = BANK_EXAMS[r[2]];
  TOPIC_COUNTS[topic] = (TOPIC_COUNTS[topic] || 0) + 1;
  EXAM_COUNTS[examTag] = (EXAM_COUNTS[examTag] || 0) + 1;
  if (BANK_BY_TOPIC[topic]) BANK_BY_TOPIC[topic].push(i);
}

function hydrateBankRow(i) {
  const r = BANK_ROWS[i];
  const topic = BANK_TOPICS[r[0]];
  const subtopic = BANK_SUBTOPICS[r[1]];
  const examTag = BANK_EXAMS[r[2]];
  const difficulty = BANK_DIFFS[r[3]];
  const src = BANK_SOURCES[r[4]];
  const options = [r[6], r[7], r[8], r[9]];
  const answer = r[10];
  const customExpl = r[11];
  const explanation = customExpl
    ? `${customExpl} (Source: ${src.label})`
    : `Correct answer: ${options[answer]}. (Source: ${src.label} — ${subtopic})`;

  return {
    id: `${src.key}-${i + 1}`,
    topic,
    subtopic,
    examTag,
    difficulty,
    question: r[5],
    options,
    answer,
    explanation
  };
}

export function* iterateAllQuestions() {
  for (const q of CORE_QUESTIONS) yield q;
  for (let i = 0; i < BANK_ROWS.length; i++) yield hydrateBankRow(i);
}

export { TOPICS, EXAM_TAGS, BOTS, TITLES, AVATARS, TAUNT_EMOTES };

function makeRng(seedStr) {
  if (!seedStr) return Math.random;
  let h = 2166136261;
  for (let i = 0; i < seedStr.length; i++) {
    h ^= seedStr.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  let a = h >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function shuffle(arr, rng = Math.random) {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

export function getTotalQuestions() {
  return TOTAL_QUESTIONS;
}

export function getTopicCounts() {
  return { ...TOPIC_COUNTS };
}

export function getExamCounts() {
  const out = { ...EXAM_COUNTS };
  out.KPSC = (out.UPSC || 0) + (out.SSC || 0);
  return out;
}

function matchesExamTag(candidateTag, wantTag) {
  if (!wantTag || wantTag === 'All') return true;
  if (wantTag === 'KPSC') return candidateTag === 'UPSC' || candidateTag === 'SSC';
  return candidateTag === wantTag;
}

// Fast partial Fisher-Yates sample of k items from an array without copying the whole array
function sampleRefs(topicIds, { examTag = 'All', difficulty = 'mixed' } = {}, limit = 60, rng = Math.random) {
  const wantExam = examTag && examTag !== 'All';
  const wantDiff = difficulty && difficulty !== 'mixed';
  const exact = [];
  const fallback = [];

  // Pull up to 3x limit random probes per topic bucket directly without scanning 105k rows
  const perTopic = Math.max(limit * 3, 60);
  const pickRandomIndices = (arr, n) => {
    const len = arr.length;
    if (len <= n) return [...arr];
    const picked = new Set();
    const out = [];
    let guard = 0;
    while (out.length < n && guard < n * 6) {
      guard++;
      const idx = Math.floor(rng() * len);
      if (!picked.has(idx)) {
        picked.add(idx);
        out.push(arr[idx]);
      }
    }
    return out;
  };

  for (const tid of topicIds) {
    const core = CORE_BY_TOPIC[tid] || [];
    const bankIdx = BANK_BY_TOPIC[tid] || [];

    // Sample core questions first
    for (const q of core) {
      const mExam = matchesExamTag(q.examTag, wantExam ? examTag : 'All');
      const mDiff = !wantDiff || q.difficulty === difficulty;
      if (mExam && mDiff) exact.push({ kind: 'core', q });
      else if (mExam || mDiff) fallback.push({ kind: 'core', q });
    }

    // If strict filter, scan indices of this topic to ensure we don't miss matches in smaller buckets
    if ((wantExam || wantDiff) && bankIdx.length < 25000) {
      for (let k = 0; k < bankIdx.length; k++) {
        const bi = bankIdx[k];
        const r = BANK_ROWS[bi];
        const mExam = matchesExamTag(BANK_EXAMS[r[2]], wantExam ? examTag : 'All');
        const mDiff = !wantDiff || BANK_DIFFS[r[3]] === difficulty;
        if (mExam && mDiff) exact.push({ kind: 'bank', i: bi });
      }
    } else {
      // Fast random sampling directly from bucket
      const probeCount = wantExam || wantDiff ? Math.min(bankIdx.length, perTopic * 8) : Math.min(bankIdx.length, perTopic);
      const chosen = pickRandomIndices(bankIdx, probeCount);
      for (const bi of chosen) {
        const r = BANK_ROWS[bi];
        const mExam = matchesExamTag(BANK_EXAMS[r[2]], wantExam ? examTag : 'All');
        const mDiff = !wantDiff || BANK_DIFFS[r[3]] === difficulty;
        if (mExam && mDiff) exact.push({ kind: 'bank', i: bi });
        else fallback.push({ kind: 'bank', i: bi });
      }
    }
  }

  const source = exact.length >= Math.min(limit, 5) ? exact : [...shuffle(exact, rng), ...shuffle(fallback, rng)];
  return shuffle(source, rng);
}

/**
 * Selects a balanced set of questions matching multi-topic, difficulty, exam, and optional deterministic seed.
 * Uses compact tuple index sampling so selection runs in ~1ms even across 105,000+ questions.
 */
export function selectQuestions({
  topics = [],
  difficulty = 'mixed',
  examTag = 'All',
  count = 10,
  seed = ''
} = {}) {
  const rng = makeRng(seed ? String(seed) : '');
  const validTopicIds = new Set(TOPICS.map(t => t.id));
  const activeTopics = Array.isArray(topics) && topics.length
    ? topics.filter(t => validTopicIds.has(t))
    : TOPICS.map(t => t.id);

  if (activeTopics.length > 1) {
    const buckets = activeTopics
      .map(id => sampleRefs([id], { examTag, difficulty }, Math.ceil(count / activeTopics.length) + 4, rng))
      .filter(b => b.length > 0);
    const chosen = [];
    let round = 0;
    while (chosen.length < count && buckets.some(b => round < b.length)) {
      for (const bucket of shuffle(buckets, rng)) {
        if (chosen.length >= count) break;
        if (round < bucket.length) chosen.push(bucket[round]);
      }
      round++;
    }
    return shuffle(chosen, rng).map(ref => (ref.kind === 'core' ? ref.q : hydrateBankRow(ref.i)));
  }

  const refs = sampleRefs(activeTopics, { examTag, difficulty }, count, rng);
  return refs.slice(0, Math.min(count, refs.length)).map(ref => (ref.kind === 'core' ? ref.q : hydrateBankRow(ref.i)));
}
