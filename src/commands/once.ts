import chalk from 'chalk';
import { getProviders, aggregateNews } from '../sources/index.js';
import { loadPostedUrls, savePostedUrl } from '../storage/posted.js';
import { postNewsToAllChannels } from '../telegram/bot.js';

const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

export async function runOnce(): Promise<void> {
    const botToken = process.env.BOT_TOKEN;
    const channelsEnv = process.env.CHANNELS;
    const keywordsEnv = process.env.KEYWORDS;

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

    const providers = getProviders();
    console.log(`Loaded ${providers.length} providers\n`);

    // Fetch news from all providers in parallel
    const { articles, providerStats, totalFetched, duplicatesRemoved } = await aggregateNews(providers);

    // Print stats per provider (only if they returned articles)
    for (const stat of providerStats) {
        if (stat.count > 0) {
            console.log(`${stat.name}`);
            console.log(`${stat.count} articles\n`);
        }
    }

    console.log(`Merged`);
    console.log(`${totalFetched} articles\n`);

    console.log(`Duplicates removed`);
    console.log(`${duplicatesRemoved}\n`);

    // Keyword filtering
    const keywords = (keywordsEnv || '')
        .split(',')
        .map(kw => kw.trim().toLowerCase())
        .filter(Boolean);

    const keywordMatchedArticles = articles.filter(article => {
        if (keywords.length === 0) return true;
        const title = article.title.toLowerCase();
        const description = article.description.toLowerCase();
        return keywords.some(kw => title.includes(kw) || description.includes(kw));
    });

    console.log(`Matched keywords`);
    console.log(`${keywordMatchedArticles.length}\n`);

    const postedUrls = loadPostedUrls();
    let postedCount = 0;
    let skippedCount = 0;

    // Process from oldest to newest to post in chronological order (reversing because aggregator sorts newest first)
    const toPost = [...keywordMatchedArticles].reverse();

    for (const article of toPost) {
        if (postedUrls.has(article.url)) {
            skippedCount++;
            continue;
        }

        const postResults = await postNewsToAllChannels(botToken, channels, article);
        let postedToAny = false;
        for (const res of postResults) {
            if (res.success) {
                postedToAny = true;
            }
        }

        if (postedToAny) {
            savePostedUrl(article.url);
            postedCount++;
            // Sleep for 1.5 seconds between posts to prevent Telegram rate-limiting (429 Too Many Requests)
            await sleep(1500);
        } else {
            skippedCount++;
        }
    }

    console.log(`Posted`);
    console.log(`${postedCount}\n`);

    console.log(`Skipped`);
    console.log(`${skippedCount}`);
}
