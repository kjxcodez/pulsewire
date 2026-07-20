import fs from 'fs';
import path from 'path';
import chalk from 'chalk';
import { getProviders } from '../sources/index.js';
import {
    isProcessed,
    saveProcessedArticle,
    generateFingerprint,
    ProcessedArticle
} from '../storage/posted.js';
import {
    postNewsToAllChannels,
    postFormattedMessageToChannel
} from '../telegram/bot.js';
import {
    validateAIConfig,
    formatTextWithAI
} from '../ai/client.js';
import {
    formatManualPostMessage
} from './manual.js';
import {
    getLocalDate,
    getCurrentLocalParts,
    parseAroundTime,
    parseDurationToMs
} from '../utils/time.js';
import {
    saveRunReport,
    saveRunCache,
    getLatestSuccessfulRunTime,
    RunReport
} from '../storage/runs.js';
import { NewsItem } from '../types/news.js';

export { getLocalDate, getCurrentLocalParts };

const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

export interface FetchOptions {
    today?: boolean;
    last?: string;
    sinceLastRun?: boolean;
    around?: string;
    window?: string;
    from?: string;
    to?: string;
    all?: boolean;
}

export interface EventProfile {
    name: string;
    description: string;
    keywords: string[];
    excludedKeywords: string[];
}

function loadEventProfile(): EventProfile {
    const configPath = path.resolve(process.cwd(), 'config', 'event.json');
    if (!fs.existsSync(configPath)) {
        return { name: 'Default', description: '', keywords: [], excludedKeywords: [] };
    }
    try {
        return JSON.parse(fs.readFileSync(configPath, 'utf-8'));
    } catch {
        return { name: 'Default', description: '', keywords: [], excludedKeywords: [] };
    }
}

