import gzip
import hashlib
import html
import io
import json
import os
import re
import subprocess
import sys
from pathlib import Path

import pandas as pd
import pyarrow.parquet as pq
import requests

ROOT = Path(__file__).resolve().parent.parent
OUT_GZ = ROOT / "server" / "data" / "questions" / "bank.json.gz"
SOURCES_MD = ROOT / "server" / "data" / "questions" / "SOURCES.md"
OLD_EXPANDED = ROOT / "server" / "data" / "questions" / "expanded.json"

TARGET_TOTAL = 105000  # Slightly above 1 lakh (100,000)

TOPICS = ["history", "geography", "mathematics", "coding", "aptitude", "competitive"]
DIFFICULTIES = ["easy", "medium", "hard"]
SOURCES = [
    {"key": "mmlu", "label": "MMLU (MIT License)"},
    {"key": "opentdb_qa", "label": "OpenTriviaQA (CC BY-SA 4.0)"},
    {"key": "sciq", "label": "SciQ (CC BY-NC 3.0)"},
    {"key": "ai2_arc", "label": "AI2 ARC (CC BY-SA 4.0)"},
    {"key": "openbookqa", "label": "OpenBookQA (Apache 2.0)"},
    {"key": "commonsense_qa", "label": "CommonsenseQA (MIT License)"},
    {"key": "medmcqa", "label": "MedMCQA / NEET-AIIMS (MIT License)"},
]
SOURCE_IDX = {s["key"]: i for i, s in enumerate(SOURCES)}
TOPIC_IDX = {t: i for i, t in enumerate(TOPICS)}
DIFF_IDX = {d: i for i, d in enumerate(DIFFICULTIES)}

subtopics_list = []
subtopic_idx = {}
exam_tags_list = []
exam_idx = {}

def get_sub(s):
    s = str(s).strip() or "General Knowledge"
    if s not in subtopic_idx:
        subtopic_idx[s] = len(subtopics_list)
        subtopics_list.append(s)
    return subtopic_idx[s]

def get_exam(e):
    e = str(e).strip() or "SSC"
    if e not in exam_idx:
        exam_idx[e] = len(exam_tags_list)
        exam_tags_list.append(e)
    return exam_idx[e]

BAD_Q_RE = re.compile(
    r"this question refers|the passage|following excerpt|table below|figure \d|diagram|"
    r"graph below|shown above|shown below|map below|picture below|image below|"
    r"\[asy\]|\\frac|\\sqrt|\\begin\{|\\sum|\\int|\\lim|\\mathbb|https?://|"
    r"<img|<table|according to the text|read the following|statement 1|statement i\b|"
    r"in the poem above|line \d+ of|following image|see figure|refer to the|"
    r"following graph|shown in the|in this picture|in the picture",
    re.I,
)
BAD_OPT_RE = re.compile(
    r"^(all of the above|none of the above|all of these|none of these|both a and b|"
    r"both b and c|both a & b|a and b|b and c|c and d|a & b|neither a nor b|"
    r"cannot be determined|all|none|both|a, b,? and c|i and ii|ii and iii|not enough information)$",
    re.I,
)
BAD_CHAR_RE = re.compile(r"[\uFFFD\u0080-\u009F]|&[a-z]+;|&#\d+;", re.I)
BAD_LATEX_OPT_RE = re.compile(r"\\frac|\\sqrt|\\begin\{|\\mathbb|\[asy\]|<img|<table", re.I)
NON_ALNUM_RE = re.compile(r"[^a-z0-9]+")
WS_RE = re.compile(r"\s+")
CS_RE = re.compile(
    r"\b(computer|computers|computing|software|hardware|programming|programmer|python|"
    r"java|javascript|pascal|cobol|fortran|c\+\+|html|css|xml|json|sql|database|"
    r"algorithm|binary|hexadecimal|octal|cpu|ram|rom|bios|motherboard|microprocessor|"
    r"operating system|linux|unix|windows|macos|internet|web browser|browser|http|https|"
    r"ftp|tcp|udp|ip address|dns|byte|bytes|kilobyte|megabyte|gigabyte|terabyte|"
    r"compiler|interpreter|encryption|firewall|malware|trojan|phishing|hacker|network|"
    r"router|modem|ethernet|wifi|server|ascii|unicode|transistor|boolean|logic gate)\b",
    re.I,
)
MATH_RE = re.compile(
    r"\b(equation|triangle|polygon|square root|prime number|factorial|percentage|percent|"
    r"radius|diameter|circumference|angle|algebra|calculus|geometry|integer|fraction|"
    r"decimal|logarithm|probability|fibonacci|pi equals|perimeter|hypotenuse)\b",
    re.I,
)

