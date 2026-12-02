import React from 'react';
import JsonLd from './JsonLd';
import { SITE_NAME, SITE_URL, SITE_DESCRIPTION } from '@/lib/seo';

/**
 * Site-wide Organization + WebSite schemas. WebSite includes a
 * SearchAction so Google can surface a sitelinks search box on the SERP.
 */
export default function OrganizationJsonLd() {
  return (
    <JsonLd
      data={[
        {
          '@context': 'https://schema.org',
          '@type': 'Organization',
          name: SITE_NAME,
          url: SITE_URL,
          logo: `${SITE_URL}/logos/verndly.png`,
          description: SITE_DESCRIPTION,
          areaServed: {
            '@type': 'Country',
            name: 'Ghana',
          },
          contactPoint: [
            {
              '@type': 'ContactPoint',
              contactType: 'customer support',
              email: 'support@verndly.com',
              telephone: '+233534065652',
              areaServed: 'GH',
              availableLanguage: ['en'],
            },
          ],
        },
        {
          '@context': 'https://schema.org',
          '@type': 'WebSite',
          name: SITE_NAME,
          url: SITE_URL,
          description: SITE_DESCRIPTION,
          potentialAction: {
            '@type': 'SearchAction',
            target: {
              '@type': 'EntryPoint',
              urlTemplate: `${SITE_URL}/products?q={search_term_string}`,
            },
            'query-input': 'required name=search_term_string',
          },
        },
      ]}
    />
  );
}
