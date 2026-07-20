import { NewsItem, NewsProvider } from '../../types/news.js';

export function createYoutubeProvider(): NewsProvider {
    return {
        name: 'YouTube',
        async fetch(): Promise<NewsItem[]> {
            // TODO: Implement YouTube API integration in the future
            return [];
        }
    };
}
