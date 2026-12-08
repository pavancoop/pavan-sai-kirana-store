import type { MetadataRoute } from 'next';
import { storeConfig } from '@/config/store';

export default function sitemap(): MetadataRoute.Sitemap {
  return [
    {
      url: storeConfig.siteUrl,
      lastModified: new Date(),
      changeFrequency: 'daily',
      priority: 1,
    },
  ];
}
