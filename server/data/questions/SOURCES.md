# Question Bank Sources & Licenses

RankRush combines **244** curated core questions with **10,222** verified, deduplicated questions imported via `scripts/import-questions.mjs` (**10,466** total).

| Source | License | Questions |
| --- | --- | ---: |
| Curated RankRush Core (`history.js`, `geography.js`, `mathematics.js`, `coding.js`, `aptitude.js`, `competitive.js`) | Repository license | 244 |
| [cais/mmlu](https://huggingface.co/datasets/cais/mmlu) | **MIT** | 6,822 |
| [uberspot/OpenTriviaQA](https://github.com/uberspot/OpenTriviaQA) | **CC BY-SA 4.0** | 3,400 |

## Topic Distribution (Total: 10,466)
- **history**: 2,245
- **geography**: 1,741
- **mathematics**: 995
- **coding**: 595
- **aptitude**: 1,630
- **competitive**: 3,260

## Exam Tag Distribution
- **UPSC**: 3,158
- **SSC**: 3,683
- **GRE**: 1,848
- **JEE**: 674
- **GATE**: 514
- **Banking**: 355
- **Placement**: 234

## Quality & Deduplication Rules
- Preserves all 244 curated questions untouched.
- Exact normalized-text deduplication across all curated and imported questions (enforced by `npm run verify:bank`).
- Strictly 4 unique, non-empty options per question (no `All of the above` / `None of the above` ambiguity).
- Filters out passage-dependent items, image/diagram references, raw LaTeX formulas, HTML entities, replacement characters, control characters, and overly long text (>300 chars question / >160 chars option).
- Expanded file size: 4.69 MB (`server/data/questions/expanded.json`).
