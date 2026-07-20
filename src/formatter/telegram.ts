import { NewsItem } from '../types/news.js';

/**
 * Removes duplicate space/tab characters and limits consecutive newlines to maximum of 2.
 */
export function cleanWhitespace(text: string): string {
    if (!text) return '';
    return text
        .split('\n')
        .map(line => line.replace(/[ \t]+/g, ' ').trim())
        .join('\n')
        .replace(/\n{3,}/g, '\n\n')
        .trim();
}

/**
 * Removes tracking parameters (utm_*) from a URL.
 */
export function removeTrackingParams(urlStr: string): string {
    if (!urlStr) return '';
    try {
        const url = new URL(urlStr);
        const params = Array.from(url.searchParams.keys());
        for (const param of params) {
            if (param.toLowerCase().startsWith('utm_')) {
                url.searchParams.delete(param);
            }
        }
        return url.toString();
    } catch {
        return urlStr;
    }
}

/**
 * Escapes characters that have special meaning in Telegram's MarkdownV2.
 * The characters are: _ * [ ] ( ) ~ ` > # + - = | { } . ! \
 */
export function escapeMarkdownV2(text: string): string {
    if (!text) return '';
    return text.replace(/[\_\[\]\(\)\~\`\>\#\+\-\=\|\{\}\.\!\*\\]/g, '\\$&');
}

/**
 * Formats a NewsItem into a Telegram post using MarkdownV2.
 * Trim description to approximately 300 characters, shows source, publication time,
 * and escapes MarkdownV2 characters.
 */
export function formatTelegramMessage(item: NewsItem, maxLength: number = 4096): string {
    const cleanUrl = removeTrackingParams(item.url);
    const escapedUrl = cleanUrl.replace(/[)\\]/g, '\\$&');

    const escapedTitle = escapeMarkdownV2(cleanWhitespace(item.title));
    const escapedSource = escapeMarkdownV2(cleanWhitespace(item.source));
    
    const timeStr = item.publishedAt.toISOString().replace('T', ' ').substring(0, 16) + ' UTC';
    const escapedTime = escapeMarkdownV2(timeStr);

    const header = `🚨 *BREAKING*\n\n*${escapedTitle}*`;
    const footer = `\n\n📰 *Source:* ${escapedSource}\n📅 *Published:* ${escapedTime}\n\n🔗 [Read Full Article](${escapedUrl})`;

    let description = cleanWhitespace(item.description);
    if (description) {
        // Trim description to ~300 characters first
        if (description.length > 300) {
            description = description.substring(0, 297) + '...';
        }

        let escapedDesc = escapeMarkdownV2(description);

        // Double check total length compatibility with Telegram limits
        const totalLen = header.length + 4 + escapedDesc.length + footer.length; // +4 accounts for double newlines
        if (totalLen > maxLength) {
            const availableLength = maxLength - header.length - footer.length - 4;
            if (availableLength > 3) {
                description = description.substring(0, availableLength - 3) + '...';
                escapedDesc = escapeMarkdownV2(description);
            } else {
                escapedDesc = '';
            }
        }

        if (escapedDesc) {
            return `${header}\n\n${escapedDesc}${footer}`;
        }
    }

    return `${header}${footer}`;
}
