import { NewsItem, NewsProvider } from '../types/news.js';

export abstract class BaseProvider implements NewsProvider {
    abstract readonly name: string;
    
    readonly stats = {
        feedsChecked: 0,
        errors: 0
    };

    abstract fetch(): Promise<NewsItem[]>;

    /**
     * Executes a fetch operation safely, catching errors and tracking stats.
     */
    protected async safeFetch(fetchFn: () => Promise<NewsItem[]>): Promise<NewsItem[]> {
        try {
            return await fetchFn();
        } catch (error: any) {
            this.stats.errors++;
            console.error(`[Error] Provider "${this.name}" failed: ${error.message || error}`);
            return [];
        }
    }

    /**
     * Validates a parsed article item, normalizing values and checking URL structure.
     * Returns null if the item is malformed (e.g. missing title/link or invalid URL).
     */
    protected validateArticle(item: Partial<NewsItem>): NewsItem | null {
        const title = (item.title || '').trim();
        const url = (item.url || '').trim();

        if (!title || !url) {
            this.stats.errors++;
            console.warn(`[Warning] [${this.name}] Skipping malformed article (missing title or link)`);
            return null;
        }

        try {
            new URL(url);
        } catch {
            this.stats.errors++;
            console.warn(`[Warning] [${this.name}] Skipping malformed article (invalid URL: "${url}")`);
            return null;
        }

        let description = (item.description || '').trim();
        // Remove HTML tags from description if present
        description = description.replace(/<[^>]*>/g, '');

        const publishedAt = item.publishedAt && !isNaN(item.publishedAt.getTime())
            ? item.publishedAt
            : new Date();

        return {
            id: item.id || url,
            title,
            description,
            url,
            image: item.image,
            source: item.source || this.name,
            publishedAt
        };
    }
}
