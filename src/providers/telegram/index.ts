import { NewsItem, NewsProvider } from '../../types/news.js';

export function createTelegramProvider(): NewsProvider {
    return {
        name: 'Telegram',
        async fetch(): Promise<NewsItem[]> {
            // TODO: Implement Telegram Channel scraping or API integration in the future
            return [];
        }
    };
}
