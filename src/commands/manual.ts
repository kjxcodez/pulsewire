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
function printDebugInfo(rl: any) {
    if (process.env.DEBUG === 'true') {
        console.log(chalk.gray('\n--- DEBUG READLINE LIFECYCLE ---'));
        console.log(`rl.closed:         ${!!rl.closed}`);
        console.log(`stdin.destroyed:   ${!!process.stdin.destroyed}`);
        console.log(`stdin.readable:    ${process.stdin.readable}`);
        console.log(`stdin.isPaused():  ${process.stdin.isPaused()}`);
        console.log(`line listeners:    ${rl.listenerCount('line')}`);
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
    initialState: 'CollectInput' | 'Generating' | 'Preview' | 'Publishing' | 'WriteCollectFields';
    rawInput?: string;
    imageUrl?: string;
    post?: FormattedPost;
    style?: 'neutral' | 'brief' | 'detailed';
    template?: string;
    draftOnly?: boolean;
    existingPostId?: string;
}

// UI Prompt Printing Helpers
function renderCollectInputInstructions() {
    console.log(chalk.bold('\nAI Publishing Assistant'));
    console.log('Paste or type your update below.');
    console.log('\nFinish by typing:\n' + chalk.green('END'));
    console.log('Cancel by typing:\n' + chalk.red('CANCEL') + '\n');
}

function printGeneratingErrorRecoveryMenu() {
    console.log('\nAI formatting failed. Choose an option:');
    console.log('1. Retry AI');
    console.log('2. Edit manually');
    console.log('3. Publish raw');
    console.log('4. Cancel');
    console.log('Choose option [1-4]: ');
}

function renderEditingMenu() {
    console.log('\nEdit Options:');
    console.log('1. Edit headline');
    console.log('2. Edit body');
    console.log('3. Edit source');
    console.log('4. Edit URL');
    console.log('5. Edit tags');
    console.log('6. Done (Back to Preview)');
    console.log('Choose option [1-6]: ');
}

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
    console.log('Choose action [P, E, R, C]: ');
}

function renderPublishingPrompt() {
    const channelsEnv = process.env.CHANNELS;
    if (!channelsEnv) return;
    const channels = channelsEnv.split(',').map(c => c.trim()).filter(Boolean);
    console.log(chalk.bold('\nDestination Channels:'));
    channels.forEach((ch, idx) => {
        console.log(`${idx + 1}. ${ch}`);
    });
    console.log(`${channels.length + 1}. All Channels`);
    console.log(`Publish to [1-${channels.length + 1}]: `);
}

function saveDraftBackup(
    id: string,
    createdAt: string,
    rawInput: string,
    post: FormattedPost,
    imageUrl: string
) {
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
}

/**
 * Handles AI generation calls, returning the target state.
 */
async function handleGeneratingState(
    rawInput: string,
    style: 'neutral' | 'brief' | 'detailed',
    template: string,
    imageUrl: string,
    post: FormattedPost
): Promise<'Preview' | 'GeneratingErrorRecover'> {
    const configCheck = validateAIConfig();
    if (!configCheck.valid) {
        console.error(chalk.red(`\n✗ Configuration Error: ${configCheck.error}`));
        printGeneratingErrorRecoveryMenu();
        return 'GeneratingErrorRecover';
    }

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
        return 'Preview';
    } catch (err: any) {
        spinner.fail();
        logDetailedAIError(err);
        printGeneratingErrorRecoveryMenu();
        return 'GeneratingErrorRecover';
    }
}

/**
 * Handles publishing transmission.
 */
