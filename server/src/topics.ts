/** SnapForU: the groups and topics from the product document. The app keeps the names in app/src/lib/topics.ts. */
export const TOPIC_GROUPS: Record<string, string[]> = {
  entertainment: ['movies', 'music', 'web_series', 'trailers', 'short_films', 'daily_soaps', 'plays'],
  tech: ['mobiles', 'laptops', 'cameras', 'tvs'],
  automobile: ['cars', 'bikes'],
  informative: ['informative'],
  jobs: ['jobs'],
  fashion: ['fashion'],
};

export const TOPICS = Object.values(TOPIC_GROUPS).flat() as [string, ...string[]];
