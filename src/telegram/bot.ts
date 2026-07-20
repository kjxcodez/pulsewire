import axios from 'axios';
import { NewsItem } from '../types/news.js';
import { formatTelegramMessage } from '../formatter/telegram.js';

/**
 * Posts a single NewsItem to a specific Telegram channel.
 * Uses sendPhoto if an image is present, falling back to sendMessage if photo upload fails or has no image.
 */
export async function postToChannel(token: string, channelId: string, item: NewsItem): Promise<boolean> {
    const baseUrl = `https://api.telegram.org/bot${token}`;

    if (item.image) {
        try {
            const caption = formatTelegramMessage(item, 1024);
            await axios.post(`${baseUrl}/sendPhoto`, {
                chat_id: channelId,
                photo: item.image,
                caption: caption,
                parse_mode: 'MarkdownV2'
            }, { timeout: 10000 });
            return true;
        } catch (error: any) {
            const errMsg = error.response?.data?.description || error.message || error;
            console.error(`[Warning] Failed to send photo to ${channelId} for "${item.title}". Falling back to text message. Error: ${errMsg}`);
            // Fallback to text message
        }
    }

    try {
        const text = formatTelegramMessage(item, 4096);
        await axios.post(`${baseUrl}/sendMessage`, {
            chat_id: channelId,
            text: text,
            parse_mode: 'MarkdownV2'
        }, { timeout: 10000 });
        return true;
    } catch (error: any) {
        const errMsg = error.response?.data?.description || error.message || error;
        console.error(`[Error] Failed to send text message to ${channelId} for "${item.title}". Error: ${errMsg}`);
        return false;
    }
}

/**
 * Posts a NewsItem to all configured channels.
 * Isolation ensures that failure in one channel doesn't crash or block posting to other channels.
 */
export async function postNewsToAllChannels(token: string, channels: string[], item: NewsItem): Promise<{ channelId: string; success: boolean }[]> {
    const results = [];
    for (const channelId of channels) {
        const success = await postToChannel(token, channelId, item);
        results.push({ channelId, success });
    }
    return results;
}

/**
 * Sends a simple test message to all channels.
 */
export async function sendTestMessage(token: string, channels: string[]): Promise<{ channelId: string; success: boolean }[]> {
    const results = [];
    const baseUrl = `https://api.telegram.org/bot${token}`;
    for (const channelId of channels) {
        try {
            await axios.post(`${baseUrl}/sendMessage`, {
                chat_id: channelId,
                text: `🚨 TEST MESSAGE\n\nYour Telegram News Bot is configured correctly!\n\nGenerated automatically.`
            }, { timeout: 10000 });
            results.push({ channelId, success: true });
        } catch (error: any) {
            const errMsg = error.response?.data?.description || error.message || error;
            console.error(`[Error] Failed to send test message to ${channelId}. Error: ${errMsg}`);
            results.push({ channelId, success: false });
        }
    }
    return results;
}
