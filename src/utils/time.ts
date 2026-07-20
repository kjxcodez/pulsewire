export function parseDurationToMs(durationStr: string): number {
    const match = durationStr.match(/^(\d+)(h|m|s|d)$/);
    if (!match) return 24 * 60 * 60 * 1000;
    const val = parseInt(match[1], 10);
    const unit = match[2];
    switch (unit) {
        case 's': return val * 1000;
        case 'm': return val * 60 * 1000;
        case 'h': return val * 60 * 60 * 1000;
        case 'd': return val * 24 * 60 * 60 * 1000;
    }
    return 24 * 60 * 60 * 1000;
}

export function getCurrentLocalParts(): { year: number, month: number, day: number, hour: number, minute: number, second: number } {
    const tz = process.env.TIMEZONE || 'Asia/Kolkata';
    const now = new Date();
    const parts = new Intl.DateTimeFormat('en-US', {
        timeZone: tz,
        year: 'numeric',
        month: 'numeric',
        day: 'numeric',
        hour: 'numeric',
        minute: 'numeric',
        second: 'numeric',
        hour12: false
    }).formatToParts(now);
    
    const partMap = new Map(parts.map(p => [p.type, p.value]));
    return {
        year: parseInt(partMap.get('year')!, 10),
        month: parseInt(partMap.get('month')!, 10),
        day: parseInt(partMap.get('day')!, 10),
        hour: parseInt(partMap.get('hour')!, 10),
        minute: parseInt(partMap.get('minute')!, 10),
        second: parseInt(partMap.get('second')!, 10)
    };
}

export function getLocalDate(year: number, month: number, day: number, hours = 0, minutes = 0, seconds = 0): Date {
    const tz = process.env.TIMEZONE || 'Asia/Kolkata';
    const testDate = new Date(Date.UTC(year, month - 1, day, hours, minutes, seconds));
    
    const parts = new Intl.DateTimeFormat('en-US', {
        timeZone: tz,
        year: 'numeric',
        month: 'numeric',
        day: 'numeric',
        hour: 'numeric',
        minute: 'numeric',
        second: 'numeric',
        hour12: false
    }).formatToParts(testDate);
    
    const partMap = new Map(parts.map(p => [p.type, p.value]));
    const tzYear = parseInt(partMap.get('year')!, 10);
    const tzMonth = parseInt(partMap.get('month')!, 10);
    const tzDay = parseInt(partMap.get('day')!, 10);
    const tzHour = parseInt(partMap.get('hour')!, 10);
    const tzMinute = parseInt(partMap.get('minute')!, 10);
    const tzSecond = parseInt(partMap.get('second')!, 10);

    const tzTime = Date.UTC(tzYear, tzMonth - 1, tzDay, tzHour, tzMinute, tzSecond);
    const offset = tzTime - testDate.getTime();
    
    const targetUtcTime = Date.UTC(year, month - 1, day, hours, minutes, seconds) - offset;
    return new Date(targetUtcTime);
}

export function parseAroundTime(timeStr: string): Date {
    const parts = getCurrentLocalParts();
    
    const fullDateMatch = timeStr.match(/^(\d{4})-(\d{2})-(\d{2})\s+(\d{2}):(\d{2})$/);
    if (fullDateMatch) {
        const y = parseInt(fullDateMatch[1], 10);
        const m = parseInt(fullDateMatch[2], 10);
        const d = parseInt(fullDateMatch[3], 10);
        const h = parseInt(fullDateMatch[4], 10);
        const min = parseInt(fullDateMatch[5], 10);
        return getLocalDate(y, m, d, h, min, 0);
    }
    
    let hours = 0;
    let minutes = 0;
    
    const ampmMatch = timeStr.match(/^(\d{1,2}):(\d{2})\s*(AM|PM)$/i);
    if (ampmMatch) {
        let h = parseInt(ampmMatch[1], 10);
        const m = parseInt(ampmMatch[2], 10);
        const ampm = ampmMatch[3].toUpperCase();
        if (ampm === 'PM' && h < 12) h += 12;
        if (ampm === 'AM' && h === 12) h = 0;
        hours = h;
        minutes = m;
    } else {
        const match = timeStr.match(/^(\d{1,2}):(\d{2})$/);
        if (match) {
            hours = parseInt(match[1], 10);
            minutes = parseInt(match[2], 10);
        }
    }
    
    return getLocalDate(parts.year, parts.month, parts.day, hours, minutes, 0);
}