function escapeRegex(str: string): string {
    return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function matchKeyword(text: string, keyword: string): boolean {
    const escaped = escapeRegex(keyword);
    const startBoundary = /^[a-zA-Z0-9]/.test(keyword) ? '\\b' : '';
    const endBoundary = /[a-zA-Z0-9]$/.test(keyword) ? '\\b' : '';
    const regex = new RegExp(startBoundary + escaped + endBoundary, 'i');
    return regex.test(text);
}

function getFilterTimeRange(options: FetchOptions): { start: Date, end: Date, modeName: string } {
    const parts = getCurrentLocalParts();
    
    let start: Date;
    let end: Date = new Date();
    let modeName = 'today';

    if (options.all) {
        start = new Date(0);
        end = new Date(9999999999999);
        modeName = 'all';
    } else if (options.sinceLastRun || (process.env.FETCH_MODE === 'since-last-run' && !options.today && !options.last && !options.around && !options.from)) {
        start = getLatestSuccessfulRunTime();
        modeName = 'since-last-run';
    } else if (options.around) {
        const aroundTime = parseAroundTime(options.around);
        const windowMs = parseDurationToMs(options.window || '30m');
        start = new Date(aroundTime.getTime() - windowMs);
        end = new Date(aroundTime.getTime() + windowMs);
        modeName = `around_${options.around}`;
    } else if (options.from || options.to) {
        start = options.from ? parseAroundTime(options.from) : getLocalDate(parts.year, parts.month, parts.day, 0, 0, 0);
        end = options.to ? parseAroundTime(options.to) : new Date();
        modeName = 'custom_range';
    } else if (options.last || (process.env.FETCH_MODE === 'last' && !options.today)) {
        const duration = options.last || process.env.FETCH_WINDOW || '24h';
        const ms = parseDurationToMs(duration);
        start = new Date(Date.now() - ms);
        modeName = `last_${duration}`;
    } else {
        // Default: Today
        start = getLocalDate(parts.year, parts.month, parts.day, 0, 0, 0);
        end = getLocalDate(parts.year, parts.month, parts.day, 23, 59, 59);
        modeName = 'today';
    }

    return { start, end, modeName };
}

const priorityWeight = {
    breaking: 4,
    high: 3,
    normal: 2,
    low: 1
};

export async function runOnce(options: FetchOptions = {}): Promise<void> {
    const runTimestamp = new Date().toISOString().replace(/:/g, '-').split('.')[0];
    const runId = 'run_' + Date.now().toString().slice(-6);
    const startedAt = new Date().toISOString();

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

    // Determine target time window
    const { start, end, modeName } = getFilterTimeRange(options);

    // Load configuration profiles
    const eventProfile = loadEventProfile();
    console.log(chalk.blue(`ℹ Event profile: "${eventProfile.name}"`));
    console.log(chalk.gray(`Time range: ${start.toISOString()} to ${end.toISOString()}\n`));

    const providers = getProviders();
    const rawArticlesByProvider: Record<string, NewsItem[]> = {};
    let totalFetched = 0;
    const errors: string[] = [];

    // 1. Fetch Raw Articles
    for (const provider of providers) {
        console.log(provider.name);
        try {
            const items = await provider.fetch();
            rawArticlesByProvider[provider.name] = items;
            totalFetched += items.length;
            console.log(`${items.length} fetched\n`);
        } catch (err: any) {
            const errMsg = err.message || err;
            console.error(chalk.red(`[Error] Provider "${provider.name}" failed: ${errMsg}\n`));
            rawArticlesByProvider[provider.name] = [];
            errors.push(`Provider "${provider.name}" failed: ${errMsg}`);
        }
    }

    const allFetched = Object.values(rawArticlesByProvider).flat();

    // 2. Time Filter
    const timeFiltered = allFetched.filter(article => {
        const pubDate = new Date(article.publishedAt);
        return pubDate >= start && pubDate <= end;
    });
    console.log(`After time filter\n${timeFiltered.length}\n`);

    // 3. Relevance/Keyword Filter
    const keywordMatched = timeFiltered.filter(article => {
        if (!eventProfile.keywords || eventProfile.keywords.length === 0) return true;
        
        const text = [
            article.title,
            article.description,
            ...(article.tags || []),
            article.source
        ].join(' ').toLowerCase();

        if (eventProfile.excludedKeywords && eventProfile.excludedKeywords.length > 0) {
            const hasExcluded = eventProfile.excludedKeywords.some(kw => {
                const kwTrim = kw.trim();
                return kwTrim && matchKeyword(text, kwTrim);
            });
            if (hasExcluded) return false;
        }

        return eventProfile.keywords.some(kw => {
            const kwTrim = kw.trim();
            return kwTrim && matchKeyword(text, kwTrim);
        });
    });
    console.log(`After keyword filter\n${keywordMatched.length}\n`);

    // 4. Deduplication (cross-provider inside this execution)
    const uniqueArticles: NewsItem[] = [];
    const seenFingerprints = new Set<string>();
    let duplicatesRemoved = 0;

    for (const article of keywordMatched) {
        const fingerprint = generateFingerprint(article);
        if (seenFingerprints.has(fingerprint)) {
            duplicatesRemoved++;
        } else {
            seenFingerprints.add(fingerprint);
            uniqueArticles.push(article);
        }
    }
    console.log(`Duplicates removed\n${duplicatesRemoved}\n`);

    // 5. Already Published Check (database cache comparison)
    const toPublish: NewsItem[] = [];
    let alreadyPublishedCount = 0;

    for (const article of uniqueArticles) {
        const fingerprint = generateFingerprint(article);
        if (isProcessed(fingerprint, article.url)) {
            alreadyPublishedCount++;
        } else {
            toPublish.push(article);
        }
    }
    console.log(`Already published\n${alreadyPublishedCount}\n`);

    // 6. Priority Sort
    const sorted = [...toPublish].sort((a, b) => {
        const dateA = new Date(a.publishedAt).getTime();
        const dateB = new Date(b.publishedAt).getTime();
        if (dateB !== dateA) {
            return dateB - dateA;
        }

        const weightA = priorityWeight[a.priority || 'normal'] || 2;
        const weightB = priorityWeight[b.priority || 'normal'] || 2;
        if (weightB !== weightA) {
            return weightB - weightA;
        }

        const relA = a.providerReliability ?? 1;
        const relB = b.providerReliability ?? 1;
        return relB - relA;
    });

    // 7. AI Formatting & Publishing
    console.log(`Publishing\n${sorted.length}\n`);

    let publishedCount = 0;
    let skippedCount = 0;

    // Post in chronological order (oldest first)
    const postOrder = [...sorted].reverse();

    for (const article of postOrder) {
        const fingerprint = generateFingerprint(article);
        let publishedMessageIds: string[] = [];
        let success = false;

        const aiConfigCheck = validateAIConfig();
        if (aiConfigCheck.valid) {
            try {
                const rawInput = `Title: ${article.title}\nDescription: ${article.description}\nSource: ${article.source}\nURL: ${article.url}`;
                const templateVal = article.priority === 'breaking' ? 'breaking' : 'update';
                const aiResult = await formatTextWithAI(rawInput, 'neutral', templateVal);
                
                let hasAnySuccess = false;
                for (const channelId of channels) {
                    const formattedText = formatManualPostMessage(aiResult.post, templateVal);
                    const postRes = await postFormattedMessageToChannel(botToken, channelId, formattedText, article.image);
                    if (postRes.success) {
                        hasAnySuccess = true;
                        publishedMessageIds.push(...postRes.messageIds);
                    }
                }
                success = hasAnySuccess;
            } catch (err: any) {
                const errMsg = err.message || err;
                console.warn(chalk.yellow(`[Warning] AI Formatting failed: ${errMsg}. Falling back to standard message.`));
                const postResults = await postNewsToAllChannels(botToken, channels, article);
                success = postResults.some(r => r.success);
            }
        } else {
            const postResults = await postNewsToAllChannels(botToken, channels, article);
            success = postResults.some(r => r.success);
        }

        if (success) {
            const processed: ProcessedArticle = {
                fingerprint,
                url: article.url,
                title: article.title,
                publishedAt: article.publishedAt.toISOString(),
                provider: article.source,
                telegramMessageId: publishedMessageIds,
                postedAt: new Date().toISOString()
            };
            saveProcessedArticle(processed);
            publishedCount++;
            await sleep(1500);
        } else {
            skippedCount++;
        }
    }

    console.log(`Completed`);

    // 8. Save Reports
    const completedAt = new Date().toISOString();
    const report: RunReport = {
        id: runId,
        startedAt,
        completedAt,
        mode: modeName,
        providers: providers.map(p => p.name),
        articlesFetched: totalFetched,
        articlesAfterTimeFilter: timeFiltered.length,
        articlesAfterKeywordFilter: keywordMatched.length,
        duplicatesRemoved,
        published: publishedCount,
        skipped: skippedCount,
        errors
    };

    saveRunReport(report, runTimestamp);
    saveRunCache(runTimestamp, rawArticlesByProvider, keywordMatched, postOrder, report);
}
