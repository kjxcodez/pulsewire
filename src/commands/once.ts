import chalk from 'chalk';
import ora from 'ora';
import { getActiveProviders } from '../sources/index.js';
import { loadPostedUrls, savePostedUrl } from '../storage/posted.js';
import { postNewsToAllChannels } from '../telegram/bot.js';
import { NewsItem } from '../types/news.js';

export async function runOnce(): Promise<void> {
    const botToken = process.env.BOT_TOKEN;
    const channelsEnv = process.env.CHANNELS;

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

    const providers = getActiveProviders();
    if (providers.length === 0) {
        console.error(chalk.red('✗ Error: No active providers configured in .env file.'));
        return;
    }

    const articles: NewsItem[] = [];

    for (const provider of providers) {
        const spinner = ora(`Loading ${provider.name} sources...`).start();
        try {
            const providerArticles = await provider.fetch();
            articles.push(...providerArticles);
            spinner.succeed(`Loaded ${provider.name}`);
        } catch (err: any) {
            spinner.fail(`Failed to load ${provider.name}: ${err.message || err}`);
        }
    }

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
