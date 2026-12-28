/*
 * Opens a link the way a judge would, without an account, and says whether it works. The addresses come from
 * people, so the server only ever connects to public internet addresses: every hop's address is checked at the
 * moment of connecting, which also covers names that point at (or are later switched to) a private network.
 */
import { lookup as dnsLookup } from 'node:dns';
import { request as httpRequest, type IncomingMessage } from 'node:http';
import { request as httpsRequest } from 'node:https';
import { BlockList, isIP, type LookupFunction } from 'node:net';
import { env } from './env.js';
import type { LinkCheck } from '../../client/src/lib/types.js';

const TIMEOUT_MS = 8000;
const MAX_REDIRECTS = 6;

const privateNets = new BlockList();
for (const [net, bits] of [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12],
  ['192.0.0.0', 24], ['192.0.2.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['198.51.100.0', 24],
  ['203.0.113.0', 24], ['224.0.0.0', 3],
] as const) privateNets.addSubnet(net, bits, 'ipv4');
// Of IPv6, only global addresses (2000::/3) are public, apart from ranges that carry an IPv4 address or are examples
const publicV6 = new BlockList();
publicV6.addSubnet('2000::', 3, 'ipv6');
const specialV6 = new BlockList();
for (const [net, bits] of [['2001::', 23], ['2001:db8::', 32], ['2002::', 16]] as const) specialV6.addSubnet(net, bits, 'ipv6');

export function isPublicAddress(address: string) {
  const kind = isIP(address);
  if (kind === 4) return !privateNets.check(address, 'ipv4');
  return kind === 6 && publicV6.check(address, 'ipv6') && !specialV6.check(address, 'ipv6');
}

class NotPublic extends Error {}
const allowed = (address: string) => env.linkCheckAllowLocal || isPublicAddress(address);

/** DNS for the connection itself, refusing private addresses */
const publicLookup: LookupFunction = (hostname, options, callback) => {
  dnsLookup(hostname, { ...options, all: true }, (err, addresses) => {
    if (err) return callback(err, '', 0);
    const bad = !addresses.length || addresses.some((a) => !allowed(a.address));
    if (bad) return callback(new NotPublic(), '', 0);
    if (options.all) return callback(null, addresses);
    callback(null, addresses[0].address, addresses[0].family);
  });
};

/** One request, without cookies or a body; the answer's body is not read */
function open(url: URL, signal: AbortSignal): Promise<{ status: number; location: string | undefined }> {
  return new Promise((resolve, reject) => {
    const host = url.hostname.replace(/^\[|\]$/g, '');
    if (!/^https?:$/.test(url.protocol) || (!env.linkCheckAllowLocal && url.port) || (isIP(host) && !allowed(host))) {
      reject(new NotPublic());
      return;
    }
    const done = (res: IncomingMessage) => {
      res.destroy();
      resolve({ status: res.statusCode ?? 0, location: res.headers.location });
    };
    const options = {
      signal,
      lookup: publicLookup,
      headers: { 'User-Agent': 'Mozilla/5.0 (compatible; HackcrewLinkCheck/1.0)', Accept: 'text/html,*/*;q=0.8' },
    };
    const req = url.protocol === 'https:' ? httpsRequest(url, options, done) : httpRequest(url, options, done);
    req.on('error', reject);
    req.end();
  });
}

const hostOf = (url: URL) => url.hostname.replace(/^www\./, '');
const CODE_HOSTS = ['github.com', 'gitlab.com', 'bitbucket.org'];
const isSignIn = (url: URL) =>
  /^(accounts\.google\.com|login\.microsoftonline\.com|login\.live\.com)$/.test(url.hostname) ||
  /(^|\/)(log-?in|sign-?in|sign_in)(\/|$)/i.test(url.pathname);

type Finding = Pick<LinkCheck, 'state' | 'message'>;

export async function checkLink(link: string): Promise<Finding> {
  let url: URL;
  try {
    url = new URL(link);
  } catch {
    return { state: 'broken', message: 'This is not a complete web address.' };
  }
  const site = hostOf(url);
  // YouTube answers "OK" even for videos that are gone or private; its embed service tells them apart
  const youtube = /^(m\.)?youtube\.com$|^youtu\.be$/.test(site);
  const target = youtube ? new URL(`https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(link)}`) : url;
  const signal = AbortSignal.timeout(TIMEOUT_MS);
  try {
    let at = target;
    let answer = await open(at, signal);
    for (let hop = 0; answer.status >= 300 && answer.status < 400 && answer.location; hop++) {
      if (hop >= MAX_REDIRECTS) return { state: 'broken', message: 'The link keeps redirecting and never opens.' };
      at = new URL(answer.location, at);
      if (isSignIn(at) && !isSignIn(url)) {
        return { state: 'private', message: 'It asks people to sign in. Change sharing so anyone with the link can open it.' };
      }
      answer = await open(at, signal);
    }
    return judge(answer.status, site, youtube);
  } catch (err) {
    if (err instanceof NotPublic) return { state: 'broken', message: 'Judges cannot reach this address. Use a public web address.' };
    if (signal.aborted) return { state: 'broken', message: 'The site took too long to answer. Open it yourself, then check again.' };
    return { state: 'broken', message: 'The site could not be reached. Check the address, and that the site is running.' };
  }
}

export function judge(status: number, site: string, youtube = false): Finding {
  if (youtube && status !== 200 && status !== 429 && status < 500) {
    return status === 401 || status === 403
      ? { state: 'private', message: 'The video is private or cannot be embedded. Set it to public or unlisted.' }
      : { state: 'broken', message: 'YouTube has no video at this link. It may be private or deleted.' };
  }
  if (status >= 200 && status < 300) return { state: 'ok', message: CODE_HOSTS.includes(site) ? 'Public, and it opens.' : 'It opens.' };
  if (status === 404 && CODE_HOSTS.includes(site)) {
    return { state: 'private', message: 'The repository is private or does not exist. Make it public before you submit.' };
  }
  if (status === 404 || status === 410) return { state: 'broken', message: 'There is no page at this link.' };
  if (status >= 500) return { state: 'broken', message: `The site answered with an error (${status}).` };
  // Sites such as Devpost turn automatic visitors away
  return { state: 'unsure', message: 'This site does not allow automatic checks. Open it in a private window to be sure.' };
}