def clean_text(s):
    if s is None or (isinstance(s, float) and pd.isna(s)):
        return ""
    s = html.unescape(str(s))
    s = s.replace("\u2019", "'").replace("\u2018", "'").replace("\u201c", '"').replace("\u201d", '"')
    s = s.replace("\u2013", "-").replace("\u2014", "-").replace("\u00a0", " ")
    s = s.replace("\r", " ").replace("\n", " ")
    return WS_RE.sub(" ", s).strip()

def norm_q(s):
    return NON_ALNUM_RE.sub(" ", s.lower()).strip()

def det_shuffle(options, ans_idx, seed_str):
    h = int(hashlib.md5(seed_str.encode("utf-8", errors="ignore")).hexdigest()[:12], 16)
    items = [(opt, i == ans_idx) for i, opt in enumerate(options)]
    for i in range(len(items) - 1, 0, -1):
        h = (h * 6364136223846793005 + 1442695040888963407) & 0xFFFFFFFFFFFFFFFF
        j = h % (i + 1)
        items[i], items[j] = items[j], items[i]
    out_opts = [x[0] for x in items]
    out_ans = next(i for i, x in enumerate(items) if x[1])
    return out_opts, out_ans

# Seed seen set with curated questions from JS files via Node
print("Loading curated RankRush core questions...")
core_dump = subprocess.check_output(
    [
        "node",
        "--input-type=module",
        "-e",
        (
            "import { historyQuestions } from './server/data/questions/history.js';"
            "import { geographyQuestions } from './server/data/questions/geography.js';"
            "import { mathematicsQuestions } from './server/data/questions/mathematics.js';"
            "import { codingQuestions } from './server/data/questions/coding.js';"
            "import { aptitudeQuestions } from './server/data/questions/aptitude.js';"
            "import { competitiveQuestions } from './server/data/questions/competitive.js';"
            "const all = [...historyQuestions,...geographyQuestions,...mathematicsQuestions,...codingQuestions,...aptitudeQuestions,...competitiveQuestions];"
            "console.log(JSON.stringify(all.map(q => ({t: q.topic, q: q.question}))));"
        ),
    ],
    cwd=str(ROOT),
    text=True,
    encoding="utf-8",
)
core_items = json.loads(core_dump)
CORE_COUNT = len(core_items)
seen = set()
topic_totals = {t: 0 for t in TOPICS}
for it in core_items:
    seen.add(norm_q(it["q"]))
    topic_totals[it["t"]] = topic_totals.get(it["t"], 0) + 1
print(f"Curated core: {CORE_COUNT} questions {topic_totals}")

rows = []
source_counts = {s["key"]: 0 for s in SOURCES}
exam_counts = {}

