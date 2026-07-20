import fs from 'fs';
import path from 'path';
import chalk from 'chalk';
import ora from 'ora';
import readline from 'readline/promises';
import { stdin as input, stdout as output } from 'process';
import { isatty } from 'tty';
import axios from 'axios';
import { formatTextWithAI, FormattedPost } from '../ai/client.js';
import { loadManualPosts, saveManualPost, ManualPost } from '../storage/manual.js';
import { escapeMarkdownV2 } from '../formatter/telegram.js';
import { splitMessage } from '../formatter/splitter.js';

let rlInstance: readline.Interface | null = null;

/**
 * Returns a readline interface. If process.stdin EOF has been reached,
 * opens a stream to the system TTY device (CON on Windows, /dev/tty on Unix)
 * to continue reading user input.
 */
export function getRl(forceTty = false): readline.Interface {
    if (forceTty) {
        if (rlInstance) {
            rlInstance.close();
        }
        try {
            const ttyPath = process.platform === 'win32' ? 'CON' : '/dev/tty';
            const ttyStream = fs.createReadStream(ttyPath);
            rlInstance = readline.createInterface({ input: ttyStream, output: process.stdout });
        } catch {
            rlInstance = readline.createInterface({ input, output });
        }
        return rlInstance;
    }

    if (!rlInstance) {
        rlInstance = readline.createInterface({ input, output });
    }
    return rlInstance;
}

export function closeRl() {
    if (rlInstance) {
        rlInstance.close();
        rlInstance = null;
    }
}

async function askQuestion(prompt: string, defaultValue = '', forceTty = false): Promise<string> {
    const rl = getRl(forceTty);
    const displayPrompt = defaultValue ? `${prompt} [${defaultValue}]: ` : `${prompt}: `;
    const answer = await rl.question(displayPrompt);
    return answer.trim() || defaultValue;
}

/**
 * Formats the final manual post message using the specified layout template.
 */
export function formatManualPostMessage(post: FormattedPost, template: string): string {
    const templateUpper = template.toUpperCase();
    const titleLine = `🚨 *${templateUpper}*\n\n*${escapeMarkdownV2(post.headline.trim())}*`;
    const bodyLine = post.body.trim() ? `\n\n${escapeMarkdownV2(post.body.trim())}` : '';
    
    let footer = '';
    if (post.source.trim()) {
        footer += `\n\n📰 *Source*\n${escapeMarkdownV2(post.source.trim())}`;
    }
    if (post.url.trim()) {
        footer += `\n\n🔗\n${escapeMarkdownV2(post.url.trim())}`;
    }
    if (post.tags && post.tags.length > 0) {
        const tagList = post.tags
            .map(t => `#${t.trim().replace(/\s+/g, '')}`)
            .join(' ');
        footer += `\n\n${escapeMarkdownV2(tagList)}`;
    }
    
    return `${titleLine}${bodyLine}${footer}`;
}

/**
 * Reads multi-line text from stdin. Handles both piped data and direct terminal input.
 */
async function readStdin(): Promise<string> {
    if (isatty(0)) {
        return new Promise((resolve) => {
            console.log(chalk.gray('(Type/Paste your text. Press Ctrl+D on macOS/Linux or Ctrl+Z on Windows to finish):'));
            let data = '';
            process.stdin.setEncoding('utf-8');
            const onData = (chunk: string) => { data += chunk; };
            process.stdin.on('data', onData);
            process.stdin.once('end', () => {
                process.stdin.off('data', onData);
                resolve(data);
            });
        });
    } else {
        return new Promise((resolve) => {
            let data = '';
            process.stdin.setEncoding('utf-8');
            process.stdin.on('data', (chunk) => { data += chunk; });
            process.stdin.once('end', () => {
                resolve(data);
            });
        });
    }
}

/**
 * Publishes the formatted post to the chosen Telegram channels, handling thread splitting.
 */
