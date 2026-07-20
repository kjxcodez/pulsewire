import axios from 'axios';
import Parser from 'rss-parser';
import { NewsItem, NewsProvider } from '../types/news.js';

const parser = new Parser();

export class RssProvider implements NewsProvider {
    readonly name = 'RSS';
    private feeds: string[];

    constructor(feeds: string[]) {
        this.feeds = feeds;
    }

    async fetch(): Promise<NewsItem[]> {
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
            const response = await axios.get(url, {
                timeout: 10000, // 10s timeout
                headers: {
                    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
                    'Accept': 'application/rss+xml, application/rdf+xml, application/atom+xml, application/xml, text/xml, */*'
                }
            });

            const xml = response.data;
            if (!xml || typeof xml !== 'string') {
                return [];
            }

            const feed = await parser.parseString(xml);
            if (!feed.items) {
                return [];
            }

            const sourceName = feed.title || new URL(url).hostname || 'RSS Feed';

            return feed.items
                .map((item) => {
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

                    const title = (item.title || 'No Title').trim();
                    
                    let description = (item.contentSnippet || item.content || item.summary || '').trim();
                    description = description.replace(/<[^>]*>/g, ''); // strip HTML

                    const link = (item.link || item.guid || '').trim();
                    const publishedAt = item.pubDate ? new Date(item.pubDate) : new Date();

                    const id = item.guid || link || title + publishedAt.getTime().toString();

                    return {
                        id,
                        title,
                        description,
                        url: link,
                        image,
                        source: sourceName,
                        publishedAt: isNaN(publishedAt.getTime()) ? new Date() : publishedAt,
                    };
                })
                .filter(item => item.url);
        } catch (error: any) {
            console.error(`[Error] Failed to fetch feed ${url}: ${error.message || error}`);
            return [];
        }
    }
}
