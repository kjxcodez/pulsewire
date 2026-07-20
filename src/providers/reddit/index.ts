import { NewsItem } from '../../types/news.js';
import { BaseProvider } from '../base.js';

export class RedditProvider extends BaseProvider {
    readonly name = 'Reddit';

    async fetch(): Promise<NewsItem[]> {
        return this.safeFetch(async () => {
            // SKELETON: Fetch trending news from Reddit
            return [];
        });
    }
}
