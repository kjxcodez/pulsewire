import { NewsItem, NewsProvider } from '../types/news.js';
import { createRssProvider } from '../providers/rss/index.js';
import { createGoogleNewsProvider } from '../providers/google-news/index.js';
import { createRedditProvider } from '../providers/reddit/index.js';
import { createYoutubeProvider } from '../providers/youtube/index.js';
import { createTelegramProvider } from '../providers/telegram/index.js';
import { createXProvider } from '../providers/x/index.js';

/**
 * Returns all registered news providers.
 */
export function getProviders(): NewsProvider[] {
    const providers: NewsProvider[] = [];

    // RSS Feed Provider
    const rssFeedsEnv = process.env.RSS_FEEDS;
    const rssUrls = (rssFeedsEnv || '')
        .split(',')
        .map(f => f.trim())
        .filter(Boolean);
    providers.push(createRssProvider(rssUrls));

    // Google News Provider
    const searchesEnv = process.env.RSS_SEARCHES;
    const searches = (searchesEnv || '')
        .split(',')
        .map(s => s.trim())
        .filter(Boolean);
    providers.push(createGoogleNewsProvider(searches));

    // Skeleton providers for extensibility
    providers.push(createRedditProvider());
    providers.push(createYoutubeProvider());
    providers.push(createTelegramProvider());
    providers.push(createXProvider());

    return providers;
}

/**
 * Aggregator: Fetches in parallel, merges, sorts by newest, and removes duplicate URLs.
 */
export async function aggregateNews(providers: NewsProvider[]): Promise<{
    articles: NewsItem[];
    providerStats: { name: string; count: number }[];
    totalErrors: number;
    totalFetched: number;
    duplicatesRemoved: number;
}> {
    const results = await Promise.allSettled(
        providers.map(async (provider) => {
            try {
                const items = await provider.fetch();
                return { name: provider.name, items, error: false };
            } catch (err: any) {
                console.error(`[Error] Provider "${provider.name}" failed: ${err.message || err}`);
                return { name: provider.name, items: [], error: true };
            }
        })
    );

    const mergedArticles: NewsItem[] = [];
    const providerStats: { name: string; count: number }[] = [];
    let totalErrors = 0;
    let totalFetched = 0;

    for (const res of results) {
        if (res.status === 'fulfilled') {
            const { name, items, error } = res.value;
            mergedArticles.push(...items);
            totalFetched += items.length;
            providerStats.push({ name, count: items.length });
            if (error) {
                totalErrors++;
            }
        } else {
            totalErrors++;
        }
    }

    // Sort by newest first (newest publication date first)
    const sorted = mergedArticles.sort((a, b) => b.publishedAt.getTime() - a.publishedAt.getTime());

    // Remove duplicate URLs
    const seenUrls = new Set<string>();
    const uniqueArticles: NewsItem[] = [];
    for (const item of sorted) {
        if (!seenUrls.has(item.url)) {
            seenUrls.add(item.url);
            uniqueArticles.push(item);
        }
    }

    const duplicatesRemoved = totalFetched - uniqueArticles.length;

    return {
        articles: uniqueArticles,
        providerStats,
        totalErrors,
        totalFetched,
        duplicatesRemoved
    };
}
