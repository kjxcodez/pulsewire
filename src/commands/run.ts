import cron from 'node-cron';
import chalk from 'chalk';
import { runOnce, FetchOptions } from './once.js';

function getCronExpression(seconds: number): string {
    if (seconds <= 0) return '*/5 * * * *';
    
    if (seconds < 60) {
        return `*/${seconds} * * * * *`; // every N seconds
    }
    
    const minutes = Math.floor(seconds / 60);
    if (minutes < 60) {
        return `*/${minutes} * * * *`; // every N minutes
    }
    
    const hours = Math.floor(minutes / 60);
    return `0 */${hours} * * *`; // every N hours
}

export async function startCron(options: FetchOptions = {}): Promise<void> {
    const intervalSec = parseInt(process.env.POLL_INTERVAL || '300', 10);
    const cronExpression = getCronExpression(intervalSec);

    console.log(chalk.green(`✓ Starting news bot scheduler...`));
    console.log(chalk.blue(`ℹ Polling interval: ${intervalSec} seconds (cron: "${cronExpression}")`));

    // Run once immediately on start
    console.log(chalk.gray('\nExecuting initial fetch cycle...'));
    await runOnce(options);

    cron.schedule(cronExpression, async () => {
        console.log(chalk.gray(`\n[${new Date().toLocaleTimeString()}] Executing scheduled fetch cycle...`));
        await runOnce(options);
    });
}