async function handlePublishingState(
    post: FormattedPost,
    template: string,
    imageUrl: string,
    selectionLine: string,
    id: string,
    createdAt: string,
    rawInput: string
): Promise<boolean> {
    const botToken = process.env.BOT_TOKEN;
    const channelsEnv = process.env.CHANNELS;

    if (!botToken || !channelsEnv) {
        console.error(chalk.red('✗ Error: Telegram bot config (BOT_TOKEN, CHANNELS) missing in .env.'));
        return false;
    }

    const channels = channelsEnv.split(',').map(c => c.trim()).filter(Boolean);
    const selectedChannels: string[] = [];

    const parsedSelection = parseInt(selectionLine, 10);
    if (isNaN(parsedSelection) || parsedSelection === channels.length + 1) {
        selectedChannels.push(...channels);
    } else if (parsedSelection >= 1 && parsedSelection <= channels.length) {
        selectedChannels.push(channels[parsedSelection - 1]);
    } else {
        console.log(chalk.red('✗ Invalid selection.'));
        return false;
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
        return true;
    } else {
        console.log(chalk.red('\n✗ Publishing failed for all channels. Returning to Preview.'));
        return false;
    }
}

/**
 * Executes the entire manual publishing pipeline using a Finite State Machine.
 * Interacts with the user entirely using line-by-line streaming, preventing API clashes.
 */
