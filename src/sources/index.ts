import { NewsProvider } from '../types/news.js';
import { RssProvider } from '../providers/rss/index.js';

/**
 * Returns list of active news providers initialized from the environment.
 * The rest of the application interacts only with this abstract list.
 */
export function getActiveProviders(): NewsProvider[] {
    const providers: NewsProvider[] = [];

    // RSS Feed Provider
    const rssFeedsEnv = process.env.RSS_FEEDS;
    const rssUrls = (rssFeedsEnv || '')
        .split(',')
        .map(f => f.trim())
        .filter(Boolean);

    if (rssUrls.length > 0) {
        providers.push(new RssProvider(rssUrls));
    }

    // Additional pluggable providers can be added here in the future

    return providers;
}
