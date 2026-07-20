import chalk from 'chalk';
import { sendTestMessage } from '../telegram/bot.js';

export async function runTest(): Promise<void> {
    const botToken = process.env.BOT_TOKEN;
    const channelsEnv = process.env.CHANNELS;

    if (!botToken) {
        console.error(chalk.red('✗ Error: BOT_TOKEN is not configured in .env file.'));
        return;
    }

    const channels = (channelsEnv || '')
        .split(',')
        .map(c => c.trim())
        .filter(Boolean);

    if (channels.length === 0) {
        console.error(chalk.red('✗ Error: CHANNELS is not configured in .env file.'));
        return;
    }

    console.log(chalk.gray(`Sending test message to ${channels.length} channel(s)...`));
    const results = await sendTestMessage(botToken, channels);

    for (const res of results) {
        if (res.success) {
            console.log(chalk.green(`✓ Posted to ${res.channelId}`));
        } else {
            console.log(chalk.red(`✗ Failed to post to ${res.channelId}`));
        }
    }
}