async function publishFlow(
    post: FormattedPost,
    imageUrl: string,
    template: string
): Promise<{ messageIds: string[]; channels: string[] } | null> {
    const botToken = process.env.BOT_TOKEN;
    const channelsEnv = process.env.CHANNELS;

    if (!botToken || !channelsEnv) {
        console.error(chalk.red('✗ Error: Telegram bot config (BOT_TOKEN, CHANNELS) missing in .env.'));
        return null;
    }

    const channels = channelsEnv.split(',').map(c => c.trim()).filter(Boolean);

    console.log(chalk.bold('\nDestination Channels:'));
    channels.forEach((ch, idx) => {
        console.log(`${idx + 1}. ${ch}`);
    });
    console.log(`${channels.length + 1}. All Channels`);

    const selection = await askQuestion(`Publish to [1-${channels.length + 1}]`, `${channels.length + 1}`, true);
    const selectedChannels: string[] = [];

    const parsedSelection = parseInt(selection, 10);
    if (isNaN(parsedSelection) || parsedSelection === channels.length + 1) {
        selectedChannels.push(...channels);
    } else if (parsedSelection >= 1 && parsedSelection <= channels.length) {
        selectedChannels.push(channels[parsedSelection - 1]);
    } else {
        console.log(chalk.red('✗ Invalid selection. Aborting.'));
        return null;
    }

    const formattedMsg = formatManualPostMessage(post, template);
    const chunks = splitMessage(formattedMsg, imageUrl ? 1024 : 4096, 4096);

    const spinner = ora('Publishing to Telegram...').start();
    const publishedIds: string[] = [];

    try {
        const baseUrl = `https://api.telegram.org/bot${botToken}`;

        for (const channelId of selectedChannels) {
            let firstMsgId = '';
            if (imageUrl) {
                const response = await axios.post(`${baseUrl}/sendPhoto`, {
                    chat_id: channelId,
                    photo: imageUrl,
                    caption: chunks[0],
                    parse_mode: 'MarkdownV2'
                }, { timeout: 15000 });
                firstMsgId = response.data?.result?.message_id?.toString() || '';
            } else {
                const response = await axios.post(`${baseUrl}/sendMessage`, {
                    chat_id: channelId,
                    text: chunks[0],
                    parse_mode: 'MarkdownV2'
                }, { timeout: 15000 });
                firstMsgId = response.data?.result?.message_id?.toString() || '';
            }

            if (firstMsgId) {
                publishedIds.push(firstMsgId);
            }

            // Post subsequent chunks linked in a thread
            for (let i = 1; i < chunks.length; i++) {
                const response = await axios.post(`${baseUrl}/sendMessage`, {
                    chat_id: channelId,
                    text: chunks[i],
                    parse_mode: 'MarkdownV2',
                    reply_to_message_id: firstMsgId ? parseInt(firstMsgId, 10) : undefined
                }, { timeout: 15000 });
                const subId = response.data?.result?.message_id?.toString() || '';
                if (subId) {
                    publishedIds.push(subId);
                }
            }
        }

        spinner.succeed(`Published to ${selectedChannels.length} channel(s)!`);
        return { messageIds: publishedIds, channels: selectedChannels };
    } catch (err: any) {
        const errMsg = err.response?.data?.description || err.message || err;
        spinner.fail(`Failed to publish: ${errMsg}`);
        return null;
    }
}

/**
 * Interactive Preview/Editor loop.
 */
