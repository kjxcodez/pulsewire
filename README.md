# Telegram News Bot

A lightweight, Unix-like CLI utility written in Node.js and TypeScript that aggregates breaking news from multiple providers (such as RSS and Google News), deduplicates posts, applies keyword filters, and posts them to Telegram.

It also features a **Manual Publishing / AI Publishing Assistant** to format rough notes or ingested files into Telegram-ready posts using Google Gemini or OpenRouter.

## Features
- **Parallel Aggregation**: Sourcing pipeline fetches articles from multiple configured providers in parallel, sorting them by newest first and stripping duplicate URLs.
- **Google News Search**: Automatically maps keyword queries to RSS search endpoints on Google News.
- **Keyword Filtering**: Optionally filters posts: only publishes articles matching at least one keyword in their title or description.
- **AI Formatting Assistant**: Formats manual notes or parsed files using Gemini or OpenRouter without adding unsupplied facts. Supports Neutral (default), Brief (2-4 lines), and Detailed formatting styles, and multiple mood templates (breaking, update, live, alert, thread).
- **Draft Editor**: Edit headings, body texts, sources, and tags, or trigger AI regenerations interactively in the terminal before publishing.
- **Thread Pagination**: Long posts are split automatically into replies (e.g. `(1/3)`, `(2/3)`).
- **Auto-Deduplication**: Caches posted URLs locally in `data/posted.json` to prevent double-posting.
- **Unix-style Utility**: Run commands, pipe texts, list history, and manage drafts directly from the console.

---

## Installation

1. **Clone the repository** and navigate to the project directory:
   ```bash
   git clone <repository-url>
   cd news-bot
   ```

2. **Install dependencies** using `pnpm`:
   ```bash
   pnpm install
   ```

3. **Build the project**:
   ```bash
   pnpm build
   ```

---

## Setting up Telegram Bot & Channels

