import chalk from 'chalk';
import ora from 'ora';
import { fetchAllFeeds } from '../sources/rss.js';
import { loadPostedUrls, savePostedUrl } from '../storage/posted.js';
import { postNewsToAllChannels } from '../telegram/bot.js';

export async function runOnce(): Promise<void> {
    const botToken = process.env.BOT_TOKEN;
    const channelsEnv = process.env.CHANNELS;
    const rssFeedsEnv = process.env.RSS_FEEDS;

    if (!botToken) {
        console.error(chalk.red('✗ Error: BOT_TOKEN is not configured in .env file.'));
        return;
    }

    const channels = (channelsEnv || '')
        .split(',')
        .map(c => c.trim())
        .filter(Boolean);

    if (channels.length === 0) {
        console.error(chalk.red('✗ Error: CHANNELS is not configured in .env file.'));
        return;
    }

    const feeds = (rssFeedsEnv || '')
        .split(',')
        .map(f => f.trim())
        .filter(Boolean);

    if (feeds.length === 0) {
        console.error(chalk.red('✗ Error: RSS_FEEDS is not configured in .env file.'));
        return;
    }

    const feedsSpinner = ora(`Loading ${feeds.length} feeds...`).start();
    const articles = await fetchAllFeeds(feeds);
    feedsSpinner.succeed(`Loaded ${feeds.length} feeds`);

    const postedUrls = loadPostedUrls();
    
    // Sort articles by publication date ascending so we post the oldest first
    const newArticles = articles
        .filter(item => !postedUrls.has(item.url))
        .sort((a, b) => a.publishedAt.getTime() - b.publishedAt.getTime());

    console.log(chalk.green(`✓ Found ${newArticles.length} new articles`));

    if (newArticles.length === 0) {
        return;
    }

    for (const article of newArticles) {
        const postResults = await postNewsToAllChannels(botToken, channels, article);
        
        let postedToAny = false;
        for (const res of postResults) {
            if (res.success) {
                console.log(chalk.green(`✓ Posted to ${res.channelId}`));
                postedToAny = true;
            } else {
                console.log(chalk.red(`✗ Failed to post to ${res.channelId}`));
            }
        }

        if (postedToAny) {
            savePostedUrl(article.url);
            console.log(chalk.green('✓ Saved cache'));
        }
    }
}