async function previewAndEditLoop(
    post: FormattedPost,
    rawInput: string,
    imageUrl: string,
    style: 'neutral' | 'brief' | 'detailed',
    template: string,
    existingPostId?: string,
    draftOnly = false
): Promise<void> {
    const id = existingPostId || `post_${Date.now()}`;
    const createdAt = new Date().toISOString();

    while (true) {
        const formattedMsg = formatManualPostMessage(post, template);

        console.log(chalk.bold('\n--- DRAFT PREVIEW ---'));
        console.log(formattedMsg);
        if (imageUrl) {
            console.log(chalk.cyan(`\nImage URL: ${imageUrl}`));
        }
        console.log(chalk.bold('---------------------'));

        if (draftOnly) {
            // If in draft mode, save and exit
            const manualPost: ManualPost = {
                id,
                createdAt,
                updatedAt: new Date().toISOString(),
                rawInput,
                formattedPost: post,
                provider: process.env.AI_PROVIDER || 'gemini',
                model: process.env.AI_PROVIDER === 'openrouter' ? (process.env.OPENROUTER_MODEL || '') : (process.env.GEMINI_MODEL || ''),
                published: false,
                source: post.source,
                sourceUrl: post.url,
                imageUrl: imageUrl || undefined,
                tags: post.tags
            };
            saveManualPost(manualPost);
            console.log(chalk.green(`\n✓ Generated & saved draft with ID: ${id}`));
            break;
        }

        console.log('\nActions:');
        console.log('1. Edit headline');
        console.log('2. Edit body');
        console.log('3. Edit source');
        console.log('4. Edit URL');
        console.log('5. Edit tags');
        console.log('6. Regenerate formatting (using AI)');
        console.log('7. Publish');
        console.log('8. Save as draft & Exit');
        console.log('9. Cancel & Delete');

        const action = await askQuestion('Choose action [1-9]', '', true);

        if (action === '1') {
            post.headline = await askQuestion('New Headline', post.headline, true);
        } else if (action === '2') {
            console.log(chalk.gray('(Editing Body: Enter new text below)'));
            post.body = await askQuestion('New Body', post.body, true);
        } else if (action === '3') {
            post.source = await askQuestion('New Source', post.source, true);
        } else if (action === '4') {
            post.url = await askQuestion('New URL', post.url, true);
        } else if (action === '5') {
            const tagsInput = await askQuestion('New Tags (comma-separated)', post.tags.join(', '), true);
            post.tags = tagsInput.split(',').map(t => t.trim()).filter(Boolean);
        } else if (action === '6') {
            const spinner = ora('Regenerating formatting via AI...').start();
            try {
                const result = await formatTextWithAI(rawInput, style, template);
                post = result.post;
                spinner.succeed('Regenerated successfully!');
            } catch (err: any) {
                spinner.fail(`Failed to regenerate: ${err.message || err}`);
            }
        } else if (action === '7') {
            const publishedDetails = await publishFlow(post, imageUrl, template);
            if (publishedDetails) {
                const manualPost: ManualPost = {
                    id,
                    createdAt,
                    updatedAt: new Date().toISOString(),
                    rawInput,
                    formattedPost: post,
                    provider: process.env.AI_PROVIDER || 'gemini',
                    model: process.env.AI_PROVIDER === 'openrouter' ? (process.env.OPENROUTER_MODEL || '') : (process.env.GEMINI_MODEL || ''),
                    published: true,
                    telegramMessageId: publishedDetails.messageIds,
                    telegramChannel: publishedDetails.channels,
                    source: post.source,
                    sourceUrl: post.url,
                    imageUrl: imageUrl || undefined,
                    tags: post.tags
                };
                saveManualPost(manualPost);
                console.log(chalk.green('\n✓ Successfully published and saved to history!'));
                break;
            }
        } else if (action === '8') {
            const manualPost: ManualPost = {
                id,
                createdAt,
                updatedAt: new Date().toISOString(),
                rawInput,
                formattedPost: post,
                provider: process.env.AI_PROVIDER || 'gemini',
                model: process.env.AI_PROVIDER === 'openrouter' ? (process.env.OPENROUTER_MODEL || '') : (process.env.GEMINI_MODEL || ''),
                published: false,
                source: post.source,
                sourceUrl: post.url,
                imageUrl: imageUrl || undefined,
                tags: post.tags
            };
            saveManualPost(manualPost);
            console.log(chalk.green(`\n✓ Saved draft with ID: ${id}`));
            break;
        } else if (action === '9') {
            console.log(chalk.yellow('\nDraft discarded.'));
            break;
        }
    }
}

/**
 * Handles fallback flows if AI formatting fails.
 */
