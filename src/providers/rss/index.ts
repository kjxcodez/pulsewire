import axios from 'axios';
import Parser from 'rss-parser';
import { NewsItem, NewsProvider } from '../../types/news.js';

const parser = new Parser();

async function sleep(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
}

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
        console.warn(`[Warning] [RSS] Request to ${url} failed: ${error.message || error}. Retrying in ${delay}ms...`);
        await sleep(delay);
        return getWithRetry(url, retries - 1, delay * 2);
    }
}

export function createRssProvider(feeds: string[]): NewsProvider {
    return {
        name: 'RSS',
        async fetch(): Promise<NewsItem[]> {
            const results: NewsItem[] = [];

            for (const url of feeds) {
                const trimmedUrl = url.trim();
                if (!trimmedUrl) continue;

                try {
                    const response = await getWithRetry(trimmedUrl);
                    const xml = response.data;
                    if (!xml || typeof xml !== 'string') {
                        console.error(`[Error] [RSS] Empty response from feed: ${trimmedUrl}`);
                        continue;
                    }

                    let feed;
                    try {
                        feed = await parser.parseString(xml);
                    } catch (parseError: any) {
                        console.error(`[Error] [RSS] Failed to parse XML for feed ${trimmedUrl}: ${parseError.message || parseError}`);
                        continue;
                    }

                    if (!feed.items) continue;

                    const sourceName = feed.title || new URL(trimmedUrl).hostname || 'RSS Feed';

                    for (const item of feed.items) {
                        const title = (item.title || '').trim();
                        const link = (item.link || item.guid || '').trim();

                        if (!title || !link) continue;

                        try {
                            new URL(link);
                        } catch {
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

                        const publishedAt = item.pubDate ? new Date(item.pubDate) : new Date();

                        // Clean HTML tags from description
                        let description = (item.contentSnippet || item.content || item.summary || '').trim();
                        description = description.replace(/<[^>]*>/g, '');

                        results.push({
                            id: item.guid || link,
                            title,
                            description,
                            url: link,
                            image,
                            source: sourceName,
                            author: item.creator,
                            publishedAt: isNaN(publishedAt.getTime()) ? new Date() : publishedAt,
                            tags: Array.isArray(item.categories)
                                ? item.categories.map((c: any) => typeof c === 'string' ? c : c?._ || '')
                                : [],
                            priority: 'normal',
                            providerReliability: 5
                        });
                    }
                } catch (error: any) {
                    console.error(`[Error] [RSS] Failed to fetch feed ${trimmedUrl}: ${error.message || error}`);
                }
            }

            return results;
        }
    };
}
