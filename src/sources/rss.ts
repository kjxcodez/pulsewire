import axios from 'axios';
import Parser from 'rss-parser';
import { NewsItem, NewsProvider } from '../types/news.js';

const parser = new Parser();

async function sleep(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Executes an HTTP GET request with retries and exponential backoff.
 */
async function getWithRetry(url: string, retries = 2, delay = 1000): Promise<any> {
    try {
        return await axios.get(url, {
            timeout: 10000, // 10s request timeout
            headers: {
                'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
                'Accept': 'application/rss+xml, application/rdf+xml, application/atom+xml, application/xml, text/xml, */*'
            }
        });
    } catch (error: any) {
        if (retries <= 0) {
            throw error;
        }
        console.warn(`[Warning] Request to ${url} failed: ${error.message || error}. Retrying in ${delay}ms...`);
        await sleep(delay);
        return getWithRetry(url, retries - 1, delay * 2);
    }
}

export class RssProvider implements NewsProvider {
    readonly name = 'RSS';
    readonly stats = {
        feedsChecked: 0,
        errors: 0
    };
    private feeds: string[];

    constructor(feeds: string[]) {
        this.feeds = feeds;
    }

    async fetch(): Promise<NewsItem[]> {
        this.stats.feedsChecked = 0;
        this.stats.errors = 0;
        
        const results: NewsItem[] = [];
        for (const url of this.feeds) {
            const trimmedUrl = url.trim();
            if (!trimmedUrl) continue;
            
            const items = await this.fetchFeed(trimmedUrl);
            results.push(...items);
        }
        return results;
    }

    private async fetchFeed(url: string): Promise<NewsItem[]> {
        try {
            const response = await getWithRetry(url);
            this.stats.feedsChecked++;

            const xml = response.data;
            if (!xml || typeof xml !== 'string') {
                this.stats.errors++;
                console.error(`[Error] Empty or invalid response from feed: ${url}`);
                return [];
            }

            let feed;
            try {
                feed = await parser.parseString(xml);
            } catch (parseError: any) {
                this.stats.errors++;
                console.error(`[Error] Failed to parse XML for feed ${url}: ${parseError.message || parseError}`);
                return [];
            }

            if (!feed.items) {
                return [];
            }

            const sourceName = feed.title || new URL(url).hostname || 'RSS Feed';

            const normalizedItems: NewsItem[] = [];
            for (const item of feed.items) {
                const title = (item.title || '').trim();
                const link = (item.link || item.guid || '').trim();

                // Validate article: skip if title or link is missing
                if (!title || !link) {
                    this.stats.errors++;
                    console.warn(`[Warning] Skipping malformed article (missing title or link) in feed: ${url}`);
                    continue;
                }

                // Validate URL structure
                try {
                    new URL(link);
                } catch {
                    this.stats.errors++;
                    console.warn(`[Warning] Skipping malformed article (invalid URL: "${link}") in feed: ${url}`);
                    continue;
                }

                let image: string | undefined = undefined;
                if (item.enclosure && item.enclosure.url) {
                    image = item.enclosure.url;
                } else {
                    const mediaContent = (item as any)['media:content'] || (item as any)['media:thumbnail'];
                    if (mediaContent) {
                        if (Array.isArray(mediaContent) && mediaContent.length > 0) {
                            image = mediaContent[0].$?.url || mediaContent[0].url;
                        } else if (mediaContent.$?.url) {
                            image = mediaContent.$?.url;
                        } else if (mediaContent.url) {
                            image = mediaContent.url;
                        }
                    }
                }

                let description = (item.contentSnippet || item.content || item.summary || '').trim();
                description = description.replace(/<[^>]*>/g, ''); // strip HTML

                const publishedAt = item.pubDate ? new Date(item.pubDate) : new Date();
                const id = item.guid || link || title + publishedAt.getTime().toString();

                normalizedItems.push({
                    id,
                    title,
                    description,
                    url: link,
                    image,
                    source: sourceName,
                    publishedAt: isNaN(publishedAt.getTime()) ? new Date() : publishedAt,
                });
            }

            return normalizedItems;
        } catch (error: any) {
            this.stats.errors++;
            console.error(`[Error] Failed to fetch feed ${url} after retries: ${error.message || error}`);
            return [];
        }
    }
}
