import { formatWithGemini, FormattedPost } from './gemini.js';
import { formatWithOpenRouter } from './openrouter.js';

export function validateAIConfig(): { valid: boolean; error?: string } {
    const provider = (process.env.AI_PROVIDER || 'gemini').toLowerCase();

    if (provider === 'gemini') {
        const apiKey = process.env.GEMINI_API_KEY;
        const model = process.env.GEMINI_MODEL || 'gemini-2.5-flash';
        if (!apiKey || apiKey === 'YOUR_GEMINI_API_KEY_HERE') {
            return {
                valid: false,
                error: 'GEMINI_API_KEY is not configured or contains placeholder value in .env.'
            };
        }
        if (!model) {
            return {
                valid: false,
                error: 'GEMINI_MODEL is not configured in .env.'
            };
        }
    } else if (provider === 'openrouter') {
        const apiKey = process.env.OPENROUTER_API_KEY;
        const model = process.env.OPENROUTER_MODEL || 'google/gemini-2.5-flash';
        const baseUrl = process.env.OPENROUTER_BASE_URL || 'https://openrouter.ai/api/v1';
        if (!apiKey || apiKey === 'YOUR_OPENROUTER_API_KEY_HERE') {
            return {
                valid: false,
                error: 'OPENROUTER_API_KEY is not configured or contains placeholder value in .env.'
            };
        }
        if (!model) {
            return {
                valid: false,
                error: 'OPENROUTER_MODEL is not configured in .env.'
            };
        }
        if (!baseUrl) {
            return {
                valid: false,
                error: 'OPENROUTER_BASE_URL is empty in .env.'
            };
        }
    } else {
        return {
            valid: false,
            error: `Unsupported AI_PROVIDER: "${provider}". Must be "gemini" or "openrouter".`
        };
    }

    return { valid: true };
}

export async function formatTextWithAI(
    rawInput: string,
    style: 'neutral' | 'brief' | 'detailed' = 'neutral',
    template = 'update'
): Promise<{ post: FormattedPost; provider: string; model: string }> {
    const provider = (process.env.AI_PROVIDER || 'gemini').toLowerCase();

    if (provider === 'gemini') {
        const apiKey = process.env.GEMINI_API_KEY;
        const model = process.env.GEMINI_MODEL || 'gemini-2.5-flash';
        if (!apiKey) {
            throw new Error('GEMINI_API_KEY is not configured in .env file.');
        }
        const post = await formatWithGemini(apiKey, model, rawInput, style, template);
        return { post, provider, model };
    } else if (provider === 'openrouter') {
        const apiKey = process.env.OPENROUTER_API_KEY;
        const model = process.env.OPENROUTER_MODEL || 'google/gemini-2.5-flash';
        if (!apiKey) {
            throw new Error('OPENROUTER_API_KEY is not configured in .env file.');
        }
        const post = await formatWithOpenRouter(apiKey, model, rawInput, style, template);
        return { post, provider, model };
    } else {
        throw new Error(`Unsupported AI provider: ${provider}`);
    }
}

export { FormattedPost };
