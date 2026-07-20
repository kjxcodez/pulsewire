import fs from 'fs';
import path from 'path';
import crypto from 'crypto';

const DATA_DIR = path.resolve(process.cwd(), 'data');
const LEGACY_FILE_PATH = path.resolve(DATA_DIR, 'posted.json');
const PROCESSED_FILE_PATH = path.resolve(DATA_DIR, 'processed.json');

export interface ProcessedArticle {
    fingerprint: string;
    url: string;
    title: string;
    publishedAt: string;
    provider: string;
    telegramMessageId: string[];
    postedAt: string;
}

function ensureDirExists() {
    if (!fs.existsSync(DATA_DIR)) {
        fs.mkdirSync(DATA_DIR, { recursive: true });
    }
}

/**
 * Returns a normalized/cleaned URL by removing tracking params and protocol differences.
 */
export function getCleanUrl(urlStr: string): string {
    try {
        const u = new URL(urlStr);
        const searchParams = Array.from(u.searchParams.keys());
        for (const p of searchParams) {
            if (p.toLowerCase().startsWith('utm_') || p === 'ref' || p === 'source') {
                u.searchParams.delete(p);
            }
        }
        let protocol = u.protocol.toLowerCase();
        let host = u.host.toLowerCase();
        let pathname = u.pathname;
        if (pathname.endsWith('/')) {
            pathname = pathname.slice(0, -1);
        }
        return `${protocol}//${host}${pathname}${u.search}`;
    } catch {
        return urlStr.toLowerCase().trim();
    }
}

/**
 * Generates a SHA-256 fingerprint for a news article based on canonical URL, normalized title,
 * timestamp, and source.
 */
export function generateFingerprint(article: { url: string; title: string; publishedAt: Date | string; source: string }): string {
    const cleanUrl = getCleanUrl(article.url);
    const cleanTitle = article.title.toLowerCase().replace(/[^a-z0-9]/g, '').trim();
    const sourceStr = article.source.toLowerCase().trim();
    
    const pubDate = new Date(article.publishedAt);
    const dateStr = isNaN(pubDate.getTime()) ? '' : pubDate.toISOString();

    const hashInput = `${cleanUrl}|${cleanTitle}|${dateStr}|${sourceStr}`;
    return crypto.createHash('sha256').update(hashInput).digest('hex');
}

// LEGACY SUPPORT
export function loadPostedUrls(): Set<string> {
    ensureDirExists();
    if (!fs.existsSync(LEGACY_FILE_PATH)) {
        return new Set();
    }
    try {
        const data = fs.readFileSync(LEGACY_FILE_PATH, 'utf-8');
        const urls = JSON.parse(data);
        if (Array.isArray(urls)) {
            return new Set(urls);
        }
    } catch (err) {
        // Fallback
    }
    return new Set();
}

export function savePostedUrl(url: string): void {
    ensureDirExists();
    const posted = loadPostedUrls();
    if (!posted.has(url)) {
        posted.add(url);
        fs.writeFileSync(LEGACY_FILE_PATH, JSON.stringify(Array.from(posted), null, 2), 'utf-8');
    }
}

export function clearPostedUrls(): void {
    ensureDirExists();
    fs.writeFileSync(LEGACY_FILE_PATH, JSON.stringify([], null, 2), 'utf-8');
    fs.writeFileSync(PROCESSED_FILE_PATH, JSON.stringify([], null, 2), 'utf-8');
}

// PROCESSED ARTICLES CACHE
export function loadProcessedArticles(): ProcessedArticle[] {
    ensureDirExists();
    if (!fs.existsSync(PROCESSED_FILE_PATH)) {
        return [];
    }
    try {
        const data = fs.readFileSync(PROCESSED_FILE_PATH, 'utf-8');
        const list = JSON.parse(data);
        if (Array.isArray(list)) {
            return list;
        }
    } catch (err) {
        // Fallback
    }
    return [];
}

export function saveProcessedArticle(article: ProcessedArticle): void {
    ensureDirExists();
    const list = loadProcessedArticles();
    // Prevent duplicates
    if (!list.some(a => a.fingerprint === article.fingerprint)) {
        list.push(article);
        fs.writeFileSync(PROCESSED_FILE_PATH, JSON.stringify(list, null, 2), 'utf-8');
    }
    // Mirror in legacy posted.json for safety
    savePostedUrl(article.url);
}

/**
 * Checks if an article has already been processed based on either fingerprint, URL, or legacy cache.
 */
export function isProcessed(fingerprint: string, url: string): boolean {
    const list = loadProcessedArticles();
    const cleanUrl = getCleanUrl(url);

    if (list.some(a => a.fingerprint === fingerprint || getCleanUrl(a.url) === cleanUrl)) {
        return true;
    }

    const legacyUrls = loadPostedUrls();
    if (legacyUrls.has(url) || legacyUrls.has(cleanUrl)) {
        return true;
    }

    return false;
}
