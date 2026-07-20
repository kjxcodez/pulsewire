import chalk from 'chalk';

export function runSources(): void {
    const rssFeedsEnv = process.env.RSS_FEEDS;
    const feeds = (rssFeedsEnv || '')
        .split(',')
        .map(f => f.trim())
        .filter(Boolean);

    const rssSearchesEnv = process.env.RSS_SEARCHES;
    const searches = (rssSearchesEnv || '')
        .split(',')
        .map(s => s.trim())
        .filter(Boolean);

    console.log(chalk.bold('Configured Sourcing:'));

    if (feeds.length > 0) {
        console.log(chalk.green(`\n✓ Loaded ${feeds.length} RSS feeds`));
        feeds.forEach((feed) => {
            console.log(chalk.gray(`- ${feed}`));
        });
    } else {
        console.log(chalk.yellow('\nℹ No RSS feeds configured.'));
    }

    if (searches.length > 0) {
        console.log(chalk.green(`\n✓ Loaded ${searches.length} Google News searches`));
        searches.forEach((search) => {
            console.log(chalk.gray(`- ${search}`));
        });
    } else {
        console.log(chalk.yellow('\nℹ No Google News searches configured.'));
    }
}
