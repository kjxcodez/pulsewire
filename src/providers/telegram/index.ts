import { NewsItem } from '../../types/news.js';
import { BaseProvider } from '../base.js';

export class TelegramProvider extends BaseProvider {
    readonly name = 'Telegram';

    async fetch(): Promise<NewsItem[]> {
        return this.safeFetch(async () => {
            // SKELETON: Fetch trending news from Telegram channels
            return [];
        });
    }
}
