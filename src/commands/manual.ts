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

/**
 * Prints lifecycle diagnostic details for the readline and stdin streams.
 */
function printDetailedDebugInfo(state: string, rl: any) {
    if (process.env.DEBUG === 'true') {
        console.log(chalk.gray('\n--- DEBUG READLINE LIFECYCLE ---'));
        console.log(`Current State:          ${state}`);
        console.log(`rl.closed:              ${!!rl.closed}`);
        console.log(`stdin.destroyed:        ${!!process.stdin.destroyed}`);
        console.log(`stdin.readable:         ${!!process.stdin.readable}`);
        console.log(`stdin.isPaused():       ${!!process.stdin.isPaused()}`);
        console.log(`active line listeners:   ${rl.listenerCount('line')}`);
        console.log(`active close listeners:  ${rl.listenerCount('close')}`);
        console.log(`active SIGINT listeners: ${rl.listenerCount('SIGINT')}`);
        console.log(chalk.gray('--------------------------------\n'));
    }
}

/**
 * Formats the preview of the post.
 * Does NOT escape Markdown (it should resemble the final output on Telegram).
 */
export function formatPreviewMessage(post: FormattedPost, template: string): string {
    const templateUpper = template.toUpperCase();
    const titleLine = `🚨 *${templateUpper}*\n\n*${post.headline.trim()}*`;
    const bodyLine = post.body.trim() ? `\n\n${post.body.trim()}` : '';
    
    let footer = '';
    if (post.source.trim()) {
        footer += `\n\n📰 *Source*\n${post.source.trim()}`;
    }
    if (post.url.trim()) {
        footer += `\n\n🔗\n${post.url.trim()}`;
    }
    if (post.tags && post.tags.length > 0) {
        const tagList = post.tags
            .map(t => `#${t.trim().replace(/\s+/g, '')}`)
            .join(' ');
        footer += `\n\n${tagList}`;
    }
    
    return `${titleLine}${bodyLine}${footer}`;
}

/**
 * Formats the final manual post message for Telegram, escaping characters for MarkdownV2.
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
 * Interactive mode uses a loop of rl.question() to gather lines.
 * Piped mode reads synchronously from stdin file descriptor 0.
 */
async function collectMultilineInput(state: string): Promise<string | null> {
    const rl = getRl();

    if (!isatty(0)) {
        // Piped data: read synchronously from file descriptor 0
        try {
            return fs.readFileSync(0, 'utf-8');
        } catch {
            return '';
        }
    }

    console.log(chalk.bold('\nAI Publishing Assistant'));
    console.log('Paste or type your update below.');
    console.log('\nFinish by typing:\n' + chalk.green('END'));
    console.log('Cancel by typing:\n' + chalk.red('CANCEL') + '\n');

    const lines: string[] = [];

    while (true) {
        printDetailedDebugInfo(state, rl);
        const line = await rl.question('');
        const trimmed = line.trim();

        if (trimmed === 'END') {
            break;
        }
        if (trimmed === 'CANCEL') {
            return null;
        }

        lines.push(line);
    }

    return lines.join('\n');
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

interface FSMConfig {
    initialState: 'CollectInput' | 'Generating' | 'Preview' | 'Publishing';
    rawInput?: string;
    imageUrl?: string;
    post?: FormattedPost;
    style?: 'neutral' | 'brief' | 'detailed';
    template?: string;
    draftOnly?: boolean;
    existingPostId?: string;
}

// UI Prompt Printing Helpers
function renderPreview(
    post: FormattedPost,
    template: string,
    imageUrl: string,
    draftOnly: boolean,
    id: string,
    createdAt: string,
    rawInput: string
) {
    const previewMsg = formatPreviewMessage(post, template);

    console.log(chalk.bold('\n━━━━━━━━━━━━━━━━━━━━━━━━━━'));
    console.log(previewMsg);
    if (imageUrl) {
        console.log(chalk.cyan(`\nImage URL: ${imageUrl}`));
    }
    console.log(chalk.bold('━━━━━━━━━━━━━━━━━━━━━━━━━━\n'));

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
        return;
    }

    console.log('Commands:');
    console.log('[P] Publish');
    console.log('[E] Edit');
    console.log('[R] Regenerate');
    console.log('[C] Cancel');
}

/**
 * Handles AI generation calls, returning the target state.
 */
