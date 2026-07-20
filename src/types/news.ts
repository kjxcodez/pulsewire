export interface NewsItem {
    id: string;
    title: string;
    description: string;
    url: string;
    image?: string;
    source: string;
    publishedAt: Date;
}

export interface NewsProvider {
    name: string;
    fetch(): Promise<NewsItem[]>;
    stats?: {
        feedsChecked: number;
        errors: number;
    };
}
