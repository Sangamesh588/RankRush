# Question Bank Sources & Licenses

RankRush combines **244** curated core questions with **104,756** verified, deduplicated questions imported via `scripts/build-100k-bank.py` (**105,000** total unique MCQs).

| Source | License | Questions |
| --- | --- | ---: |
| Curated RankRush Core (`history.js`, `geography.js`, `mathematics.js`, `coding.js`, `aptitude.js`, `competitive.js`) | Repository license | 244 |
| [cais/mmlu](https://huggingface.co/datasets/cais/mmlu) | **MIT** | 10,150 |
| [uberspot/OpenTriviaQA](https://github.com/uberspot/OpenTriviaQA) | **CC BY-SA 4.0** | 20,173 |
| [allenai/sciq](https://huggingface.co/datasets/allenai/sciq) | **CC BY-NC 3.0** | 13,481 |
| [allenai/ai2_arc](https://huggingface.co/datasets/allenai/ai2_arc) | **CC BY-SA 4.0** | 7,480 |
| [allenai/openbookqa](https://huggingface.co/datasets/allenai/openbookqa) | **Apache 2.0** | 5,585 |
| [tau/commonsense_qa](https://huggingface.co/datasets/tau/commonsense_qa) | **MIT** | 10,874 |
| [openlifescienceai/medmcqa](https://huggingface.co/datasets/openlifescienceai/medmcqa) (NEET-PG / AIIMS) | **MIT** | 37,013 |

> **Note:** `allenai/sciq` is licensed under **CC BY-NC 3.0** (non-commercial educational use). All other datasets are MIT, Apache 2.0, or CC BY-SA 4.0.

## Topic Distribution (Total: 105,000)
- **history**: 5,893
- **geography**: 4,926
- **mathematics**: 1,201
- **coding**: 638
- **aptitude**: 18,683
- **competitive**: 73,659

## Storage Format
- Stored compactly as gzipped JSON tuple arrays in `server/data/questions/bank.json.gz`.
- Compressed size: **9.25 MB** (raw JSON: 26.36 MB).
- Verified by `npm run verify:bank` (0 duplicate questions, 4 unique non-empty options, valid answer index `0..3`, zero encoding glitches).
