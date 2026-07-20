import fs from 'fs';
import path from 'path';

const DATA_DIR = path.resolve(process.cwd(), 'data');
const FILE_PATH = path.resolve(DATA_DIR, 'posted.json');

function ensureDirExists() {
    if (!fs.existsSync(DATA_DIR)) {
        fs.mkdirSync(DATA_DIR, { recursive: true });
    }
}

export function loadPostedUrls(): Set<string> {
    ensureDirExists();
    if (!fs.existsSync(FILE_PATH)) {
        return new Set();
    }
    try {
        const data = fs.readFileSync(FILE_PATH, 'utf-8');
        const urls = JSON.parse(data);
        if (Array.isArray(urls)) {
            return new Set(urls);
        }
    } catch (err) {
        // Fallback if file is invalid or corrupt
    }
    return new Set();
}

export function savePostedUrl(url: string): void {
    ensureDirExists();
    const posted = loadPostedUrls();
    if (!posted.has(url)) {
        posted.add(url);
        fs.writeFileSync(FILE_PATH, JSON.stringify(Array.from(posted), null, 2), 'utf-8');
    }
}

export function clearPostedUrls(): void {
    ensureDirExists();
    fs.writeFileSync(FILE_PATH, JSON.stringify([], null, 2), 'utf-8');
}
