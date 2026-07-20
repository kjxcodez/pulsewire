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

    let feedsChecked = 0;
    let articlesFetched = 0;
    let newArticlesCount = 0;
    let skippedDuplicates = 0;
    let telegramPosts = 0;
    let totalErrors = 0;

    const articles: NewsItem[] = [];

    for (const provider of providers) {
        const spinner = ora(`Loading ${provider.name} sources...`).start();
        try {
            const providerArticles = await provider.fetch();
            articles.push(...providerArticles);
            
            articlesFetched += providerArticles.length;
            if (provider.stats) {
                feedsChecked += provider.stats.feedsChecked;
                totalErrors += provider.stats.errors;
            } else {
                feedsChecked++;
            }
            
            spinner.succeed(`Loaded ${provider.name}`);
        } catch (err: any) {
            totalErrors++;
            spinner.fail(`Failed to load ${provider.name}: ${err.message || err}`);
        }
    }

    const postedUrls = loadPostedUrls();
    const seenUrlsInRun = new Set<string>();
    const toPost: NewsItem[] = [];

    // Filter duplicates both from posted database and within the same execution
    for (const article of articles) {
        if (postedUrls.has(article.url) || seenUrlsInRun.has(article.url)) {
            skippedDuplicates++;
            continue;
        }
        seenUrlsInRun.add(article.url);
        toPost.push(article);
    }

    newArticlesCount = toPost.length;

    console.log(chalk.green(`✓ Found ${newArticlesCount} new articles`));

    // Sort to post oldest first
    toPost.sort((a, b) => a.publishedAt.getTime() - b.publishedAt.getTime());

    for (const article of toPost) {
        const postResults = await postNewsToAllChannels(botToken, channels, article);
        
        let postedToAny = false;
        for (const res of postResults) {
            if (res.success) {
                console.log(chalk.green(`✓ Posted to ${res.channelId}`));
                telegramPosts++;
                postedToAny = true;
            } else {
                console.log(chalk.red(`✗ Failed to post to ${res.channelId}`));
                totalErrors++;
            }
        }

        if (postedToAny) {
            savePostedUrl(article.url);
            console.log(chalk.green('✓ Saved cache'));
        }
    }

    // Print summary at the end of every run
    console.log(chalk.bold('\n----------------------------------------'));
    console.log(chalk.bold(' RUN SUMMARY'));
    console.log(chalk.bold('----------------------------------------'));
    console.log(`Feeds checked:      ${feedsChecked}`);
    console.log(`Articles fetched:   ${articlesFetched}`);
    console.log(`New articles:       ${newArticlesCount}`);
    console.log(`Skipped duplicates: ${skippedDuplicates}`);
    console.log(`Telegram posts:     ${telegramPosts}`);
    console.log(`Errors:             ${totalErrors}`);
    console.log(chalk.bold('----------------------------------------'));
}
