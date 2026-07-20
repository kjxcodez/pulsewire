import { NewsItem } from '../types/news.js';

/**
 * Formats a NewsItem into a Telegram post.
 * Limits the total length to respect Telegram limits (1024 for photo captions, 4096 for text messages).
 */
export function formatTelegramMessage(item: NewsItem, maxLength: number = 4096): string {
    const header = `🚨 BREAKING\n\n${item.title}\n\n`;
    const footer = `\n\n📰 Source:\n${item.source}\n\n🔗\n${item.url}\n\nGenerated automatically.`;

    const availableLength = maxLength - header.length - footer.length;

    let description = item.description;
    if (description.length > availableLength) {
        if (availableLength <= 3) {
            description = '';
        } else {
            description = description.substring(0, availableLength - 3) + '...';
        }
    }

    if (!description) {
        return `🚨 BREAKING\n\n${item.title}\n\n📰 Source:\n${item.source}\n\n🔗\n${item.url}\n\nGenerated automatically.`;
    }

    return `${header}${description}${footer}`;
}
