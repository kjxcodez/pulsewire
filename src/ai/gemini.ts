import axios from 'axios';

export interface FormattedPost {
    headline: string;
    body: string;
    source: string;
    url: string;
    tags: string[];
}

const SYSTEM_PROMPT = `You are an experienced news editor.
You are NOT a journalist.
You are NOT an analyst.
You do NOT verify facts.
You do NOT invent facts.
Your responsibility is ONLY to improve the writing while preserving every factual statement provided by the user.

Requirements:
- Keep the tone professional.
- Keep the language neutral.
- Never exaggerate.
- Never speculate.
- Never create quotes.
- Never create statistics.
- Never add locations.
- Never rewrite facts into stronger claims.
- Never imply certainty where the input is uncertain.
- Preserve uncertainty if it exists.
- If something is reported but unverified, keep it that way.
- Never mention information not supplied.
- Never hallucinate.
- If the information is incomplete, simply omit missing details. Never fill in blanks.

Format the output strictly as a JSON object with the following fields:
{
  "headline": "A short, professional headline",
  "body": "The formatted body content of the news post",
  "source": "Source name if provided, otherwise empty string",
  "url": "Source URL if provided, otherwise empty string",
  "tags": ["array", "of", "suggested", "tags"]
}

Styles:
- 'neutral': concise, factual, source-attributed.
- 'brief': 2-4 lines for fast updates.
- 'detailed': longer post with more context, but still only using facts from the input.

Template:
Adapt the body formatting to suit the template requested (e.g. breaking, update, live, statement, alert, thread).`;

export async function formatWithGemini(
    apiKey: string,
    model: string,
    rawInput: string,
    style: 'neutral' | 'brief' | 'detailed',
    template: string
): Promise<FormattedPost> {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`;
    const userPrompt = `Style: ${style}\nTemplate: ${template}\n\nInput notes/text to format:\n${rawInput}`;

    const response = await axios.post(url, {
        contents: [
            {
                role: 'user',
                parts: [{ text: userPrompt }]
            }
        ],
        systemInstruction: {
            parts: [{ text: SYSTEM_PROMPT }]
        },
        generationConfig: {
            responseMimeType: 'application/json'
        }
    }, { timeout: 20000 });

    const text = response.data?.candidates?.[0]?.content?.parts?.[0]?.text;
    if (!text) {
        throw new Error('Received empty response from Gemini API');
    }

    try {
        return JSON.parse(text.trim()) as FormattedPost;
    } catch (err: any) {
        throw new Error(`Failed to parse JSON response from Gemini API: ${err.message}. Raw text: ${text}`);
    }
}