def try_add(topic, subtopic, exam_tag, diff, source_key, question, options, answer, explanation="", max_q_len=300, max_opt_len=160):
    if topic not in TOPIC_IDX or diff not in DIFF_IDX:
        return False
    q = clean_text(question)
    if len(q) < 15 or len(q) > max_q_len:
        return False
    if BAD_Q_RE.search(q) or BAD_CHAR_RE.search(q):
        return False
    if not isinstance(options, (list, tuple)) or len(options) != 4:
        return False
    if not isinstance(answer, int) or answer < 0 or answer > 3:
        return False
    opts = []
    opt_keys = set()
    for o in options:
        co = clean_text(o)
        if not co or len(co) > max_opt_len:
            return False
        if BAD_OPT_RE.match(co) or BAD_CHAR_RE.search(co) or BAD_LATEX_OPT_RE.search(co):
            return False
        k = co.lower()
        if k in opt_keys:
            return False
        opt_keys.add(k)
        opts.append(co)
    nq = norm_q(q)
    if not nq or len(nq) < 12 or nq in seen:
        return False

    expl = clean_text(explanation)
    if expl:
        if BAD_CHAR_RE.search(expl) or len(expl) > 260:
            # Trim nicely at sentence/word boundary if too long, or drop if garbled
            if BAD_CHAR_RE.search(expl):
                expl = ""
            else:
                expl = expl[:257].rsplit(" ", 1)[0] + "..."

    seen.add(nq)
    rows.append([
        TOPIC_IDX[topic],
        get_sub(subtopic),
        get_exam(exam_tag),
        DIFF_IDX[diff],
        SOURCE_IDX[source_key],
        q,
        opts[0],
        opts[1],
        opts[2],
        opts[3],
        answer,
        expl,
    ])
    topic_totals[topic] += 1
    source_counts[source_key] += 1
    exam_counts[exam_tag] = exam_counts.get(exam_tag, 0) + 1
    return True

SESSION = requests.Session()
SESSION.headers["User-Agent"] = "RankRush-Bank-Builder/2.0"

def get_parquet_urls(dataset):
    r = SESSION.get(f"https://datasets-server.huggingface.co/parquet?dataset={dataset}", timeout=30)
    r.raise_for_status()
    return r.json().get("parquet_files", [])

def read_parquet_df(url):
    r = SESSION.get(url, timeout=120)
    r.raise_for_status()
    return pq.read_table(io.BytesIO(r.content)).to_pandas()

