/** SnapForU groups and topics. The ids must match server/src/topics.ts. */
export const TOPIC_GROUPS: { id: string; label: string; topics: { id: string; label: string }[] }[] = [
  {
    id: 'entertainment',
    label: '🎬 Entertainment',
    topics: [
      { id: 'movies', label: 'Movies' },
      { id: 'music', label: 'Music' },
      { id: 'web_series', label: 'Web series' },
      { id: 'trailers', label: 'Trailers' },
      { id: 'short_films', label: 'Short films' },
      { id: 'daily_soaps', label: 'Daily soaps' },
      { id: 'plays', label: 'Plays' },
    ],
  },
  {
    id: 'tech',
    label: '📱 Tech',
    topics: [
      { id: 'mobiles', label: 'Mobiles & tablets' },
      { id: 'laptops', label: 'Laptops' },
      { id: 'cameras', label: 'Cameras' },
      { id: 'tvs', label: 'TVs' },
    ],
  },
  { id: 'automobile', label: '🚗 Automobile', topics: [{ id: 'cars', label: 'Cars' }, { id: 'bikes', label: 'Bikes' }] },
  { id: 'informative', label: '💡 Informative', topics: [{ id: 'informative', label: 'Informative' }] },
  { id: 'jobs', label: '💼 Jobs', topics: [{ id: 'jobs', label: 'Jobs' }] },
  { id: 'fashion', label: '👗 Fashion', topics: [{ id: 'fashion', label: 'Fashion' }] },
];

export const topicLabel = (id: string) => TOPIC_GROUPS.flatMap((g) => g.topics).find((x) => x.id === id)?.label ?? id;