### 1. Create a Telegram Bot and Get Bot Token
1. Open Telegram and search for [@BotFather](https://t.me/BotFather).
2. Start a chat and send `/newbot`.
3. Follow the instructions to copy the HTTP API token (e.g. `123456789:ABCdefGhIJKlmNoPQRsTUVwxyZ`). This is your `BOT_TOKEN`.

### 2. Add the Bot to Your Channel/Group
1. Go to your Telegram Channel or Group.
2. Go to **Administrators** -> **Add Administrator**.
3. Search for your bot and grant permission to **Post Messages** (channels) or **Send Messages** (groups).

### 3. Get Your Channel ID
Channel IDs are negative numbers (e.g. starting with `-100`). Open [Telegram Web](https://web.telegram.org) in a browser, click on the channel, and check the URL: the ID is the number beginning with `-100` (e.g. `-100222222222`).

---

## Configuration

Create a `.env` file in the root of the project:
```bash
cp .env.example .env
```

Key options in `.env`:
- `BOT_TOKEN`: Telegram bot HTTP token.
- `CHANNELS`: Comma-separated channel IDs (e.g. `-100111111111,-100222222222`).
- `RSS_FEEDS`: Comma-separated list of RSS URLs.
- `RSS_SEARCHES`: Comma-separated keywords for Google News searches (e.g. `protest,movie`).
- `KEYWORDS`: Comma-separated filters (only publish articles matching at least one keyword). Omit to publish everything.
- `AI_PROVIDER`: `gemini` or `openrouter`.
- `GEMINI_API_KEY` / `GEMINI_MODEL`: (default model: `gemini-2.5-flash`).
- `OPENROUTER_API_KEY` / `OPENROUTER_MODEL`: (default model: `google/gemini-2.5-flash`).
- `DEFAULT_TEMPLATE`: Default layout (e.g. `update`, `breaking`, `live`).

---

## Usage

You can execute commands using `pnpm news <command>`:

### 1. Sourcing Commands (Automatic Mode)

- **Print Sourcing Feeds**:
  ```bash
  pnpm news sources
  ```
- **Execute Fetch Cycle (Once)**:
  ```bash
  pnpm news once
  ```
- **Run Cron Daemon**:
  ```bash
  pnpm news run
  ```

### 2. Manual & AI Assistant Commands

- **Interactive Manual Post Builder**:
  Prompts for headline, summary, source, URL, image, and options, then sends through AI for previewing/editing.
  ```bash
  pnpm news write
  ```

- **Pasted / Piped AI Assistant**:
  Pipes raw input to AI and opens preview. Use `--style` to control lengths (`neutral`, `brief`, or `detailed`).
  ```bash
  # Interactively type notes, then Ctrl+D / Ctrl+Z to submit
  pnpm news ai --style brief
  
  # Or pipe directly
  cat report.txt | pnpm news ai --style detailed
  ```

- **File Publishing Ingestion**:
  Reads a file, runs it through AI, previews it, and publishes.
  ```bash
  pnpm news publish ./report.md
  ```

- **Draft Generation**:
  Formulates an AI draft from a file or stdin and saves it to history without sending.
  ```bash
  pnpm news draft ./notes.txt
  ```

- **Edit an Existing Draft**:
  Opens the preview and interactive editor menu for a stored draft by ID.
  ```bash
  pnpm news edit post_1721465220000
  ```

- **Resend/Republish History item**:
  Republishes a previously sent draft by ID.
  ```bash
  pnpm news resend post_1721465220000
  ```

- **Show Sourcing History**:
  Lists recent manual posts and drafts stored in `data/manual-posts.json`.
  ```bash
  pnpm news history
  ```

- **Clear Cache**:
  Resets the URL deduplication database:
  ```bash
  pnpm news clear
  ```

---

## Event-Aware News Fetching Pipeline

The news fetching pipeline (`news once` and `news run`) operates as a highly targeted event monitoring system. Rather than blindly posting every news item, it applies strict time-range filters, matches keywords against an event profile, hashes attributes for cross-provider deduplication, and records structured execution histories.

### 1. Fetch Modes
Both `news once` and `news run` support the following options to control the monitored time range:
- `--today`: Only fetch articles published today in the configured timezone (Default).
- `--last <duration>`: Fetch articles published in the last X hours/minutes (e.g. `3h`, `45m`, `12h`).
- `--since-last-run`: Fetch articles newer than the last successful execution.
- `--around <time>`: Fetch articles published around a specific time (e.g. `10:30` or `2026-07-20 10:15`), within a window.
- `--window <duration>`: Window range around `--around` time (default: `30m`, resulting in a `±30 minutes` filter).
- `--from <time>` / `--to <time>`: Custom time range boundaries (e.g. `--from "09:00" --to "11:30"`).
- `--all`: Fetch all articles (not recommended for production).

### 2. Event Profile (`config/event.json`)
The relevance filter uses the event profile in `config/event.json` to filter incoming news. It checks title, description, tags, categories, and source name (case-insensitively, avoiding partial-word false positives where practical).
Example:
```json
{
  "name": "Delhi Protest",
  "description": "Monitoring updates related to the ongoing protest.",
  "keywords": [
    "protest",
    "march",
    "demonstration",
    "metro",
    "police",
    "traffic",
    "detention",
    "statement"
  ],
  "excludedKeywords": [
    "sports",
    "stock market",
    "cricket",
    "weather",
    "entertainment"
  ]
}
```

### 3. Run Reports & Cache (`runs/`)
Every execution produces a summary JSON report in `runs/<timestamp>.json`, and stores raw fetched files per provider, filtered list, and published list under `runs/<timestamp>/`.
Example report content:
```json
{
  "id": "run_001",
  "startedAt": "2026-07-20T10:15:00.000Z",
  "completedAt": "2026-07-20T10:16:00.000Z",
  "mode": "today",
  "providers": ["RSS", "Google News"],
  "articlesFetched": 52,
  "articlesAfterTimeFilter": 21,
  "articlesAfterKeywordFilter": 8,
  "duplicatesRemoved": 4,
  "published": 3,
  "skipped": 5,
  "errors": []
}
```

### 4. Processed Cache (`data/processed.json`)
Published posts are stored in `data/processed.json` with a multi-attribute SHA-256 fingerprint generated from canonical URLs, normalized titles, publication times, and sources, preventing duplicate publication across runs or providers.

