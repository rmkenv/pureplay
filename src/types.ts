export type Stock = { company_id: string; company: string; ticker: string; exchange: string; country: string; vertical: string; status: string; website: string };
export type Source = { title: string; url: string; publishedAt?: string; source: string; kind: 'filing' | 'news' | 'company'; snippet?: string };
export type CompanyPacket = { stock: Stock; sources: Source[]; filingCoverage: string };
