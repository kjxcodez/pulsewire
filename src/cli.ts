#!/usr/bin/env node
import 'dotenv/config';
import { Command } from 'commander';
import { runOnce } from './commands/once.js';
import { startCron } from './commands/run.js';
import { runTest } from './commands/test.js';
import { runClear } from './commands/clear.js';
import { runSources } from './commands/sources.js';
import {
    runWrite,
    runAI,
    runPublish,
    runDraft,
    runEdit,
    runResend,
    runHistory
} from './commands/manual.js';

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

program
    .command('write')
    .description('Interactive builder to write and format news drafts')
    .action(async () => {
        await runWrite();
    });

program
    .command('publish <file>')
    .description('Read, AI format, preview, and publish a news notes file')
    .action(async (file) => {
        await runPublish(file);
    });

program
    .command('draft [file]')
    .description('Generate a formatted AI news draft without sending')
    .action(async (file) => {
        await runDraft(file);
    });

program
    .command('ai')
    .description('Paste/pipe text and let AI format it into a Telegram post')
    .option('--style <style>', 'Generation mode: neutral, brief, or detailed', 'neutral')
    .action(async (options) => {
        await runAI(options);
    });

program
    .command('edit <id>')
    .description('Edit an existing draft before publishing')
    .action(async (id) => {
        await runEdit(id);
    });

program
    .command('resend <id>')
    .description('Republish a previously generated draft by ID')
    .action(async (id) => {
        await runResend(id);
    });

program
    .command('history')
    .description('Show recent manual posts history')
    .action(() => {
        runHistory();
    });

program.parse(process.argv);
