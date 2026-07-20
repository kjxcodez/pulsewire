import chalk from 'chalk';

export function runSources(): void {
    const rssFeedsEnv = process.env.RSS_FEEDS;
    const feeds = (rssFeedsEnv || '')
        .split(',')
        .map(f => f.trim())
        .filter(Boolean);

    if (feeds.length === 0) {
        console.log(chalk.yellow('ℹ No RSS feeds configured in .env file.'));
        return;
    }

    console.log(chalk.green(`✓ Loaded ${feeds.length} feeds`));
    feeds.forEach((feed) => {
        console.log(chalk.gray(`- ${feed}`));
    });
}