async function handleAIFailure(
    rawInput: string,
    style: 'neutral' | 'brief' | 'detailed',
    template: string,
    error: any
): Promise<FormattedPost | null> {
    console.error(chalk.red(`\n✗ AI formatting failed: ${error.message || error}`));
    console.log('\nFallback Options:');
    console.log('1. Retry formatting');
    console.log('2. Edit manually (start with blank fields)');
    console.log('3. Publish raw (use input text as body)');
    console.log('4. Cancel');

    const choice = await askQuestion('Choose option [1-4]', '', true);
    if (choice === '1') {
        const spinner = ora('Retrying AI formatting...').start();
        try {
            const result = await formatTextWithAI(rawInput, style, template);
            spinner.succeed('AI formatting completed!');
            return result.post;
        } catch (err) {
            spinner.fail();
            return handleAIFailure(rawInput, style, template, err);
        }
    } else if (choice === '2') {
        return {
            headline: 'Draft Headline',
            body: rawInput,
            source: '',
            url: '',
            tags: []
        };
    } else if (choice === '3') {
        return {
            headline: 'Manual Update',
            body: rawInput,
            source: '',
            url: '',
            tags: []
        };
    }
    return null;
}

/**
 * Commands Implementations
 */

export async function runWrite(): Promise<void> {
    try {
        console.log(chalk.bold('Interactive Manual Post Builder'));
        console.log(chalk.gray('Press Enter to skip any field.\n'));

        const headline = await askQuestion('Headline');
        const summary = await askQuestion('Summary/Body');
        const sourceName = await askQuestion('Source Name');
        const sourceUrl = await askQuestion('Source URL');
        const imageUrl = await askQuestion('Image URL (optional)');
        const location = await askQuestion('Location (optional)');
        const tagsInput = await askQuestion('Tags (optional, comma-separated)');
        const priority = await askQuestion('Priority (optional, e.g. High/Normal)', 'Normal');
        const additionalNotes = await askQuestion('Additional Notes (optional)');

        const tags = tagsInput.split(',').map(t => t.trim()).filter(Boolean);

        let rawInput = `Headline: ${headline}\n`;
        if (summary) rawInput += `Summary: ${summary}\n`;
        if (sourceName) rawInput += `Source: ${sourceName}\n`;
        if (sourceUrl) rawInput += `Source URL: ${sourceUrl}\n`;
        if (location) rawInput += `Location: ${location}\n`;
        if (priority) rawInput += `Priority: ${priority}\n`;
        if (additionalNotes) rawInput += `Additional Notes: ${additionalNotes}\n`;

        const style = 'neutral';
        const template = process.env.DEFAULT_TEMPLATE || 'update';

        const spinner = ora('Formatting with AI...').start();
        try {
            const result = await formatTextWithAI(rawInput, style, template);
            spinner.succeed('AI formatting completed!');
            await previewAndEditLoop(result.post, rawInput, imageUrl, style, template);
        } catch (err: any) {
            spinner.fail();
            const fallback = await handleAIFailure(rawInput, style, template, err);
            if (fallback) {
                await previewAndEditLoop(fallback, rawInput, imageUrl, style, template);
            }
        }
    } finally {
        closeRl();
    }
}

export async function runAI(options: { style?: string }): Promise<void> {
    try {
        const style = (options.style || 'neutral') as 'neutral' | 'brief' | 'detailed';
        const template = process.env.DEFAULT_TEMPLATE || 'update';

        console.log(chalk.bold('AI Formatting Assistant'));
        const rawInput = await readStdin();

        if (!rawInput.trim()) {
            console.error(chalk.red('✗ Error: Input is empty.'));
            return;
        }

        const spinner = ora('Formatting text with AI...').start();
        try {
            const result = await formatTextWithAI(rawInput, style, template);
            spinner.succeed('AI formatting completed!');
            await previewAndEditLoop(result.post, rawInput, '', style, template);
        } catch (err: any) {
            spinner.fail();
            const fallback = await handleAIFailure(rawInput, style, template, err);
            if (fallback) {
                await previewAndEditLoop(fallback, rawInput, '', style, template);
            }
        }
    } finally {
        closeRl();
    }
}

