import chalk from 'chalk';
import { clearPostedUrls } from '../storage/posted.js';

export function runClear(): void {
    try {
        clearPostedUrls();
        console.log(chalk.green('✓ Saved cache')); // Matching the requested message patterns
    } catch (err: any) {
        console.error(chalk.red(`✗ Failed to clear cache: ${err.message || err}`));
    }
}