export async function runInteractiveFSM(config: FSMConfig): Promise<void> {
    const defaultTemplate = process.env.DEFAULT_TEMPLATE || 'update';
    
    let currentState: 'CollectInput' | 'Generating' | 'GeneratingErrorRecover' | 'Preview' | 'Editing' | 'EditingField' | 'Publishing' | 'Completed' | 'Cancelled' | 'WriteCollectFields' = config.initialState;
    let rawInput = config.rawInput || '';
    let imageUrl = config.imageUrl || '';
    let post = config.post || { headline: '', body: '', source: '', url: '', tags: [] };
    let style = config.style || 'neutral';
    let template = config.template || defaultTemplate;
    const draftOnly = !!config.draftOnly;
    const id = config.existingPostId || `post_${Date.now()}`;
    const createdAt = new Date().toISOString();

    const multilineLines: string[] = [];
    let editFieldIndex: number | null = null;
    let writeFieldIndex = 0;
    const writeFields = {
        headline: '',
        summary: '',
        sourceName: '',
        sourceUrl: '',
        imageUrl: '',
        location: '',
        tagsInput: '',
        priority: 'Normal',
        additionalNotes: ''
    };

    const rl = getRl();

    printDebugInfo(rl);

    // Initial state setup checks
    if (currentState === 'Generating') {
        currentState = await handleGeneratingState(rawInput, style, template, imageUrl, post);
    } else if (currentState === 'Preview') {
        renderPreview(post, template, imageUrl, draftOnly, id, createdAt, rawInput);
        if (draftOnly) {
            currentState = 'Completed';
        }
    } else if (currentState === 'Publishing') {
        renderPublishingPrompt();
    } else if (currentState === 'WriteCollectFields') {
        console.log('Headline: ');
    } else if (currentState === 'CollectInput') {
        if (!isatty(0)) {
            // Piped data: read entirely to EOF immediately and transition
            rawInput = await new Promise((resolve) => {
                let data = '';
                process.stdin.setEncoding('utf-8');
                const onData = (chunk: string) => { data += chunk; };
                process.stdin.on('data', onData);
                process.stdin.once('end', () => {
                    process.stdin.off('data', onData);
                    resolve(data);
                });
            });

            if (!rawInput.trim()) {
                console.log(chalk.yellow('No input provided.'));
                currentState = 'Cancelled';
            } else {
                currentState = await handleGeneratingState(rawInput, style, template, imageUrl, post);
                if (currentState === 'Preview') {
                    renderPreview(post, template, imageUrl, draftOnly, id, createdAt, rawInput);
                    if (draftOnly) {
                        currentState = 'Completed';
                    }
                }
            }
        } else {
            renderCollectInputInstructions();
        }
    }

    if ((currentState as string) === 'Completed' || (currentState as string) === 'Cancelled') {
        return;
    }

    // Stream lines continuously from TTY
    for await (const line of rl) {
        printDebugInfo(rl);
        const trimmed = line.trim();

        if (currentState === 'CollectInput') {
            if (trimmed === 'END') {
                rawInput = multilineLines.join('\n');
                if (!rawInput.trim()) {
                    console.log(chalk.yellow('No input provided.'));
                    currentState = 'Cancelled';
                    break;
                }
                currentState = await handleGeneratingState(rawInput, style, template, imageUrl, post);
                if (currentState === 'Preview') {
                    renderPreview(post, template, imageUrl, draftOnly, id, createdAt, rawInput);
                    if (draftOnly) {
                        currentState = 'Completed';
                        break;
                    }
                }
            } else if (trimmed === 'CANCEL') {
                currentState = 'Cancelled';
                console.log(chalk.yellow('Cancelled.'));
                break;
            } else {
                multilineLines.push(line);
            }
        } 
        
        else if (currentState === 'WriteCollectFields') {
            if (writeFieldIndex === 0) {
                writeFields.headline = trimmed;
                writeFieldIndex = 1;
                console.log('Summary/Body: ');
            } else if (writeFieldIndex === 1) {
                writeFields.summary = trimmed;
                writeFieldIndex = 2;
                console.log('Source Name: ');
            } else if (writeFieldIndex === 2) {
                writeFields.sourceName = trimmed;
                writeFieldIndex = 3;
                console.log('Source URL: ');
            } else if (writeFieldIndex === 3) {
                writeFields.sourceUrl = trimmed;
                writeFieldIndex = 4;
                console.log('Image URL (optional): ');
            } else if (writeFieldIndex === 4) {
                writeFields.imageUrl = trimmed;
                writeFieldIndex = 5;
                console.log('Location (optional): ');
            } else if (writeFieldIndex === 5) {
                writeFields.location = trimmed;
                writeFieldIndex = 6;
                console.log('Tags (optional, comma-separated): ');
            } else if (writeFieldIndex === 6) {
                writeFields.tagsInput = trimmed;
                writeFieldIndex = 7;
                console.log('Priority (optional, e.g. High/Normal) [Normal]: ');
            } else if (writeFieldIndex === 7) {
                writeFields.priority = trimmed || 'Normal';
                writeFieldIndex = 8;
                console.log('Additional Notes (optional): ');
            } else if (writeFieldIndex === 8) {
                writeFields.additionalNotes = trimmed;

                const tags = writeFields.tagsInput.split(',').map(t => t.trim()).filter(Boolean);

                rawInput = `Headline: ${writeFields.headline}\n`;
                if (writeFields.summary) rawInput += `Summary: ${writeFields.summary}\n`;
                if (writeFields.sourceName) rawInput += `Source: ${writeFields.sourceName}\n`;
                if (writeFields.sourceUrl) rawInput += `Source URL: ${writeFields.sourceUrl}\n`;
                if (writeFields.location) rawInput += `Location: ${writeFields.location}\n`;
                if (writeFields.priority) rawInput += `Priority: ${writeFields.priority}\n`;
                if (writeFields.additionalNotes) rawInput += `Additional Notes: ${writeFields.additionalNotes}\n`;

                imageUrl = writeFields.imageUrl;
                post = {
                    headline: writeFields.headline,
                    body: writeFields.summary,
                    source: writeFields.sourceName,
                    url: writeFields.sourceUrl,
                    tags
                };

                currentState = await handleGeneratingState(rawInput, style, template, imageUrl, post);
                if (currentState === 'Preview') {
                    renderPreview(post, template, imageUrl, draftOnly, id, createdAt, rawInput);
                    if (draftOnly) {
                        currentState = 'Completed';
                        break;
                    }
                }
            }
        }

        else if (currentState === 'GeneratingErrorRecover') {
            if (trimmed === '1') {
                currentState = await handleGeneratingState(rawInput, style, template, imageUrl, post);
                if (currentState === 'Preview') {
                    renderPreview(post, template, imageUrl, draftOnly, id, createdAt, rawInput);
                    if (draftOnly) {
                        currentState = 'Completed';
                        break;
                    }
                }
            } else if (trimmed === '2') {
                post = { headline: 'Draft Headline', body: rawInput, source: '', url: '', tags: [] };
                currentState = 'Editing';
                renderEditingMenu();
            } else if (trimmed === '3') {
                post = { headline: 'Raw Update', body: rawInput, source: '', url: '', tags: [] };
                currentState = 'Preview';
                renderPreview(post, template, imageUrl, draftOnly, id, createdAt, rawInput);
                if (draftOnly) {
                    currentState = 'Completed';
                    break;
                }
            } else if (trimmed === '4') {
                currentState = 'Cancelled';
                console.log(chalk.yellow('Cancelled.'));
                break;
            } else {
                console.log(chalk.red('✗ Invalid choice. Choose option [1-4]:'));
            }
        }

        else if (currentState === 'Preview') {
            const choice = trimmed.toUpperCase();
            if (choice === 'P') {
                currentState = 'Publishing';
                renderPublishingPrompt();
            } else if (choice === 'E') {
                currentState = 'Editing';
                renderEditingMenu();
            } else if (choice === 'R') {
                currentState = await handleGeneratingState(rawInput, style, template, imageUrl, post);
                if (currentState === 'Preview') {
                    renderPreview(post, template, imageUrl, draftOnly, id, createdAt, rawInput);
                    if (draftOnly) {
                        currentState = 'Completed';
                        break;
                    }
                }
            } else if (choice === 'C') {
                saveDraftBackup(id, createdAt, rawInput, post, imageUrl);
                currentState = 'Cancelled';
                break;
            } else {
                console.log(chalk.red('✗ Invalid action. Please enter P, E, R, or C.'));
                console.log('Choose action [P, E, R, C]: ');
            }
        }

        else if (currentState === 'Editing') {
            if (trimmed === '1') {
                editFieldIndex = 1;
                currentState = 'EditingField';
                console.log(`Current Headline: "${post.headline}"`);
                console.log('Enter New Headline: ');
            } else if (trimmed === '2') {
                editFieldIndex = 2;
                currentState = 'EditingField';
                console.log(`Current Body: "${post.body}"`);
                console.log('Enter New Body: ');
            } else if (trimmed === '3') {
                editFieldIndex = 3;
                currentState = 'EditingField';
                console.log(`Current Source: "${post.source}"`);
                console.log('Enter New Source: ');
            } else if (trimmed === '4') {
                editFieldIndex = 4;
                currentState = 'EditingField';
                console.log(`Current URL: "${post.url}"`);
                console.log('Enter New URL: ');
            } else if (trimmed === '5') {
                editFieldIndex = 5;
                currentState = 'EditingField';
                console.log(`Current Tags: "${post.tags.join(', ')}"`);
                console.log('Enter New Tags (comma-separated): ');
            } else if (trimmed === '6') {
                currentState = 'Preview';
                renderPreview(post, template, imageUrl, draftOnly, id, createdAt, rawInput);
                if (draftOnly) {
                    currentState = 'Completed';
                    break;
                }
            } else {
                console.log(chalk.red('✗ Invalid choice. Please enter 1-6.'));
                renderEditingMenu();
            }
        }

        else if (currentState === 'EditingField') {
            if (editFieldIndex === 1) {
                post.headline = line; // preserve whitespace for inputs
            } else if (editFieldIndex === 2) {
                post.body = line;
            } else if (editFieldIndex === 3) {
                post.source = line;
            } else if (editFieldIndex === 4) {
                post.url = line;
            } else if (editFieldIndex === 5) {
                post.tags = trimmed.split(',').map(t => t.trim()).filter(Boolean);
            }
            editFieldIndex = null;
            currentState = 'Editing';
            renderEditingMenu();
        }

        else if (currentState === 'Publishing') {
            const success = await handlePublishingState(post, template, imageUrl, trimmed, id, createdAt, rawInput);
            if (success) {
                currentState = 'Completed';
                break;
            } else {
                currentState = 'Preview';
                renderPreview(post, template, imageUrl, draftOnly, id, createdAt, rawInput);
            }
        }

        if ((currentState as string) === 'Completed' || (currentState as string) === 'Cancelled') {
            break;
        }
    }
}

export async function runWrite(): Promise<void> {
    try {
        console.log(chalk.bold('Interactive Manual Post Builder'));
        console.log(chalk.gray('Press Enter to skip any field.\n'));

        await runInteractiveFSM({
            initialState: 'WriteCollectFields'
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
