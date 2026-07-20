import fs from 'fs';
import path from 'path';
import chalk from 'chalk';
import ora from 'ora';
import readline from 'readline/promises';
import { stdin as input, stdout as output } from 'process';
import { isatty } from 'tty';
import axios from 'axios';
import { formatTextWithAI, validateAIConfig, FormattedPost } from '../ai/client.js';
import { loadManualPosts, saveManualPost, ManualPost } from '../storage/manual.js';
import { escapeMarkdownV2 } from '../formatter/telegram.js';
import { splitMessage } from '../formatter/splitter.js';

let rlInstance: readline.Interface | null = null;

/**
 * Returns a single, shared readline interface.
 * Reuses the same instance across all prompts to avoid closing and reopening process.stdin,
 * preventing CON open errors on Windows.
 */
export function getRl(): readline.Interface {
    if (!rlInstance) {
        rlInstance = readline.createInterface({ input, output });
    }
    return rlInstance;
}

/**
 * Closes the shared readline interface. Called only when the command finishes.
 */
export function closeRl() {
    if (rlInstance) {
        rlInstance.close();
        rlInstance = null;
    }
}

async function askQuestion(prompt: string, defaultValue = ''): Promise<string> {
    const rl = getRl();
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
 * In terminal mode, reads until 'END' or 'CANCEL' is input on a new line.
 */
async function collectMultilineInput(): Promise<string | null> {
    if (!isatty(0)) {
        return new Promise((resolve) => {
            let data = '';
            process.stdin.setEncoding('utf-8');
            const onData = (chunk: string) => { data += chunk; };
            process.stdin.on('data', onData);
            process.stdin.once('end', () => {
                process.stdin.off('data', onData);
                resolve(data);
            });
        });
    }

    console.log(chalk.bold('\nAI Publishing Assistant'));
    console.log('Paste or type your update below.');
    console.log('\nFinish by typing:\n' + chalk.green('END'));
    console.log('Cancel by typing:\n' + chalk.red('CANCEL') + '\n');

    const lines: string[] = [];
    const rl = getRl();

    return new Promise((resolve) => {
        const onLine = (line: string) => {
            const trimmed = line.trim();
            if (trimmed === 'END') {
                rl.off('line', onLine);
                resolve(lines.join('\n'));
            } else if (trimmed === 'CANCEL') {
                rl.off('line', onLine);
                resolve(null);
            } else {
                lines.push(line);
            }
        };
        rl.on('line', onLine);
    });
}

/**
 * Logs a highly descriptive error summary for API failures, including debug status fields.
 */
export function logDetailedAIError(error: any) {
    const provider = (process.env.AI_PROVIDER || 'gemini').toUpperCase();
    const model = provider === 'OPENROUTER' 
        ? (process.env.OPENROUTER_MODEL || 'google/gemini-2.5-flash')
        : (process.env.GEMINI_MODEL || 'gemini-2.5-flash');

    const statusCode = error.response?.status;
    const errorBody = error.response?.data;
    const isNetworkError = !error.response;

    console.log(chalk.red(`\n✗ ${provider} returned ${statusCode || 'Error'}`));

    if (isNetworkError) {
        console.log(chalk.bold('\nReason:'));
        if (error.code === 'ECONNABORTED') {
            console.log('Connection timeout occurred. The request took longer than 20 seconds.');
        } else if (error.code === 'ENOTFOUND' || error.code === 'EAI_AGAIN') {
            console.log('DNS failure. Could not resolve provider host.');
        } else {
            console.log(`Network failure: ${error.message || error}`);
        }
        console.log(chalk.bold('\nSuggestion:'));
        console.log('Please check your internet connection and verify the provider endpoint.');
        return;
    }

    console.log(chalk.bold('\nReason:'));
    let reason = 'API request failed';
    let suggestion = 'Verify your environment configuration';

    if (statusCode === 401) {
        reason = 'Unauthorized. Invalid API Key.';
        suggestion = `Check and verify your ${provider === 'GEMINI' ? 'GEMINI_API_KEY' : 'OPENROUTER_API_KEY'} in .env.`;
    } else if (statusCode === 403) {
        reason = 'Forbidden. The requested operation is blocked or the API is disabled.';
        suggestion = 'Ensure your billing is active or the API has permission/enabled state in your developer console.';
    } else if (statusCode === 404) {
        reason = 'Model not found or wrong API endpoint.';
        suggestion = provider === 'OPENROUTER'
            ? 'Verify OPENROUTER_MODEL or OPENROUTER_BASE_URL (if customized).'
            : 'Verify GEMINI_MODEL (e.g. gemini-2.5-flash).';
    } else if (statusCode === 408) {
        reason = 'Request Timeout.';
        suggestion = 'The API server timed out processing the request. Try again.';
    } else if (statusCode === 429) {
        reason = 'Rate limit exceeded (Too Many Requests).';
        suggestion = 'Wait a moment before retrying or upgrade your API plan.';
    } else if (statusCode >= 500) {
        reason = 'Internal server error from AI provider.';
        suggestion = 'The provider server encountered an issue. Please try again later.';
    }

    console.log(reason);
    console.log(chalk.bold('\nCurrent Model:'));
    console.log(model);
    console.log(chalk.bold('\nSuggestion:'));
    console.log(suggestion);

    // Provider Debug Mode
    if (process.env.DEBUG === 'true') {
        console.log(chalk.bold('\n--- DEBUG INFO ---'));
        console.log(`Provider:     ${provider}`);
        console.log(`Model:        ${model}`);
        console.log(`Endpoint:     ${error.config?.url}`);
        console.log(`Status Code:  ${statusCode}`);
        console.log('Response Body:');
        console.log(JSON.stringify(errorBody, null, 2));
        console.log('------------------');
    }
}

/**
 * Unified workflow processor: runs the AI formatter and transitions to preview/editor.
 */
async function processAIFormattingWorkflow(
    rawInput: string,
    imageUrl: string,
    style: 'neutral' | 'brief' | 'detailed',
    template: string,
    existingPostId?: string,
    draftOnly = false
): Promise<void> {
    const provider = (process.env.AI_PROVIDER || 'gemini').toUpperCase();
    const spinner = ora(`Sending to ${provider}...`).start();

    try {
        const result = await formatTextWithAI(rawInput, style, template);
        spinner.succeed('AI formatting completed!');
        await previewAndEditLoop(result.post, rawInput, imageUrl, style, template, existingPostId, draftOnly);
    } catch (err: any) {
        spinner.fail();
        await handleAIFailure(rawInput, style, template, imageUrl, err, existingPostId, draftOnly);
    }
}

/**
 * Error recovery fallback options.
 */
async function handleAIFailure(
    rawInput: string,
    style: 'neutral' | 'brief' | 'detailed',
    template: string,
    imageUrl: string,
    error: any,
    existingPostId?: string,
    draftOnly = false
): Promise<void> {
    logDetailedAIError(error);

    console.log('\nAI formatting failed. Choose an option:');
    console.log('1. Retry AI');
    console.log('2. Edit manually');
    console.log('3. Publish raw');
    console.log('4. Cancel');

    const choice = await askQuestion('Choose option [1-4]');
    if (choice === '1') {
        await processAIFormattingWorkflow(rawInput, imageUrl, style, template, existingPostId, draftOnly);
    } else if (choice === '2') {
        const manualPost: FormattedPost = {
            headline: 'Draft Headline',
            body: rawInput,
            source: '',
            url: '',
            tags: []
        };
        await previewAndEditLoop(manualPost, rawInput, imageUrl, style, template, existingPostId, draftOnly);
    } else if (choice === '3') {
        const rawPost: FormattedPost = {
            headline: 'Raw Update',
            body: rawInput,
            source: '',
            url: '',
            tags: []
        };
        await previewAndEditLoop(rawPost, rawInput, imageUrl, style, template, existingPostId, draftOnly);
    } else {
        console.log(chalk.yellow('\nCancelled.'));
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

    const selection = await askQuestion(`Publish to [1-${channels.length + 1}]`, `${channels.length + 1}`);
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

        const action = await askQuestion('Choose action [1-9]');

        if (action === '1') {
            post.headline = await askQuestion('New Headline', post.headline);
        } else if (action === '2') {
            console.log(chalk.gray('(Editing Body: Enter new text below)'));
            post.body = await askQuestion('New Body', post.body);
        } else if (action === '3') {
            post.source = await askQuestion('New Source', post.source);
        } else if (action === '4') {
            post.url = await askQuestion('New URL', post.url);
        } else if (action === '5') {
            const tagsInput = await askQuestion('New Tags (comma-separated)', post.tags.join(', '));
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
 * Commands Implementations
 */

export async function runWrite(): Promise<void> {
    const configCheck = validateAIConfig();
    if (!configCheck.valid) {
        console.error(chalk.red(`\n✗ Configuration Error: ${configCheck.error}`));
        return;
    }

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

        await processAIFormattingWorkflow(rawInput, imageUrl, style, template);
    } finally {
        closeRl();
    }
}

export async function runAI(options: { style?: string }): Promise<void> {
    const configCheck = validateAIConfig();
    if (!configCheck.valid) {
        console.error(chalk.red(`\n✗ Configuration Error: ${configCheck.error}`));
        return;
    }

    try {
        const style = (options.style || 'neutral') as 'neutral' | 'brief' | 'detailed';
        const template = process.env.DEFAULT_TEMPLATE || 'update';

        const rawInput = await collectMultilineInput();

        if (rawInput === null) {
            console.log(chalk.yellow('Cancelled.'));
            return;
        }

        if (!rawInput.trim()) {
            console.log(chalk.yellow('No input provided.'));
            return;
        }

        await processAIFormattingWorkflow(rawInput, '', style, template);
    } finally {
        closeRl();
    }
}

export async function runPublish(filePath: string): Promise<void> {
    const configCheck = validateAIConfig();
    if (!configCheck.valid) {
        console.error(chalk.red(`\n✗ Configuration Error: ${configCheck.error}`));
        return;
    }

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
        await processAIFormattingWorkflow(rawInput, '', 'neutral', template);
    } finally {
        closeRl();
    }
}

export async function runDraft(filePath?: string): Promise<void> {
    const configCheck = validateAIConfig();
    if (!configCheck.valid) {
        console.error(chalk.red(`\n✗ Configuration Error: ${configCheck.error}`));
        return;
    }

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
            const input = await collectMultilineInput();
            if (input === null) {
                console.log(chalk.yellow('Cancelled.'));
                return;
            }
            rawInput = input;
        }

        if (!rawInput.trim()) {
            console.log(chalk.yellow('No input provided.'));
            return;
        }

        await processAIFormattingWorkflow(rawInput, '', 'neutral', template, undefined, true);
    } finally {
        closeRl();
    }
}

export async function runEdit(id: string): Promise<void> {
    const configCheck = validateAIConfig();
    if (!configCheck.valid) {
        console.error(chalk.red(`\n✗ Configuration Error: ${configCheck.error}`));
        return;
    }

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