async function handleGeneratingState(
    rawInput: string,
    style: 'neutral' | 'brief' | 'detailed',
    template: string,
    post: FormattedPost
): Promise<boolean> {
    const providerName = (process.env.AI_PROVIDER || 'gemini').toUpperCase();
    const spinner = ora(`Sending to ${providerName}...`).start();

    try {
        const result = await formatTextWithAI(rawInput, style, template);
        post.headline = result.post.headline;
        post.body = result.post.body;
        post.source = result.post.source;
        post.url = result.post.url;
        post.tags = result.post.tags;
        
        spinner.succeed('AI formatting completed!');
        return true;
    } catch (err: any) {
        spinner.fail();
        logDetailedAIError(err);
        return false;
    }
}

/**
 * Executes the entire manual publishing pipeline using a Finite State Machine.
 * Interacts with the user entirely using await rl.question(), eliminating event clashing.
 */
export async function runInteractiveFSM(config: FSMConfig): Promise<void> {
    const defaultTemplate = process.env.DEFAULT_TEMPLATE || 'update';
    
    let currentState: 'CollectInput' | 'Generating' | 'Preview' | 'Editing' | 'Publishing' | 'Completed' | 'Cancelled' = config.initialState;
    let rawInput = config.rawInput || '';
    let imageUrl = config.imageUrl || '';
    let post = config.post || { headline: '', body: '', source: '', url: '', tags: [] };
    let style = config.style || 'neutral';
    let template = config.template || defaultTemplate;
    const draftOnly = !!config.draftOnly;
    const id = config.existingPostId || `post_${Date.now()}`;
    const createdAt = new Date().toISOString();

    const rl = getRl();

    while (currentState !== 'Completed' && currentState !== 'Cancelled') {
        switch (currentState) {
            case 'CollectInput': {
                const collected = await collectMultilineInput(currentState);
                if (collected === null) {
                    currentState = 'Cancelled';
                    console.log(chalk.yellow('Cancelled.'));
                    break;
                }
                rawInput = collected;
                if (!rawInput.trim()) {
                    currentState = 'Cancelled';
                    console.log(chalk.yellow('No input provided.'));
                    break;
                }
                currentState = 'Generating';
                break;
            }

            case 'Generating': {
                const configCheck = validateAIConfig();
                if (!configCheck.valid) {
                    console.error(chalk.red(`\n✗ Configuration Error: ${configCheck.error}`));
                    
                    console.log('\nAI formatting failed. Choose an option:');
                    console.log('1. Retry AI');
                    console.log('2. Edit manually');
                    console.log('3. Publish raw');
                    console.log('4. Cancel');

                    printDetailedDebugInfo(currentState, rl);
                    const choice = (await rl.question('Choose option [1-4]: ')).trim();
                    if (choice === '1') {
                        // stays in Generating
                    } else if (choice === '2') {
                        post = { headline: 'Draft Headline', body: rawInput, source: '', url: '', tags: [] };
                        currentState = 'Editing';
                    } else if (choice === '3') {
                        post = { headline: 'Raw Update', body: rawInput, source: '', url: '', tags: [] };
                        currentState = 'Preview';
                    } else {
                        currentState = 'Cancelled';
                        console.log(chalk.yellow('Cancelled.'));
                    }
                    break;
                }

                const success = await handleGeneratingState(rawInput, style, template, post);
                if (success) {
                    currentState = 'Preview';
                } else {
                    console.log('\nAI formatting failed. Choose an option:');
                    console.log('1. Retry AI');
                    console.log('2. Edit manually');
                    console.log('3. Publish raw');
                    console.log('4. Cancel');

                    printDetailedDebugInfo(currentState, rl);
                    const choice = (await rl.question('Choose option [1-4]: ')).trim();
                    if (choice === '1') {
                        // stays in Generating
                    } else if (choice === '2') {
                        post = { headline: 'Draft Headline', body: rawInput, source: '', url: '', tags: [] };
                        currentState = 'Editing';
                    } else if (choice === '3') {
                        post = { headline: 'Raw Update', body: rawInput, source: '', url: '', tags: [] };
                        currentState = 'Preview';
                    } else {
                        currentState = 'Cancelled';
                        console.log(chalk.yellow('Cancelled.'));
                    }
                }
                break;
            }

            case 'Preview': {
                renderPreview(post, template, imageUrl, draftOnly, id, createdAt, rawInput);
                if (draftOnly) {
                    currentState = 'Completed';
                    break;
                }

                printDetailedDebugInfo(currentState, rl);
                const choice = (await rl.question('Choose action [P, E, R, C]: ')).trim().toUpperCase();

                if (choice === 'P') {
                    currentState = 'Publishing';
                } else if (choice === 'E') {
                    currentState = 'Editing';
                } else if (choice === 'R') {
                    currentState = 'Generating';
                } else if (choice === 'C') {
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
                    console.log(chalk.yellow(`\nCancelled. Draft saved as ID: ${id}`));
                    currentState = 'Cancelled';
                }
                break;
            }

            case 'Editing': {
                console.log('\nEdit Options:');
                console.log('1. Edit headline');
                console.log('2. Edit body');
                console.log('3. Edit source');
                console.log('4. Edit URL');
                console.log('5. Edit tags');
                console.log('6. Done (Back to Preview)');

                printDetailedDebugInfo(currentState, rl);
                const choice = (await rl.question('Choose option [1-6]: ')).trim();

                if (choice === '1') {
                    console.log(`Current Headline: "${post.headline}"`);
                    printDetailedDebugInfo(currentState, rl);
                    post.headline = await rl.question('Enter New Headline: ');
                } else if (choice === '2') {
                    console.log(`Current Body: "${post.body}"`);
                    printDetailedDebugInfo(currentState, rl);
                    post.body = await rl.question('Enter New Body: ');
                } else if (choice === '3') {
                    console.log(`Current Source: "${post.source}"`);
                    printDetailedDebugInfo(currentState, rl);
                    post.source = await rl.question('Enter New Source: ');
                } else if (choice === '4') {
                    console.log(`Current URL: "${post.url}"`);
                    printDetailedDebugInfo(currentState, rl);
                    post.url = await rl.question('Enter New URL: ');
                } else if (choice === '5') {
                    console.log(`Current Tags: "${post.tags.join(', ')}"`);
                    printDetailedDebugInfo(currentState, rl);
                    const tagsInput = await rl.question('Enter New Tags (comma-separated): ');
                    post.tags = tagsInput.split(',').map(t => t.trim()).filter(Boolean);
                } else if (choice === '6') {
                    currentState = 'Preview';
                }
                break;
            }

            case 'Publishing': {
                const botToken = process.env.BOT_TOKEN;
                const channelsEnv = process.env.CHANNELS;

                if (!botToken || !channelsEnv) {
                    console.error(chalk.red('✗ Error: Telegram bot config (BOT_TOKEN, CHANNELS) missing in .env.'));
                    currentState = 'Preview';
                    break;
                }

                const channels = channelsEnv.split(',').map(c => c.trim()).filter(Boolean);

                console.log(chalk.bold('\nDestination Channels:'));
                channels.forEach((ch, idx) => {
                    console.log(`${idx + 1}. ${ch}`);
                });
                console.log(`${channels.length + 1}. All Channels`);

                printDetailedDebugInfo(currentState, rl);
                const selection = (await rl.question(`Publish to [1-${channels.length + 1}]: `)).trim();
                const selectedChannels: string[] = [];

                const parsedSelection = parseInt(selection, 10);
                if (isNaN(parsedSelection) || parsedSelection === channels.length + 1) {
                    selectedChannels.push(...channels);
                } else if (parsedSelection >= 1 && parsedSelection <= channels.length) {
                    selectedChannels.push(channels[parsedSelection - 1]);
                } else {
                    console.log(chalk.red('✗ Invalid selection.'));
                    currentState = 'Preview';
                    break;
                }

                const formattedMsg = formatManualPostMessage(post, template);
                const chunks = splitMessage(formattedMsg, imageUrl ? 1024 : 4096, 4096);

                const publishedIds: string[] = [];
                let successCount = 0;

                for (const channelId of selectedChannels) {
                    console.log(chalk.gray(`Publishing to ${channelId}...`));
                    try {
                        const baseUrl = `https://api.telegram.org/bot${botToken}`;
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

                        console.log(chalk.green(`✔ Published successfully to ${channelId}`));
                        successCount++;
                    } catch (err: any) {
                        const errMsg = err.response?.data?.description || err.message || err;
                        console.error(chalk.red(`✗ Failed to publish to ${channelId}: ${errMsg}`));
                    }
                }

                if (successCount > 0) {
                    const manualPost: ManualPost = {
                        id,
                        createdAt,
                        updatedAt: new Date().toISOString(),
                        rawInput,
                        formattedPost: post,
                        provider: process.env.AI_PROVIDER || 'gemini',
                        model: process.env.AI_PROVIDER === 'openrouter' ? (process.env.OPENROUTER_MODEL || '') : (process.env.GEMINI_MODEL || ''),
                        published: true,
                        telegramMessageId: publishedIds,
                        telegramChannel: selectedChannels,
                        source: post.source,
                        sourceUrl: post.url,
                        imageUrl: imageUrl || undefined,
                        tags: post.tags
                    };
                    saveManualPost(manualPost);
                    console.log(chalk.green('\n✔ Published successfully'));
                    currentState = 'Completed';
                } else {
                    console.log(chalk.red('\n✗ Publishing failed for all channels. Returning to Preview.'));
                    currentState = 'Preview';
                }
                break;
            }
        }
    }
}

