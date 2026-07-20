# Telegram News Bot

A lightweight, Unix-like CLI utility written in Node.js and TypeScript that automatically fetches trending news from configured RSS sources, deduplicates them, and posts them to Telegram channels or groups.

## Features
- **RSS Parsing**: Safely fetches and parses multiple RSS feeds with timeout & network failure protections.
- **Auto-Deduplication**: Saves posted article URLs locally in `data/posted.json` to ensure no article is ever posted twice.
- **Telegram Integration**: Posts images with formatted captions (up to 1024 chars) or fallback text posts (up to 4096 chars).
- **Graceful Error Handling**: Individual channel or feed failures never crash the process.
- **Unix-style Utility**: Clean, colorful, and scriptable CLI interface.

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

## Setting up Telegram Bot & Channel

### 1. Create a Telegram Bot and Get Bot Token
1. Open Telegram and search for [@BotFather](https://t.me/BotFather).
2. Start a chat and send `/newbot`.
3. Follow the instructions to choose a name and username for your bot.
4. Copy the HTTP API token (e.g. `123456789:ABCdefGhIJKlmNoPQRsTUVwxyZ`). This is your `BOT_TOKEN`.

### 2. Add the Bot to Your Channel/Group
1. Go to your Telegram Channel or Group.
2. Go to **Administrators** -> **Add Administrator**.
3. Search for your bot using its username and select it.
4. Grant the bot permission to **Post Messages** (for channels) or **Send Messages** (for groups).

### 3. Get Your Channel ID
Since channel IDs are negative numbers (e.g., starting with `-100`), here is how you can find them:
- **Method 1 (Telegram Web)**:
  1. Open [Telegram Web](https://web.telegram.org) in a browser.
  2. Click on your Channel.
  3. Look at the URL in your browser address bar. It will look like `https://web.telegram.org/a/#-100222222222` or `https://web.telegram.org/k/#-100222222222`.
  4. The channel ID is the number starting with `-100` (e.g. `-100222222222`).
- **Method 2 (Via Bot)**:
  1. Temporarily forward a message from your channel to [@JsonDumpBot](https://t.me/JsonDumpBot).
  2. The bot will return a JSON payload. Locate the `forward_from_chat` object where you will find the `id` (e.g., `-100222222222`).

---

## Configuration

Create a `.env` file in the root of the project by copying `.env.example`:

```bash
cp .env.example .env
```

Configure the following variables in `.env`:
- `BOT_TOKEN`: Your Telegram Bot API token.
- `CHANNELS`: Comma-separated list of Telegram channel or group IDs (e.g. `-100111111111,-100222222222`).
- `POLL_INTERVAL`: Polling interval in seconds (default: `300` for 5 minutes).
- `RSS_FEEDS`: Comma-separated list of RSS feeds to fetch.

---

## Usage

You can execute the utility using `pnpm news <command>`:

### 1. Print Configured Feeds
Print the list of configured RSS feeds from your `.env`:
```bash
pnpm news sources
```

### 2. Send a Test Message
Verify the bot integration by sending a test message to all channels:
```bash
pnpm news test
```

### 3. Run One Fetch Cycle
Fetch latest articles from all feeds, normalize, filter duplicates, post to Telegram, cache posted URLs, and exit:
```bash
pnpm news once
```

### 4. Run Scheduler (Cron Daemon)
Start the bot scheduler daemon to execute a fetch cycle automatically every few minutes (configured via `POLL_INTERVAL`):
```bash
pnpm news run
```

### 5. Clear Cached URLs
Reset the local deduplication cache (`data/posted.json`):
```bash
pnpm news clear
```
