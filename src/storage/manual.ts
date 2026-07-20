import fs from 'fs';
import path from 'path';
import { FormattedPost } from '../ai/client.js';

export interface ManualPost {
    id: string;
    createdAt: string;
    updatedAt: string;
    rawInput: string;
    structuredInput?: any;
    formattedPost: FormattedPost;
    provider: string;
    model: string;
    published: boolean;
    telegramMessageId?: string[];
    telegramChannel?: string[];
    source: string;
    sourceUrl: string;
    imageUrl?: string;
    tags: string[];
}

const DATA_DIR = path.resolve(process.cwd(), 'data');
const FILE_PATH = path.resolve(DATA_DIR, 'manual-posts.json');

function ensureDirExists() {
    if (!fs.existsSync(DATA_DIR)) {
        fs.mkdirSync(DATA_DIR, { recursive: true });
    }
}

export function loadManualPosts(): ManualPost[] {
    ensureDirExists();
    if (!fs.existsSync(FILE_PATH)) {
        return [];
    }
    try {
        const data = fs.readFileSync(FILE_PATH, 'utf-8');
        return JSON.parse(data) || [];
    } catch {
        return [];
    }
}

export function saveManualPost(post: ManualPost): void {
    ensureDirExists();
    const posts = loadManualPosts();
    const existingIdx = posts.findIndex(p => p.id === post.id);
    if (existingIdx >= 0) {
        posts[existingIdx] = post;
    } else {
        posts.push(post);
    }
    fs.writeFileSync(FILE_PATH, JSON.stringify(posts, null, 2), 'utf-8');
}
