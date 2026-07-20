export interface NewsItem {
    id: string;
    title: string;
    description: string;
    url: string;
    image?: string;
    source: string;
    author?: string;
    publishedAt: Date;
    tags: string[];
    priority?: 'breaking' | 'high' | 'normal' | 'low';
    providerReliability?: number;
}

export interface NewsProvider {
    name: string;
    fetch(): Promise<NewsItem[]>;
}
