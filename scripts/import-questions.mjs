import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { historyQuestions } from '../server/data/questions/history.js';
import { geographyQuestions } from '../server/data/questions/geography.js';
import { mathematicsQuestions } from '../server/data/questions/mathematics.js';
import { codingQuestions } from '../server/data/questions/coding.js';
import { aptitudeQuestions } from '../server/data/questions/aptitude.js';
import { competitiveQuestions } from '../server/data/questions/competitive.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const OUT_FILE = path.join(__dirname, '..', 'server', 'data', 'questions', 'expanded.json');
const SOURCES_FILE = path.join(__dirname, '..', 'server', 'data', 'questions', 'SOURCES.md');

const EXISTING = [
  ...historyQuestions,
  ...geographyQuestions,
  ...mathematicsQuestions,
  ...codingQuestions,
  ...aptitudeQuestions,
  ...competitiveQuestions
];

const seenQuestions = new Set();
const normalize = (s) =>
  String(s || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

for (const q of EXISTING) {
  seenQuestions.add(normalize(q.question));
}

const BAD_QUESTION_RE =
  /this question refers|the passage|following excerpt|table below|figure \d|diagram|graph below|shown above|shown below|map below|picture below|image below|\[asy\]|\\frac|\\sqrt|\\begin\{|\\sum|\\int|\\lim|\\mathbb|https?:\/\/|<img|<table|according to the text|read the following|statement 1|statement i\b|in the poem above|line \d+ of/i;

const BAD_OPTION_RE =
  /^(all of the above|none of the above|all of these|none of these|both a and b|both b and c|a and b|b and c|neither a nor b|cannot be determined)$/i;

const CS_KEYWORD_RE =
  /\b(computer|computers|computing|software|hardware|programming|program|programmer|python|java|javascript|pascal|cobol|fortran|basic|c\+\+|html|css|xml|json|sql|database|algorithm|binary|hexadecimal|octal|cpu|ram|rom|bios|motherboard|microprocessor|operating system|linux|unix|windows|macos|ms-dos|dos|internet|web browser|browser|http|https|ftp|tcp|udp|ip address|dns|byte|bytes|kilobyte|megabyte|gigabyte|terabyte|bit|bits|compiler|interpreter|encryption|firewall|malware|trojan|virus|phishing|hacker|network|router|modem|ethernet|wifi|server|ascii|unicode|transistor|boolean|logic gate)\b/i;

function decodeText(s) {
  return String(s || '')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#039;|&#39;|&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&nbsp;/g, ' ')
    .replace(/&rsquo;|&lsquo;/g, "'")
    .replace(/&rdquo;|&ldquo;/g, '"')
    .replace(/&ndash;|&mdash;/g, '-')
    .replace(/\r/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function titleCase(slug) {
  return slug
    .replace(/[_-]+/g, ' ')
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

function deterministicShuffle(options, answerIdx, seedStr) {
  let hash = 2166136261;
  for (let i = 0; i < seedStr.length; i++) {
    hash ^= seedStr.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const items = options.map((text, idx) => ({ text, correct: idx === answerIdx }));
  for (let i = items.length - 1; i > 0; i--) {
    hash ^= i * 2654435761;
    hash = Math.imul(hash, 1597334677);
    const j = Math.abs(hash) % (i + 1);
    [items[i], items[j]] = [items[j], items[i]];
  }
  return {
    options: items.map((x) => x.text),
    answer: items.findIndex((x) => x.correct)
  };
}

function isCleanCandidate(question, options, answerIdx) {
  if (!question || question.length < 15 || question.length > 300) return false;
  if (/[\uFFFD\u0080-\u009F]|&[a-z]+;|&#\d+;/.test(question)) return false;
  if (BAD_QUESTION_RE.test(question)) return false;
  if (!Array.isArray(options) || options.length !== 4) return false;
  if (typeof answerIdx !== 'number' || answerIdx < 0 || answerIdx > 3) return false;
  const optSet = new Set();
  for (const o of options) {
    if (!o || o.length > 160) return false;
    if (/[\uFFFD\u0080-\u009F]|&[a-z]+;|&#\d+;/.test(o)) return false;
    if (BAD_OPTION_RE.test(o)) return false;
    if (/\\frac|\\sqrt|\\begin\{|\\mathbb|\[asy\]/.test(o)) return false;
    const key = o.toLowerCase();
    if (optSet.has(key)) return false;
    optSet.add(key);
  }
  const normQ = normalize(question);
  if (!normQ || seenQuestions.has(normQ)) return false;
  return true;
}

const results = [];
const countsByTopic = {
  history: 0,
  geography: 0,
  mathematics: 0,
  coding: 0,
  aptitude: 0,
  competitive: 0
};
const countsBySource = {
  mmlu: 0,
  ai2_arc: 0,
  opentdb_qa: 0
};

const TOPIC_CAPS = {
  history: 2200,
  geography: 1700,
  mathematics: 1600,
  coding: 1200,
  aptitude: 1600,
  competitive: 3200
};

function addQuestion({ topic, subtopic, examTag, difficulty, question, options, answer, explanation, sourceKey }) {
  if (countsByTopic[topic] >= TOPIC_CAPS[topic]) return false;
  const cleanQ = decodeText(question);
  const cleanOpts = options.map(decodeText);
  if (!isCleanCandidate(cleanQ, cleanOpts, answer)) return false;

  const normQ = normalize(cleanQ);
  seenQuestions.add(normQ);

  const id = `${sourceKey}-${results.length + 1}`;
  results.push({
    id,
    topic,
    subtopic,
    examTag,
    difficulty,
    question: cleanQ,
    options: cleanOpts,
    answer,
    explanation: decodeText(explanation)
  });
  countsByTopic[topic]++;
  countsBySource[sourceKey]++;
  return true;
}

async function fetchJsonWithRetry(url, retries = 3) {
  for (let attempt = 1; attempt <= retries; attempt++) {
    try {
      const res = await fetch(url, { headers: { 'User-Agent': 'RankRush-Question-Importer/1.0' } });
      if (res.status === 429) {
        await new Promise((r) => setTimeout(r, 1500 * attempt));
        continue;
      }
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return await res.json();
    } catch (err) {
      if (attempt === retries) throw err;
      await new Promise((r) => setTimeout(r, 600 * attempt));
    }
  }
}

async function fetchHfRows(dataset, config, split, maxRows = 1000) {
  const rows = [];
  const pageSize = 100;
  for (let offset = 0; offset < maxRows; offset += pageSize) {
    const length = Math.min(pageSize, maxRows - offset);
    const url =
      `https://datasets-server.huggingface.co/rows?dataset=${encodeURIComponent(dataset)}` +
      `&config=${encodeURIComponent(config)}&split=${encodeURIComponent(split)}` +
      `&offset=${offset}&length=${length}`;
    let data;
    try {
      data = await fetchJsonWithRetry(url);
    } catch (err) {
      console.warn(`  [warn] ${dataset}/${config}/${split}@${offset}: ${err.message}`);
      break;
    }
    const batch = data?.rows || [];
    if (!batch.length) break;
    for (const item of batch) rows.push(item.row);
    if (batch.length < length) break;
  }
  return rows;
}

// ---------------- 1. MMLU (MIT License) ----------------
const MMLU_CONFIGS = [
  // History
  { config: 'high_school_world_history', topic: 'history', subtopic: 'World History', examTag: 'UPSC', difficulty: 'medium' },
  { config: 'high_school_european_history', topic: 'history', subtopic: 'European History', examTag: 'UPSC', difficulty: 'medium' },
  { config: 'high_school_us_history', topic: 'history', subtopic: 'Modern History', examTag: 'SSC', difficulty: 'medium' },
  { config: 'prehistory', topic: 'history', subtopic: 'Ancient History', examTag: 'UPSC', difficulty: 'hard' },
  // Geography
  { config: 'high_school_geography', topic: 'geography', subtopic: 'World Geography', examTag: 'UPSC', difficulty: 'medium' },
  { config: 'global_facts', topic: 'geography', subtopic: 'Global Facts', examTag: 'SSC', difficulty: 'medium' },
  // Mathematics
  { config: 'elementary_mathematics', topic: 'mathematics', subtopic: 'Arithmetic', examTag: 'SSC', difficulty: 'easy' },
  { config: 'high_school_mathematics', topic: 'mathematics', subtopic: 'Algebra & Calculus', examTag: 'JEE', difficulty: 'medium' },
  { config: 'college_mathematics', topic: 'mathematics', subtopic: 'Higher Math', examTag: 'GATE', difficulty: 'hard' },
  { config: 'abstract_algebra', topic: 'mathematics', subtopic: 'Abstract Algebra', examTag: 'GATE', difficulty: 'hard' },
  { config: 'high_school_statistics', topic: 'mathematics', subtopic: 'Statistics & Probability', examTag: 'GRE', difficulty: 'medium' },
  { config: 'econometrics', topic: 'mathematics', subtopic: 'Econometrics', examTag: 'GRE', difficulty: 'hard' },
  // Coding & CS
  { config: 'high_school_computer_science', topic: 'coding', subtopic: 'Computer Science', examTag: 'Placement', difficulty: 'easy' },
  { config: 'college_computer_science', topic: 'coding', subtopic: 'CS Fundamentals', examTag: 'GATE', difficulty: 'hard' },
  { config: 'computer_security', topic: 'coding', subtopic: 'Cybersecurity', examTag: 'GATE', difficulty: 'medium' },
  { config: 'machine_learning', topic: 'coding', subtopic: 'Machine Learning', examTag: 'GATE', difficulty: 'hard' },
  { config: 'electrical_engineering', topic: 'coding', subtopic: 'Digital & Systems', examTag: 'GATE', difficulty: 'hard' },
  // Aptitude & Reasoning
  { config: 'formal_logic', topic: 'aptitude', subtopic: 'Formal Logic', examTag: 'GRE', difficulty: 'hard' },
  { config: 'logical_fallacies', topic: 'aptitude', subtopic: 'Logical Reasoning', examTag: 'GRE', difficulty: 'medium' },
  { config: 'philosophy', topic: 'aptitude', subtopic: 'Critical Reasoning', examTag: 'GRE', difficulty: 'medium' },
  { config: 'high_school_psychology', topic: 'aptitude', subtopic: 'Behavioral Reasoning', examTag: 'GRE', difficulty: 'easy' },
  { config: 'professional_psychology', topic: 'aptitude', subtopic: 'Cognitive Reasoning', examTag: 'GRE', difficulty: 'hard' },
  // Polity, Science, Economics & GK
  { config: 'high_school_government_and_politics', topic: 'competitive', subtopic: 'Polity & Governance', examTag: 'UPSC', difficulty: 'medium' },
  { config: 'international_law', topic: 'competitive', subtopic: 'International Law', examTag: 'UPSC', difficulty: 'hard' },
  { config: 'jurisprudence', topic: 'competitive', subtopic: 'Law & Polity', examTag: 'UPSC', difficulty: 'hard' },
  { config: 'high_school_macroeconomics', topic: 'competitive', subtopic: 'Macroeconomics', examTag: 'UPSC', difficulty: 'medium' },
  { config: 'high_school_microeconomics', topic: 'competitive', subtopic: 'Microeconomics', examTag: 'SSC', difficulty: 'medium' },
  { config: 'high_school_physics', topic: 'competitive', subtopic: 'Physics', examTag: 'JEE', difficulty: 'medium' },
  { config: 'college_physics', topic: 'competitive', subtopic: 'Physics', examTag: 'JEE', difficulty: 'hard' },
  { config: 'conceptual_physics', topic: 'competitive', subtopic: 'Physics', examTag: 'SSC', difficulty: 'easy' },
  { config: 'high_school_chemistry', topic: 'competitive', subtopic: 'Chemistry', examTag: 'JEE', difficulty: 'medium' },
  { config: 'college_chemistry', topic: 'competitive', subtopic: 'Chemistry', examTag: 'JEE', difficulty: 'hard' },
  { config: 'high_school_biology', topic: 'competitive', subtopic: 'Biology', examTag: 'SSC', difficulty: 'medium' },
  { config: 'college_biology', topic: 'competitive', subtopic: 'Biology', examTag: 'UPSC', difficulty: 'hard' },
  { config: 'astronomy', topic: 'competitive', subtopic: 'Space & Science', examTag: 'UPSC', difficulty: 'medium' },
  { config: 'anatomy', topic: 'competitive', subtopic: 'Biology', examTag: 'SSC', difficulty: 'medium' },
  { config: 'nutrition', topic: 'competitive', subtopic: 'Biology', examTag: 'SSC', difficulty: 'easy' },
  { config: 'world_religions', topic: 'competitive', subtopic: 'Culture & GK', examTag: 'UPSC', difficulty: 'easy' },
  { config: 'sociology', topic: 'competitive', subtopic: 'Society & GK', examTag: 'UPSC', difficulty: 'medium' },
  { config: 'security_studies', topic: 'competitive', subtopic: 'International Relations', examTag: 'UPSC', difficulty: 'hard' },
  { config: 'us_foreign_policy', topic: 'competitive', subtopic: 'International Relations', examTag: 'UPSC', difficulty: 'medium' },
  { config: 'business_ethics', topic: 'competitive', subtopic: 'Ethics & Banking', examTag: 'Banking', difficulty: 'medium' },
  { config: 'management', topic: 'competitive', subtopic: 'Business & Banking', examTag: 'Banking', difficulty: 'easy' },
  { config: 'marketing', topic: 'competitive', subtopic: 'Business & Banking', examTag: 'Banking', difficulty: 'medium' },
  { config: 'professional_accounting', topic: 'competitive', subtopic: 'Accounting & Finance', examTag: 'Banking', difficulty: 'hard' },
  { config: 'miscellaneous', topic: 'competitive', subtopic: 'General Knowledge', examTag: 'SSC', difficulty: 'easy' }
];

console.log('1/3 Fetching MMLU (MIT License)...');
const mmluTasks = [];
const CONCURRENCY = 6;
let idx = 0;

async function runMmluWorker() {
  while (idx < MMLU_CONFIGS.length) {
    const cfg = MMLU_CONFIGS[idx++];
    const splits = cfg.topic === 'coding' || cfg.topic === 'mathematics' || cfg.topic === 'geography'
      ? ['test', 'validation']
      : ['test'];
    let added = 0;
    for (const split of splits) {
      const rows = await fetchHfRows('cais/mmlu', cfg.config, split, 800);
      for (const r of rows) {
        if (!Array.isArray(r.choices) || r.choices.length !== 4) continue;
        const ok = addQuestion({
          topic: cfg.topic,
          subtopic: cfg.subtopic,
          examTag: cfg.examTag,
          difficulty: cfg.difficulty,
          question: r.question,
          options: r.choices,
          answer: Number(r.answer),
          explanation: `Correct answer: ${decodeText(r.choices[r.answer])}. (Source: MMLU — ${titleCase(cfg.config)}, MIT License)`,
          sourceKey: 'mmlu'
        });
        if (ok) added++;
      }
    }
    console.log(`  MMLU ${cfg.config}: +${added}`);
  }
}

for (let i = 0; i < CONCURRENCY; i++) mmluTasks.push(runMmluWorker());
await Promise.all(mmluTasks);
console.log('After MMLU:', countsByTopic, 'total new:', results.length);

// ---------------- 2. OpenTriviaQA (CC-BY-SA-4.0) ----------------
console.log('\n2/3 Fetching OpenTriviaQA (CC-BY-SA-4.0)...');

function parseOpenTriviaQA(text) {
  const blocks = text.split(/\r?\n(?=#Q\s)/);
  const items = [];
  for (const rawBlock of blocks) {
    const lines = rawBlock.split(/\r?\n/);
    if (!lines.length || !lines[0].startsWith('#Q ')) continue;
    let qLines = [lines[0].slice(3).trim()];
    let answerText = null;
    const opts = [];
    let state = 'q';
    for (let i = 1; i < lines.length; i++) {
      const line = lines[i];
      if (line.startsWith('^ ')) {
        answerText = line.slice(2).trim();
        state = 'a';
      } else if (/^[A-D]\s+/.test(line)) {
        opts.push(line.slice(2).trim());
        state = 'o';
      } else if (state === 'q' && line.trim()) {
        qLines.push(line.trim());
      } else if (state === 'o' && opts.length > 0 && line.trim() && !line.startsWith('#')) {
        // Skip multiline options to avoid noisy formatting
        opts.length = 0;
        break;
      }
    }
    if (opts.length !== 4 || !answerText) continue;
    const ansIdx = opts.findIndex((o) => o.toLowerCase() === answerText.toLowerCase());
    if (ansIdx === -1) continue;
    items.push({
      question: qLines.join(' ').trim(),
      options: opts,
      answer: ansIdx
    });
  }
  return items;
}

const OTQA_CATEGORIES = [
  { file: 'history', topic: 'history', subtopic: 'World History', examTag: 'SSC', difficulty: 'medium' },
  { file: 'geography', topic: 'geography', subtopic: 'World Geography', examTag: 'SSC', difficulty: 'easy' },
  { file: 'brain-teasers', topic: 'aptitude', subtopic: 'Puzzles & Logic', examTag: 'Placement', difficulty: 'medium' },
  { file: 'science-technology', topic: 'competitive', subtopic: 'Science & Tech', examTag: 'SSC', difficulty: 'medium', routeCs: true },
  { file: 'world', topic: 'geography', subtopic: 'World GK', examTag: 'UPSC', difficulty: 'medium' },
  { file: 'general', topic: 'competitive', subtopic: 'General Knowledge', examTag: 'SSC', difficulty: 'easy', routeCs: true },
  { file: 'humanities', topic: 'history', subtopic: 'Humanities & Culture', examTag: 'UPSC', difficulty: 'medium' }
];

for (const cat of OTQA_CATEGORIES) {
  const url = `https://raw.githubusercontent.com/uberspot/OpenTriviaQA/master/categories/${cat.file}`;
  const res = await fetch(url, { headers: { 'User-Agent': 'RankRush-Question-Importer/1.0' } });
  if (!res.ok) {
    console.warn(`  [warn] OpenTriviaQA ${cat.file}: HTTP ${res.status}`);
    continue;
  }
  const text = await res.text();
  const parsed = parseOpenTriviaQA(text);
  let added = 0;
  for (const item of parsed) {
    let targetTopic = cat.topic;
    let targetSubtopic = cat.subtopic;
    let targetExam = cat.examTag;
    if (cat.routeCs && CS_KEYWORD_RE.test(item.question)) {
      targetTopic = 'coding';
      targetSubtopic = 'Computing & Tech';
      targetExam = 'Placement';
    }
    const { options, answer } = deterministicShuffle(item.options, item.answer, item.question);
    const ok = addQuestion({
      topic: targetTopic,
      subtopic: targetSubtopic,
      examTag: targetExam,
      difficulty: cat.difficulty,
      question: item.question,
      options,
      answer,
      explanation: `Correct answer: ${decodeText(options[answer])}. (Source: OpenTriviaQA — ${titleCase(cat.file)}, CC BY-SA 4.0)`,
      sourceKey: 'opentdb_qa'
    });
    if (ok) added++;
  }
  console.log(`  OpenTriviaQA ${cat.file}: parsed ${parsed.length}, +${added}`);
}
console.log('After OpenTriviaQA:', countsByTopic, 'total new:', results.length);

// ---------------- 3. AI2 ARC (CC-BY-SA-4.0) ----------------
const CURRENT_TOTAL = EXISTING.length + results.length;
const TARGET_TOTAL = 10500;
console.log(`\n3/3 Checking AI2 ARC (CC-BY-SA-4.0)... current total = ${CURRENT_TOTAL}`);

if (CURRENT_TOTAL < TARGET_TOTAL) {
  const arcConfigs = [
    { config: 'ARC-Challenge', split: 'test', difficulty: 'hard', maxRows: 1200 },
    { config: 'ARC-Challenge', split: 'train', difficulty: 'hard', maxRows: 1200 },
    { config: 'ARC-Easy', split: 'test', difficulty: 'easy', maxRows: 1500 }
  ];
  for (const ac of arcConfigs) {
    if (EXISTING.length + results.length >= TARGET_TOTAL) break;
    const rows = await fetchHfRows('allenai/ai2_arc', ac.config, ac.split, ac.maxRows);
    let added = 0;
    for (const r of rows) {
      if (EXISTING.length + results.length >= TARGET_TOTAL) break;
      const labels = r.choices?.label || [];
      const texts = r.choices?.text || [];
      if (labels.length !== 4 || texts.length !== 4) continue;
      const ansIdx = labels.indexOf(r.answerKey);
      if (ansIdx === -1) continue;
      const ok = addQuestion({
        topic: 'competitive',
        subtopic: 'General Science',
        examTag: ac.difficulty === 'hard' ? 'JEE' : 'SSC',
        difficulty: ac.difficulty,
        question: r.question,
        options: texts,
        answer: ansIdx,
        explanation: `Correct answer: ${decodeText(texts[ansIdx])}. (Source: AI2 ARC — ${ac.config}, CC BY-SA 4.0)`,
        sourceKey: 'ai2_arc'
      });
      if (ok) added++;
    }
    console.log(`  AI2 ARC ${ac.config}/${ac.split}: +${added}`);
  }
}

// Final verification
const finalCounts = {};
for (const q of [...EXISTING, ...results]) {
  finalCounts[q.topic] = (finalCounts[q.topic] || 0) + 1;
}

fs.writeFileSync(OUT_FILE, JSON.stringify(results));
const sizeMB = (fs.statSync(OUT_FILE).size / (1024 * 1024)).toFixed(2);

const sourcesDoc = `# Question Bank Sources & Licenses

RankRush combines **${EXISTING.length}** curated core questions with **${results.length}** verified, deduplicated questions imported via \`scripts/import-questions.mjs\` (**${EXISTING.length + results.length}** total).

| Source | License | Questions Imported |
| --- | --- | ---: |
| Curated RankRush Core (\`history.js\`, \`geography.js\`, \`mathematics.js\`, \`coding.js\`, \`aptitude.js\`, \`competitive.js\`) | Repository license | ${EXISTING.length} |
| [cais/mmlu](https://huggingface.co/datasets/cais/mmlu) | **MIT** | ${countsBySource.mmlu} |
| [uberspot/OpenTriviaQA](https://github.com/uberspot/OpenTriviaQA) | **CC BY-SA 4.0** | ${countsBySource.opentdb_qa} |
| [allenai/ai2_arc](https://huggingface.co/datasets/allenai/ai2_arc) | **CC BY-SA 4.0** | ${countsBySource.ai2_arc} |

## Topic Distribution (Total)
${Object.entries(finalCounts).map(([t, c]) => `- **${t}**: ${c}`).join('\n')}

## Quality & Deduplication Rules
- Preserves all ${EXISTING.length} curated questions untouched.
- Exact normalized-text deduplication across all curated and imported questions.
- Strictly 4 unique, non-empty options per question (no \`All of the above\` / \`None of the above\`).
- Filters out passage-dependent items, image/diagram references, raw LaTeX formulas, and overly long text (>300 chars question / >160 chars option).
- Expanded file size: ${sizeMB} MB (\`server/data/questions/expanded.json\`).
`;

fs.writeFileSync(SOURCES_FILE, sourcesDoc);

console.log('\n=== IMPORT COMPLETE ===');
console.log(`Saved ${results.length} new questions to ${OUT_FILE} (${sizeMB} MB)`);
console.log(`Total bank size: ${EXISTING.length + results.length}`);
console.log('By source:', countsBySource);
console.log('Total by topic:', finalCounts);
