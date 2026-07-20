import { NewsItem } from '../../types/news.js';
import { BaseProvider } from '../base.js';

export class WebProvider extends BaseProvider {
    readonly name = 'Web Scraper';

    async fetch(): Promise<NewsItem[]> {
        return this.safeFetch(async () => {
            // SKELETON: Fetch trending news via direct Web scraping
            return [];
        });
    }
}
