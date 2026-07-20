import { formatWithGemini, FormattedPost } from './gemini.js';
import { formatWithOpenRouter } from './openrouter.js';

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
