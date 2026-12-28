import { lookup as dnsLookup, type LookupAddress } from 'node:dns';
import { request as httpRequest, type IncomingMessage } from 'node:http';
import { request as httpsRequest } from 'node:https';
import { BlockList, isIP, type LookupFunction } from 'node:net';

export interface LinkPreview {
  title: string;
  description: string;
}
export type LinkPreviewer = (url: string) => Promise<LinkPreview | null>;

const MAX_BYTES = 256 * 1024; // titles are in the <head>, near the top
const MAX_REDIRECTS = 3;
const TIMEOUT_MS = 6000;

const privateV4 = new BlockList();
for (const [net, bits] of [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12],
  ['192.0.0.0', 24], ['192.0.2.0', 24], ['192.88.99.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15],
  ['198.51.100.0', 24], ['203.0.113.0', 24], ['224.0.0.0', 4], ['240.0.0.0', 4],
] as const) privateV4.addSubnet(net, bits);
// Public IPv6 is 2000::/3, minus ranges that can wrap an IPv4 address or are for documentation.
const publicV6 = new BlockList();
publicV6.addSubnet('2000::', 3, 'ipv6');
const wrappedV6 = new BlockList();
for (const [net, bits] of [['2001::', 23], ['2001:db8::', 32], ['2002::', 16]] as const) wrappedV6.addSubnet(net, bits, 'ipv6');

export function isPublicAddress(address: string): boolean {
  if (isIP(address) === 4) return !privateV4.check(address);
  return isIP(address) === 6 && publicV6.check(address, 'ipv6') && !wrappedV6.check(address, 'ipv6');
}

/**
 * DNS lookup that refuses internal addresses. It runs for the connection itself, so a name can't
 * pass a check first and then point somewhere internal.
 */
const publicLookup: LookupFunction = (hostname, options, callback) => {
  dnsLookup(hostname, { ...options, all: true }, (err, found) => {
    const addresses = found as LookupAddress[] | undefined;
    if (err || !addresses?.length) return callback(err ?? new Error('No address'), '', 4);
    if (!addresses.every((a) => isPublicAddress(a.address))) return callback(new Error('Address not allowed'), '', 4);
    if (options.all) return callback(null, addresses);
    callback(null, addresses[0].address, addresses[0].family);
  });
};

/** Users choose these links, so the server must never be talked into calling itself or its network. */
export function allowedUrl(value: string, from?: URL): URL | null {
  if (!URL.canParse(value, from)) return null;
  const url = new URL(value, from);
  if (!['http:', 'https:'].includes(url.protocol) || url.port || url.username || url.password) return null;
  const host = url.hostname.replace(/^\[|\]$/g, '');
  // An address written as numbers skips the DNS lookup, so it is checked here.
  return isIP(host) && !isPublicAddress(host) ? null : url;
}

const open = (url: URL, signal: AbortSignal) =>
  new Promise<IncomingMessage>((resolve, reject) => {
    const request = url.protocol === 'https:' ? httpsRequest : httpRequest;
    request(url, { signal, lookup: publicLookup, headers: { accept: 'text/html', 'accept-encoding': 'identity', 'user-agent': 'Mozilla/5.0 (compatible; LinkPreview/1.0)' } }, resolve)
      .on('error', reject)
      .end();
  });

export const fetchLinkPreview: LinkPreviewer = async (link) => {
  const signal = AbortSignal.timeout(TIMEOUT_MS);
  let url = allowedUrl(link);
  try {
    for (let hop = 0; url && hop <= MAX_REDIRECTS; hop++) {
      const res = await open(url, signal);
      const status = res.statusCode ?? 0;
      if (status >= 300 && status < 400 && res.headers.location) {
        res.destroy();
        url = allowedUrl(res.headers.location, url);
        continue;
      }
      if (status !== 200 || !/text\/html|xhtml/.test(res.headers['content-type'] ?? '')) {
        res.destroy();
        return null;
      }
      const chunks: Buffer[] = [];
      let size = 0;
      for await (const chunk of res) {
        chunks.push(chunk as Buffer);
        size += (chunk as Buffer).length;
        if (size >= MAX_BYTES) break;
      }
      return parsePreview(Buffer.concat(chunks).toString('utf8'));
    }
  } catch {
    // Slow, broken or refused pages simply have no preview.
  }
  return null;
};

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
const clean = (text: string, max: number) =>
  text
    .replace(/&(?:#(\d{1,7})|#x([\da-f]{1,6})|(\w+));/gi, (all, dec?: string, hex?: string, name?: string) => {
      if (name) return ENTITIES[name.toLowerCase()] ?? all;
      const code = dec ? Number(dec) : parseInt(hex!, 16);
      return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '';
    })
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max);

export function parsePreview(html: string): LinkPreview | null {
  const meta = new Map<string, string>();
  for (const [tag] of html.matchAll(/<meta\b[^>]{0,2000}>/gi)) {
    const attribute = (name: string) => {
      const m = tag.match(new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, 'i'));
      return m?.[1] ?? m?.[2];
    };
    const key = (attribute('property') ?? attribute('name'))?.toLowerCase();
    const content = attribute('content');
    if (key && content && !meta.has(key)) meta.set(key, content);
  }
  const title = clean(meta.get('og:title') ?? html.match(/<title[^>]{0,200}>([^<]{0,1000})/i)?.[1] ?? '', 200);
  if (!title) return null;
  return { title, description: clean(meta.get('og:description') ?? meta.get('description') ?? '', 300) };
}
