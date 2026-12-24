# RankRush — Competitive Multiplayer Quiz Arena

Play real-time multiplayer quizzes with friends, race competitive AI robots, or take timed exam tests across **History**, **Geography**, **Mathematics**, **Coding & CS**, **Aptitude & Reasoning**, and **Polity, Science & GK**.

## Features
- **Multiplayer Rooms**: Create or join 6-character room codes (`?room=CODE`), live roster, ready toggles, synchronized timer rounds, rank deltas, taunt emotes, and rematch support.
- **Vs Robot (AI Rivals)**: Battle ByteNova (Easy), VortexAI (Medium), and KronosX (Hard/Grandmaster) with realistic answer timing and banter.
- **Solo Exam Test Mode**: Timed or untimed tests with question navigator palette, flag-for-review, optional negative marking (`-25 pts`), and detailed explanations.
- **105,000 Verified Questions**: Balanced across 6 topics and tagged by competitive exams (`UPSC`, `SSC`, `GATE`, `JEE`, `GRE`, `Banking`, `Placement`). Combines 244 curated core questions with compact gzipped open-licensed datasets (`9.25 MB`) documented in [`server/data/questions/SOURCES.md`](server/data/questions/SOURCES.md).
- **Custom User ID & Password Auth**: Players choose their own memorable unique User ID (case-insensitive uniqueness, scrypt password hashing) with no auto-generated codes.
- **Streaks, Progress & Titles**: Day streak counter, daily goal progress, 28-day activity heatmap, per-topic mastery bars, XP/Leveling, Rating, persistent leaderboard, and 14 unlockable competitive nicknames/titles.

## Local Development
```bash
npm install
npm run verify:bank
npm start
```
Open http://localhost:3000 (open a second tab with the room invite link to test multiplayer).

## Deployment Notes (Vercel)
- Runs on **Vercel Fluid Compute** with Express + Socket.IO (`transports: ['websocket']`).
- Static frontend is served directly from `public/**`.
- In serverless mode, `/tmp` is used for best-effort leaderboard caching per warm instance; connect Upstash Redis or Neon Postgres from the Vercel Marketplace for durable cross-instance multiplayer rooms and global leaderboards.