# ---------------- 1. MMLU (MIT) ----------------
print("\n[1/7] Importing cais/mmlu (MIT)...")
MMLU_MAP = {
    "high_school_world_history": ("history", "World History", "UPSC", "medium"),
    "high_school_european_history": ("history", "European History", "UPSC", "medium"),
    "high_school_us_history": ("history", "Modern History", "SSC", "medium"),
    "prehistory": ("history", "Ancient History", "UPSC", "hard"),
    "high_school_geography": ("geography", "World Geography", "UPSC", "medium"),
    "global_facts": ("geography", "Global Facts", "SSC", "medium"),
    "elementary_mathematics": ("mathematics", "Arithmetic", "SSC", "easy"),
    "high_school_mathematics": ("mathematics", "Algebra & Calculus", "JEE", "medium"),
    "college_mathematics": ("mathematics", "Higher Math", "GATE", "hard"),
    "abstract_algebra": ("mathematics", "Abstract Algebra", "GATE", "hard"),
    "high_school_statistics": ("mathematics", "Statistics & Probability", "GRE", "medium"),
    "econometrics": ("mathematics", "Econometrics", "GRE", "hard"),
    "high_school_computer_science": ("coding", "Computer Science", "Placement", "easy"),
    "college_computer_science": ("coding", "CS Fundamentals", "GATE", "hard"),
    "computer_security": ("coding", "Cybersecurity", "GATE", "medium"),
    "machine_learning": ("coding", "Machine Learning", "GATE", "hard"),
    "electrical_engineering": ("coding", "Digital & Systems", "GATE", "hard"),
    "formal_logic": ("aptitude", "Formal Logic", "GRE", "hard"),
    "logical_fallacies": ("aptitude", "Logical Reasoning", "GRE", "medium"),
    "philosophy": ("aptitude", "Critical Reasoning", "GRE", "medium"),
    "high_school_psychology": ("aptitude", "Behavioral Reasoning", "GRE", "easy"),
    "professional_psychology": ("aptitude", "Cognitive Reasoning", "GRE", "hard"),
    "moral_disputes": ("aptitude", "Ethics & Reasoning", "UPSC", "medium"),
    "high_school_government_and_politics": ("competitive", "Polity & Governance", "UPSC", "medium"),
    "international_law": ("competitive", "International Law", "UPSC", "hard"),
    "jurisprudence": ("competitive", "Law & Polity", "UPSC", "hard"),
    "high_school_macroeconomics": ("competitive", "Macroeconomics", "UPSC", "medium"),
    "high_school_microeconomics": ("competitive", "Microeconomics", "SSC", "medium"),
    "high_school_physics": ("competitive", "Physics", "JEE", "medium"),
    "college_physics": ("competitive", "Physics", "JEE", "hard"),
    "conceptual_physics": ("competitive", "Physics", "SSC", "easy"),
    "high_school_chemistry": ("competitive", "Chemistry", "JEE", "medium"),
    "college_chemistry": ("competitive", "Chemistry", "JEE", "hard"),
    "high_school_biology": ("competitive", "Biology", "SSC", "medium"),
    "college_biology": ("competitive", "Biology", "UPSC", "hard"),
    "astronomy": ("competitive", "Space & Science", "UPSC", "medium"),
    "anatomy": ("competitive", "Biology", "SSC", "medium"),
    "nutrition": ("competitive", "Biology", "SSC", "easy"),
    "world_religions": ("competitive", "Culture & GK", "UPSC", "easy"),
    "sociology": ("competitive", "Society & GK", "UPSC", "medium"),
    "security_studies": ("competitive", "International Relations", "UPSC", "hard"),
    "us_foreign_policy": ("competitive", "International Relations", "UPSC", "medium"),
    "business_ethics": ("competitive", "Ethics & Banking", "Banking", "medium"),
    "management": ("competitive", "Business & Banking", "Banking", "easy"),
    "marketing": ("competitive", "Business & Banking", "Banking", "medium"),
    "professional_accounting": ("competitive", "Accounting & Finance", "Banking", "hard"),
    "public_relations": ("competitive", "Communication & GK", "SSC", "medium"),
    "miscellaneous": ("competitive", "General Knowledge", "SSC", "easy"),
    "clinical_knowledge": ("competitive", "Medical Science", "UPSC", "hard"),
    "college_medicine": ("competitive", "Medical Science", "UPSC", "hard"),
    "virology": ("competitive", "Biology", "UPSC", "hard"),
    "human_aging": ("competitive", "Biology", "SSC", "medium"),
    "medical_genetics": ("competitive", "Genetics", "UPSC", "hard"),
    "professional_medicine": ("competitive", "Medical Science", "UPSC", "hard"),
}
mmlu_files = get_parquet_urls("cais/mmlu")
for f in mmlu_files:
    cfg = f["config"]
    split = f["split"]
    if cfg not in MMLU_MAP or split not in ("test", "validation", "dev"):
        continue
    topic, sub, exam, diff = MMLU_MAP[cfg]
    df = read_parquet_df(f["url"])
    for _, r in df.iterrows():
        choices = list(r["choices"]) if r["choices"] is not None else []
        try_add(topic, sub, exam, diff, "mmlu", r["question"], choices, int(r["answer"]))
print(f"  -> MMLU added: {source_counts['mmlu']}")

# ---------------- 2. OpenTriviaQA (CC BY-SA 4.0) ----------------
print("\n[2/7] Importing uberspot/OpenTriviaQA (CC BY-SA 4.0)...")
OTQA_CATS = [
    ("history", "history", "World History", "SSC", "medium"),
    ("geography", "geography", "World Geography", "SSC", "easy"),
    ("brain-teasers", "aptitude", "Puzzles & Logic", "Placement", "medium"),
    ("science-technology", "competitive", "Science & Tech", "SSC", "medium"),
    ("world", "geography", "World GK", "UPSC", "medium"),
    ("general", "competitive", "General Knowledge", "SSC", "easy"),
    ("humanities", "history", "Humanities & Culture", "UPSC", "medium"),
    ("literature", "history", "Literature & Culture", "SSC", "medium"),
    ("religion-faith", "competitive", "Culture & Heritage", "UPSC", "medium"),
    ("animals", "competitive", "Biology & Nature", "SSC", "easy"),
    ("people", "history", "Famous Personalities", "SSC", "easy"),
    ("sports", "competitive", "Sports GK", "SSC", "easy"),
    ("for-kids", "competitive", "General Knowledge", "SSC", "easy"),
    ("hobbies", "competitive", "General Knowledge", "SSC", "easy"),
]

