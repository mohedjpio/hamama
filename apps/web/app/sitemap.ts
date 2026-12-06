import type { MetadataRoute } from 'next';
import { API_URL } from '../lib/api';

/**
 * Every page a crawler should keep: the directory and every published menu.
 * The list comes from the same public endpoint the directory renders from, so a
 * restaurant that is unpublished or suspended drops out of the sitemap with it.
 */

const BASE = (process.env.PUBLIC_WEB_BASE_URL ?? 'http://localhost:3100').replace(/\/+$/, '');

interface DirPage {
  items: { slug: string }[];
  hasMore: boolean;
}

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const now = new Date();
  const entries: MetadataRoute.Sitemap = [
    { url: `${BASE}/`, lastModified: now, changeFrequency: 'daily', priority: 1 },
  ];
  // 48 per page, capped so a very large directory cannot stall the build.
  for (let page = 1; page <= 50; page++) {
    let data: DirPage;
    try {
      const res = await fetch(`${API_URL}/public/restaurants?pageSize=48&page=${page}`, { cache: 'no-store' });
      if (!res.ok) break;
      data = (await res.json()) as DirPage;
    } catch {
      break;
    }
    for (const item of data.items) {
      entries.push({ url: `${BASE}/m/${item.slug}`, lastModified: now, changeFrequency: 'weekly', priority: 0.8 });
    }
    if (!data.hasMore) break;
  }
  return entries;
}
