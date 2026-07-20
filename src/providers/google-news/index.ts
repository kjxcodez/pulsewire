import { NewsItem } from '../../types/news.js';
import { BaseProvider } from '../base.js';

export class GoogleNewsProvider extends BaseProvider {
    readonly name = 'Google News';

    async fetch(): Promise<NewsItem[]> {
        return this.safeFetch(async () => {
            // SKELETON: Fetch trending news from Google News API
            return [];
        });
    }
}