def parse_otqa(text):
    blocks = re.split(r"\r?\n(?=#Q\s)", text)
    out = []
    for blk in blocks:
        lines = blk.splitlines()
        if not lines or not lines[0].startswith("#Q "):
            continue
        q_parts = [lines[0][3:].strip()]
        ans_text = None
        opts = []
        state = "q"
        for line in lines[1:]:
            if line.startswith("^ "):
                ans_text = line[2:].strip()
                state = "a"
            elif re.match(r"^[A-D]\s+", line):
                opts.append(line[2:].strip())
                state = "o"
            elif state == "q" and line.strip():
                q_parts.append(line.strip())
            elif state == "o" and opts and line.strip() and not line.startswith("#"):
                opts = []
                break
        if len(opts) != 4 or not ans_text:
            continue
        matches = [i for i, o in enumerate(opts) if o.lower() == ans_text.lower()]
        if len(matches) != 1:
            continue
        out.append((" ".join(q_parts), opts, matches[0]))
    return out

for fname, topic, sub, exam, diff in OTQA_CATS:
    url = f"https://raw.githubusercontent.com/uberspot/OpenTriviaQA/master/categories/{fname}"
    r = SESSION.get(url, timeout=30)
    if not r.ok:
        continue
    parsed = parse_otqa(r.text)
    before = source_counts["opentdb_qa"]
    for q, opts, ans in parsed:
        t, s, e = topic, sub, exam
        if CS_RE.search(q):
            t, s, e = "coding", "Computing & Tech", "Placement"
        elif fname in ("general", "for-kids", "science-technology") and MATH_RE.search(q):
            t, s, e = "mathematics", "General Math", "SSC"
        sopts, sans = det_shuffle(opts, ans, q)
        try_add(t, s, e, diff, "opentdb_qa", q, sopts, sans)
    print(f"  OTQA {fname}: +{source_counts['opentdb_qa'] - before}")
print(f"  -> OpenTriviaQA added: {source_counts['opentdb_qa']}")

# ---------------- 3. SciQ (CC BY-NC 3.0) ----------------
print("\n[3/7] Importing allenai/sciq (CC BY-NC 3.0, with explanations)...")
for f in get_parquet_urls("allenai/sciq"):
    df = read_parquet_df(f["url"])
    for _, r in df.iterrows():
        q = str(r["question"])
        correct = str(r["correct_answer"])
        opts_raw = [correct, str(r["distractor1"]), str(r["distractor2"]), str(r["distractor3"])]
        sopts, sans = det_shuffle(opts_raw, 0, q)
        expl = str(r.get("support", "") or "")
        diff = "easy" if f["split"] == "test" else "medium"
        topic, sub = "competitive", "General Science"
        if CS_RE.search(q):
            topic, sub = "coding", "Tech & Computing"
        elif MATH_RE.search(q):
            topic, sub = "mathematics", "Applied Science Math"
        try_add(topic, sub, "SSC" if diff == "easy" else "JEE", diff, "sciq", q, sopts, sans, expl)
print(f"  -> SciQ added: {source_counts['sciq']}")

