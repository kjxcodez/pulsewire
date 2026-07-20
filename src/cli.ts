#!/usr/bin/env node
import 'dotenv/config';
import { Command } from 'commander';
import { runOnce } from './commands/once.js';
import { startCron } from './commands/run.js';
import { runTest } from './commands/test.js';
import { runClear } from './commands/clear.js';
import { runSources } from './commands/sources.js';

const program = new Command();

program
    .name('news')
    .description('CLI Telegram news bot that fetches trending news and posts them to Telegram channels')
    .version('1.0.0');

program
    .command('once')
    .description('Run one fetch and post cycle')
    .action(async () => {
        await runOnce();
    });

program
    .command('run')
    .description('Start the cron scheduler to run fetch cycles repeatedly')
    .action(async () => {
        await startCron();
    });

program
    .command('test')
    .description('Send a test message to all configured channels')
    .action(async () => {
        await runTest();
    });

program
    .command('clear')
    .description('Clear all posted article URLs from local cache')
    .action(() => {
        runClear();
    });

program
    .command('sources')
    .description('Print all configured RSS feeds')
    .action(() => {
        runSources();
    });

program.parse(process.argv);
