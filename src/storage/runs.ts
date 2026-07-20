import fs from 'fs';
import path from 'path';
import { getLocalDate, getCurrentLocalParts } from '../utils/time.js';

export interface RunReport {
    id: string;
    startedAt: string;
    completedAt?: string;
    mode: string;
    providers: string[];
    articlesFetched: number;
    articlesAfterTimeFilter: number;
    articlesAfterKeywordFilter: number;
    duplicatesRemoved: number;
    published: number;
    skipped: number;
    errors: string[];
}

/**
 * Saves the summary JSON report for a run in the runs/ directory.
 */
export function saveRunReport(report: RunReport, timestamp: string): void {
    const runsDir = path.resolve(process.cwd(), 'runs');
    if (!fs.existsSync(runsDir)) {
        fs.mkdirSync(runsDir, { recursive: true });
    }
    fs.writeFileSync(path.join(runsDir, `${timestamp}.json`), JSON.stringify(report, null, 2), 'utf-8');
}

/**
 * Saves raw, filtered, and published article payloads for a run under runs/{timestamp}/raw/.
 */
export function saveRunCache(
    timestamp: string,
    rawArticlesByProvider: Record<string, any[]>,
    filtered: any[],
    published: any[],
    report: RunReport
): void {
    const runDir = path.resolve(process.cwd(), 'runs', timestamp);
    const rawDir = path.join(runDir, 'raw');
    
    fs.mkdirSync(rawDir, { recursive: true });

    // Save raw files per provider
    for (const [providerName, articles] of Object.entries(rawArticlesByProvider)) {
        const cleanName = providerName.toLowerCase().replace(/\s+/g, '-');
        fs.writeFileSync(path.join(rawDir, `${cleanName}.json`), JSON.stringify(articles, null, 2), 'utf-8');
    }

    // Save filtered, published, and summary
    fs.writeFileSync(path.join(runDir, 'filtered.json'), JSON.stringify(filtered, null, 2), 'utf-8');
    fs.writeFileSync(path.join(runDir, 'published.json'), JSON.stringify(published, null, 2), 'utf-8');
    fs.writeFileSync(path.join(runDir, 'summary.json'), JSON.stringify(report, null, 2), 'utf-8');
}

/**
 * Returns the completion date of the latest successful run report.
 * Falls back to start of today.
 */
export function getLatestSuccessfulRunTime(): Date {
    const runsDir = path.resolve(process.cwd(), 'runs');
    if (!fs.existsSync(runsDir)) {
        const parts = getCurrentLocalParts();
        return getLocalDate(parts.year, parts.month, parts.day, 0, 0, 0);
    }
    
    try {
        const files = fs.readdirSync(runsDir).filter(f => f.endsWith('.json'));
        let latestTime = 0;
        
        for (const file of files) {
            try {
                const runData = JSON.parse(fs.readFileSync(path.join(runsDir, file), 'utf-8'));
                if (runData.completedAt && (!runData.errors || runData.errors.length === 0)) {
                    const t = new Date(runData.completedAt).getTime();
                    if (t > latestTime) {
                        latestTime = t;
                    }
                }
            } catch {
                // Ignore corrupt json
            }
        }
        
        if (latestTime > 0) {
            return new Date(latestTime);
        }
    } catch {
        // Ignore read errors
    }
    
    const parts = getCurrentLocalParts();
    return getLocalDate(parts.year, parts.month, parts.day, 0, 0, 0);
}