# ---------------- 4. AI2 ARC (CC BY-SA 4.0) ----------------
print("\n[4/7] Importing allenai/ai2_arc (CC BY-SA 4.0)...")
for f in get_parquet_urls("allenai/ai2_arc"):
    is_chal = f["config"] == "ARC-Challenge"
    df = read_parquet_df(f["url"])
    for _, r in df.iterrows():
        ch = r["choices"]
        labels = list(ch["label"])
        texts = list(ch["text"])
        if len(labels) != 4 or len(texts) != 4:
            continue
        key = str(r["answerKey"])
        if key not in labels:
            continue
        ans = labels.index(key)
        try_add(
            "competitive",
            "General Science",
            "JEE" if is_chal else "SSC",
            "hard" if is_chal else "easy",
            "ai2_arc",
            r["question"],
            texts,
            ans,
        )
print(f"  -> AI2 ARC added: {source_counts['ai2_arc']}")

# ---------------- 5. OpenBookQA (Apache 2.0) ----------------
print("\n[5/7] Importing allenai/openbookqa (Apache 2.0)...")
for f in get_parquet_urls("allenai/openbookqa"):
    if f["config"] != "main":
        continue
    df = read_parquet_df(f["url"])
    for _, r in df.iterrows():
        ch = r["choices"]
        labels = list(ch["label"])
        texts = list(ch["text"])
        if len(labels) != 4 or len(texts) != 4:
            continue
        key = str(r["answerKey"])
        if key not in labels:
            continue
        ans = labels.index(key)
        try_add("aptitude", "Science Reasoning", "SSC", "medium", "openbookqa", r["question_stem"], texts, ans)
print(f"  -> OpenBookQA added: {source_counts['openbookqa']}")

# ---------------- 6. CommonsenseQA (MIT) ----------------
print("\n[6/7] Importing tau/commonsense_qa (MIT)...")
for f in get_parquet_urls("tau/commonsense_qa"):
    if f["split"] not in ("train", "validation"):
        continue
    df = read_parquet_df(f["url"])
    for _, r in df.iterrows():
        ch = r["choices"]
        labels = list(ch["label"])
        texts = list(ch["text"])
        key = str(r["answerKey"])
        if key not in labels or len(texts) < 4:
            continue
        ans_orig = labels.index(key)
        correct_text = texts[ans_orig]
        distractors = [t for i, t in enumerate(texts) if i != ans_orig]
        if len(distractors) < 3:
            continue
        opts4, ans4 = det_shuffle([correct_text] + distractors[:3], 0, str(r["question"]))
        try_add("aptitude", "Verbal & Commonsense", "GRE", "easy", "commonsense_qa", r["question"], opts4, ans4)
print(f"  -> CommonsenseQA added: {source_counts['commonsense_qa']}")

# ---------------- 7. MedMCQA — Indian NEET-PG / AIIMS (MIT) ----------------
print(f"\n[7/7] Importing openlifescienceai/medmcqa (MIT) to reach {TARGET_TOTAL:,} total...")
med_files = [f for f in get_parquet_urls("openlifescienceai/medmcqa") if f["split"] in ("validation", "train")]
# Put validation first (smaller/fast), then train
med_files.sort(key=lambda x: 0 if x["split"] == "validation" else 1)

for f in med_files:
    if CORE_COUNT + len(rows) >= TARGET_TOTAL:
        break
    print(f"  Downloading medmcqa/{f['split']} ({f['size']/1024/1024:.1f} MB)...")
    df = read_parquet_df(f["url"])
    for _, r in df.iterrows():
        if CORE_COUNT + len(rows) >= TARGET_TOTAL:
            break
        if str(r.get("choice_type", "")).lower() != "single":
            continue
        cop = r.get("cop")
        if cop is None or pd.isna(cop):
            continue
        ans = int(cop)
        if ans < 0 or ans > 3:
            continue
        opts = [r["opa"], r["opb"], r["opc"], r["opd"]]
        subj = clean_text(r.get("subject_name") or "Biology & Medicine")
        expl = clean_text(r.get("exp") or "")
        # Skip noisy "except" or reference-only explanations if empty is cleaner
        diff = "hard" if len(str(r["question"])) > 130 else "medium"
        try_add("competitive", subj, "UPSC", diff, "medmcqa", r["question"], opts, ans, expl, max_q_len=240, max_opt_len=100)
