import { NewsItem, NewsProvider } from '../../types/news.js';

export function createRedditProvider(): NewsProvider {
    return {
        name: 'Reddit',
        async fetch(): Promise<NewsItem[]> {
            // TODO: Implement Reddit API or RSS integration in the future
            return [];
        }
    };
}