export async function runWrite(): Promise<void> {
    const rl = getRl();
    try {
        console.log(chalk.bold('Interactive Manual Post Builder'));
        console.log(chalk.gray('Press Enter to skip any field.\n'));

        printDetailedDebugInfo('WritePrompt', rl);
        const headline = await rl.question('Headline: ');
        printDetailedDebugInfo('WritePrompt', rl);
        const summary = await rl.question('Summary/Body: ');
        printDetailedDebugInfo('WritePrompt', rl);
        const sourceName = await rl.question('Source Name: ');
        printDetailedDebugInfo('WritePrompt', rl);
        const sourceUrl = await rl.question('Source URL: ');
        printDetailedDebugInfo('WritePrompt', rl);
        const imageUrl = await rl.question('Image URL (optional): ');
        printDetailedDebugInfo('WritePrompt', rl);
        const location = await rl.question('Location (optional): ');
        printDetailedDebugInfo('WritePrompt', rl);
        const tagsInput = await rl.question('Tags (optional, comma-separated): ');
        printDetailedDebugInfo('WritePrompt', rl);
        const priority = await rl.question('Priority (optional, e.g. High/Normal) [Normal]: ');
        printDetailedDebugInfo('WritePrompt', rl);
        const additionalNotes = await rl.question('Additional Notes (optional): ');

        const tags = tagsInput.split(',').map(t => t.trim()).filter(Boolean);

        let rawInput = `Headline: ${headline}\n`;
        if (summary) rawInput += `Summary: ${summary}\n`;
        if (sourceName) rawInput += `Source: ${sourceName}\n`;
        if (sourceUrl) rawInput += `Source URL: ${sourceUrl}\n`;
        if (location) rawInput += `Location: ${location}\n`;
        if (priority) rawInput += `Priority: ${priority || 'Normal'}\n`;
        if (additionalNotes) rawInput += `Additional Notes: ${additionalNotes}\n`;

        await runInteractiveFSM({
            initialState: 'Generating',
            rawInput,
            imageUrl,
            post: { headline, body: summary, source: sourceName, url: sourceUrl, tags }
        });
    } finally {
        closeRl();
    }
}

