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
        console.warn(`[Warning] [GoogleNews] Request failed: ${error.message || error}. Retrying in ${delay}ms...`);
        await sleep(delay);
        return getWithRetry(url, retries - 1, delay * 2);
    }
}

export function createGoogleNewsProvider(searches: string[]): NewsProvider {
    return {
        name: 'Google News',
        async fetch(): Promise<NewsItem[]> {
            const results: NewsItem[] = [];

            for (const query of searches) {
                const trimmedQuery = query.trim();
                if (!trimmedQuery) continue;

                const encodedQuery = encodeURIComponent(trimmedQuery);
                const url = `https://news.google.com/rss/search?q=${encodedQuery}`;

                try {
                    const response = await getWithRetry(url);
                    const xml = response.data;
                    if (!xml || typeof xml !== 'string') {
                        console.error(`[Error] [GoogleNews] Empty response for search query: ${trimmedQuery}`);
                        continue;
                    }

                    let feed;
                    try {
                        feed = await parser.parseString(xml);
                    } catch (parseError: any) {
                        console.error(`[Error] [GoogleNews] Failed to parse XML for query "${trimmedQuery}": ${parseError.message || parseError}`);
                        continue;
                    }

                    if (!feed.items) continue;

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
                            source: 'Google News',
                            author: item.creator,
                            publishedAt: isNaN(publishedAt.getTime()) ? new Date() : publishedAt,
                            tags: [trimmedQuery],
                            priority: 'normal',
                            providerReliability: 4
                        });
                    }
                } catch (error: any) {
                    console.error(`[Error] [GoogleNews] Failed to fetch search query "${trimmedQuery}": ${error.message || error}`);
                }
            }

            return results;
        }
    };
}
