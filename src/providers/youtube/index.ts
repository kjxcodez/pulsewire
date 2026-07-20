import { NewsItem } from '../../types/news.js';
import { BaseProvider } from '../base.js';

export class YoutubeProvider extends BaseProvider {
    readonly name = 'YouTube';

    async fetch(): Promise<NewsItem[]> {
        return this.safeFetch(async () => {
            // SKELETON: Fetch trending news from YouTube
            return [];
        });
    }
}