export async function runAI(options: { style?: string }): Promise<void> {
    try {
        const style = (options.style || 'neutral') as 'neutral' | 'brief' | 'detailed';
        await runInteractiveFSM({
            initialState: 'CollectInput',
            style
        });
    } finally {
        closeRl();
    }
}

export async function runPublish(filePath: string): Promise<void> {
    try {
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
        await runInteractiveFSM({
            initialState: 'Generating',
            rawInput
        });
    } finally {
        closeRl();
    }
}

export async function runDraft(filePath?: string): Promise<void> {
    try {
        let rawInput = '';
        let initialState: 'CollectInput' | 'Generating' = 'CollectInput';

        if (filePath) {
            const absolutePath = path.resolve(process.cwd(), filePath);
            if (!fs.existsSync(absolutePath)) {
                console.error(chalk.red(`✗ Error: File not found: ${filePath}`));
                return;
            }
            rawInput = fs.readFileSync(absolutePath, 'utf-8');
            initialState = 'Generating';
        }

        await runInteractiveFSM({
            initialState,
            rawInput,
            draftOnly: true
        });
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
        
        await runInteractiveFSM({
            initialState: 'Preview',
            post: post.formattedPost,
            rawInput: post.rawInput,
            imageUrl: post.imageUrl || '',
            existingPostId: post.id,
            template
        });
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

        await runInteractiveFSM({
            initialState: 'Publishing',
            post: post.formattedPost,
            rawInput: post.rawInput,
            imageUrl: post.imageUrl || '',
            existingPostId: post.id,
            template
        });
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