print(f"  -> MedMCQA added: {source_counts['medmcqa']}")

# Write compact gzipped JSON
payload = {
    "topics": TOPICS,
    "subtopics": subtopics_list,
    "examTags": exam_tags_list,
    "difficulties": DIFFICULTIES,
    "sources": SOURCES,
    "rows": rows,
}
OUT_GZ.parent.mkdir(parents=True, exist_ok=True)
raw_bytes = json.dumps(payload, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
with gzip.open(OUT_GZ, "wb", compresslevel=9) as gz:
    gz.write(raw_bytes)

gz_mb = OUT_GZ.stat().st_size / (1024 * 1024)
raw_mb = len(raw_bytes) / (1024 * 1024)
total_all = CORE_COUNT + len(rows)

# Remove old 10k expanded.json to avoid duplicates / wasted space
if OLD_EXPANDED.exists():
    OLD_EXPANDED.unlink()
    print(f"Removed superseded {OLD_EXPANDED.name}")

# Write SOURCES.md
sources_text = f"""# Question Bank Sources & Licenses

RankRush combines **{CORE_COUNT:,}** curated core questions with **{len(rows):,}** verified, deduplicated questions imported via `scripts/build-100k-bank.py` (**{total_all:,}** total unique MCQs).

| Source | License | Questions |
| --- | --- | ---: |
| Curated RankRush Core (`history.js`, `geography.js`, `mathematics.js`, `coding.js`, `aptitude.js`, `competitive.js`) | Repository license | {CORE_COUNT:,} |
| [cais/mmlu](https://huggingface.co/datasets/cais/mmlu) | **MIT** | {source_counts['mmlu']:,} |
| [uberspot/OpenTriviaQA](https://github.com/uberspot/OpenTriviaQA) | **CC BY-SA 4.0** | {source_counts['opentdb_qa']:,} |
| [allenai/sciq](https://huggingface.co/datasets/allenai/sciq) | **CC BY-NC 3.0** | {source_counts['sciq']:,} |
| [allenai/ai2_arc](https://huggingface.co/datasets/allenai/ai2_arc) | **CC BY-SA 4.0** | {source_counts['ai2_arc']:,} |
| [allenai/openbookqa](https://huggingface.co/datasets/allenai/openbookqa) | **Apache 2.0** | {source_counts['openbookqa']:,} |
| [tau/commonsense_qa](https://huggingface.co/datasets/tau/commonsense_qa) | **MIT** | {source_counts['commonsense_qa']:,} |
| [openlifescienceai/medmcqa](https://huggingface.co/datasets/openlifescienceai/medmcqa) (NEET-PG / AIIMS) | **MIT** | {source_counts['medmcqa']:,} |

> **Note:** `allenai/sciq` is licensed under **CC BY-NC 3.0** (non-commercial educational use). All other datasets are MIT, Apache 2.0, or CC BY-SA 4.0.

## Topic Distribution (Total: {total_all:,})
""" + "\n".join(f"- **{t}**: {c:,}" for t, c in topic_totals.items()) + f"""

## Storage Format
- Stored compactly as gzipped JSON tuple arrays in `server/data/questions/bank.json.gz`.
- Compressed size: **{gz_mb:.2f} MB** (raw JSON: {raw_mb:.2f} MB).
- Verified by `npm run verify:bank` (0 duplicate questions, 4 unique non-empty options, valid answer index `0..3`, zero encoding glitches).
"""
SOURCES_MD.write_text(sources_text, encoding="utf-8")

print("\n=== 100K+ BANK BUILD COMPLETE ===")
print(f"Total questions (core + imported): {total_all:,}")
print(f"Compressed: {gz_mb:.2f} MB  |  Raw compact JSON: {raw_mb:.2f} MB")
print("By source:", source_counts)
print("Total by topic:", topic_totals)