export async function runPublish(filePath: string): Promise<void> {
    try {
        const template = process.env.DEFAULT_TEMPLATE || 'update';

        if (!filePath) {
            console.error(chalk.red('✗ Error: File path is required.'));
            return;
        }

        const absolutePath = path.resolve(process.cwd(), filePath);
        if (!fs.existsSync(absolutePath)) {
            console.error(chalk.red(`✗ Error: File not found: ${filePath}`));
            return;
        }

        const rawInput = fs.readFileSync(absolutePath, 'utf-8');
        const spinner = ora(`Reading file and formatting with AI...`).start();

        try {
            const result = await formatTextWithAI(rawInput, 'neutral', template);
            spinner.succeed('AI formatting completed!');
            await previewAndEditLoop(result.post, rawInput, '', 'neutral', template);
        } catch (err: any) {
            spinner.fail();
            const fallback = await handleAIFailure(rawInput, 'neutral', template, err);
            if (fallback) {
                await previewAndEditLoop(fallback, rawInput, '', 'neutral', template);
            }
        }
    } finally {
        closeRl();
    }
}

export async function runDraft(filePath?: string): Promise<void> {
    try {
        const template = process.env.DEFAULT_TEMPLATE || 'update';
        let rawInput = '';

        if (filePath) {
            const absolutePath = path.resolve(process.cwd(), filePath);
            if (!fs.existsSync(absolutePath)) {
                console.error(chalk.red(`✗ Error: File not found: ${filePath}`));
                return;
            }
            rawInput = fs.readFileSync(absolutePath, 'utf-8');
        } else {
            console.log(chalk.bold('AI Draft Generator'));
            rawInput = await readStdin();
        }

        if (!rawInput.trim()) {
            console.error(chalk.red('✗ Error: Input is empty.'));
            return;
        }

        const spinner = ora('Generating formatted draft...').start();
        try {
            const result = await formatTextWithAI(rawInput, 'neutral', template);
            spinner.succeed('Draft generated!');
            await previewAndEditLoop(result.post, rawInput, '', 'neutral', template, undefined, true);
        } catch (err: any) {
            spinner.fail();
            console.error(chalk.red(`✗ AI Draft failed: ${err.message || err}`));
        }
    } finally {
        closeRl();
    }
}

export async function runEdit(id: string): Promise<void> {
    try {
        const posts = loadManualPosts();
        const post = posts.find(p => p.id === id);

        if (!post) {
            console.error(chalk.red(`✗ Error: Manual post draft with ID "${id}" not found.`));
            return;
        }

        const template = process.env.DEFAULT_TEMPLATE || 'update';
        console.log(chalk.bold(`Editing Draft [${id}]`));
        await previewAndEditLoop(post.formattedPost, post.rawInput, post.imageUrl || '', 'neutral', template, post.id);
    } finally {
        closeRl();
    }
}

export async function runResend(id: string): Promise<void> {
    try {
        const posts = loadManualPosts();
        const post = posts.find(p => p.id === id);

        if (!post) {
            console.error(chalk.red(`✗ Error: Post history with ID "${id}" not found.`));
            return;
        }

        const template = process.env.DEFAULT_TEMPLATE || 'update';
        console.log(chalk.bold(`Resending Post [${id}]: "${post.formattedPost.headline}"`));

        const publishedDetails = await publishFlow(post.formattedPost, post.imageUrl || '', template);
        if (publishedDetails) {
            post.published = true;
            post.telegramMessageId = publishedDetails.messageIds;
            post.telegramChannel = publishedDetails.channels;
            post.updatedAt = new Date().toISOString();
            saveManualPost(post);
            console.log(chalk.green('\n✓ Successfully republished!'));
        }
    } finally {
        closeRl();
    }
}

export function runHistory(): void {
    const posts = loadManualPosts();
    if (posts.length === 0) {
        console.log('No manual posting history found.');
        return;
    }

    console.log(chalk.bold('Manual Posting History:\n'));
    posts.forEach(post => {
        const status = post.published ? chalk.green('Published') : chalk.yellow('Draft');
        const dateStr = new Date(post.createdAt).toLocaleDateString();
        console.log(`[${chalk.cyan(post.id)}] ${dateStr} - ${chalk.bold(post.formattedPost.headline)} (${status})`);
        console.log(`      AI: ${post.provider} (${post.model}) | Channels: ${post.telegramChannel?.join(', ') || 'None'}`);
        if (post.imageUrl) {
            console.log(`      Image: ${post.imageUrl}`);
        }
        console.log();
    });
}
