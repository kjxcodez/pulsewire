import { NewsItem, NewsProvider } from '../../types/news.js';

export function createXProvider(): NewsProvider {
    return {
        name: 'X',
        async fetch(): Promise<NewsItem[]> {
            // TODO: Implement X/Twitter API integration in the future
            return [];
        }
    };
}
