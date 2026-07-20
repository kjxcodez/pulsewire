/**
 * Splits a formatted MarkdownV2 message into multiple pieces if it exceeds Telegram limits.
 * firstLimit: Character limit for the first chunk (1024 for photo caption, 4096 for plain text).
 * subsequentLimit: Character limit for subsequent chunks (always 4096 since they are sent as text messages).
 */
export function splitMessage(text: string, firstLimit: number, subsequentLimit: number): string[] {
    if (text.length <= firstLimit) {
        return [text];
    }

    const parts: string[] = [];
    let remainingText = text;
    let currentLimit = firstLimit;

    while (remainingText.length > 0) {
        const margin = 15; // Reserve space for the unescaped " (1/2)" suffix
        const targetLen = currentLimit - margin;

        if (remainingText.length <= targetLen) {
            parts.push(remainingText);
            break;
        }

        // Find a logical break point (newline or space)
        let splitIdx = remainingText.lastIndexOf('\n', targetLen);
        if (splitIdx < targetLen / 2) {
            splitIdx = remainingText.lastIndexOf(' ', targetLen);
        }
        if (splitIdx < targetLen / 2) {
            splitIdx = targetLen;
        }

        const chunk = remainingText.substring(0, splitIdx).trim();
        parts.push(chunk);
        remainingText = remainingText.substring(splitIdx).trim();
        currentLimit = subsequentLimit;
    }

    // Append page suffix with correctly-escaped parentheses for MarkdownV2
    return parts.map((part, index) => {
        const pageIndicator = ` \\(${index + 1}/${parts.length}\\)`;
        return part + pageIndicator;
    });
}
