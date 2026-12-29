import crypto from 'node:crypto';
import net from 'node:net';
import type { Request } from 'express';

export interface ClientHintsInput {
  model?: string;
  platform?: string;
  platformVersion?: string;
  architecture?: string;
  fullVersionList?: Array<{ brand?: string; version?: string }>;
  mobile?: boolean | string;
  screenResolution?: string;
  viewport?: string;
  language?: string;
  timezone?: string;
  cpuCores?: number | string;
  deviceMemory?: number | string;
  touchPoints?: number | string;
  connectionType?: string;
  downlink?: number | string;
  rtt?: number | string;
  saveData?: boolean | string;
  loggedInUserId?: string;
  networkInfo?: string;
}

export interface ParsedDeviceInfo {
  deviceBrand: string;
  deviceModel: string;
  deviceType: 'Mobile' | 'Desktop' | 'Tablet' | 'Smart TV' | 'Unknown';
  osName: string;
  osVersion: string;
  browserName: string;
  browserVersion: string;
  userAgent: string;
  screenResolution: string;
  viewport: string;
  language: string;
  timezone: string;
  cpuCores: number | null;
  deviceMemory: number | null;
  touchPoints: number | null;
  connectionType: string;
  downlink: number | null;
  rtt: number | null;
  saveData: boolean;
  isBot: boolean;
  botName: string;
}

export interface BotCheckResult {
  isBot: boolean;
  botName: string;
}

export interface IpRiskAssessment {
  asn: string;
  isVpn: boolean;
  isProxy: boolean;
  isTor: boolean;
  isHosting: boolean;
  riskScore: number;
  riskFlags: string[];
}

export interface GeoLookupResult {
  country: string;
  countryCode: string;
  city: string;
  region: string;
  latitude: number | null;
  longitude: number | null;
  isp: string;
  connectionProvider: string;
  networkInfo: string;
  asn: string;
  isVpn: boolean;
  isProxy: boolean;
  isTor: boolean;
  isHosting: boolean;
  isLocal: boolean;
  riskScore: number;
  riskFlags: string[];
}

export interface UtmParams {
  utmSource: string;
  utmMedium: string;
  utmCampaign: string;
  utmTerm: string;
  utmContent: string;
}

export function normalizeIp(raw: string): string {
  let ip = String(raw || '').trim();
  if (ip.includes(',')) {
    ip = ip.split(',')[0].trim();
  }
  if (ip.startsWith('::ffff:')) {
    ip = ip.slice(7);
  }
  // Strip port on bracketed IPv6 or IPv4:port
  if (ip.startsWith('[') && ip.includes(']')) {
    ip = ip.slice(1, ip.indexOf(']'));
  } else if (/^\d{1,3}(?:\.\d{1,3}){3}:\d+$/.test(ip)) {
    ip = ip.split(':')[0];
  }
  return net.isIP(ip) ? ip : '';
}

export function extractClientIp(req: Request): string {
  const cfIp = req.headers['cf-connecting-ip'];
  if (typeof cfIp === 'string' && cfIp.trim()) {
    const candidate = normalizeIp(cfIp);
    if (candidate) return candidate;
  }
  const xff = req.headers['x-forwarded-for'];
  if (typeof xff === 'string' && xff.trim()) {
    const candidate = normalizeIp(xff);
    if (candidate) return candidate;
  }
  const realIp = req.headers['x-real-ip'];
  if (typeof realIp === 'string' && realIp.trim()) {
    const candidate = normalizeIp(realIp);
    if (candidate) return candidate;
  }
  const fallback = normalizeIp(req.ip || req.socket?.remoteAddress || '');
  return fallback || '0.0.0.0';
}

export function isPrivateIp(ip: string): boolean {
  if (!ip || net.isIP(ip) === 0) return true;
  if (net.isIPv4(ip)) {
    const parts = ip.split('.').map(Number);
    if (parts[0] === 0 || parts[0] === 10 || parts[0] === 127) return true;
    if (parts[0] === 169 && parts[1] === 254) return true;
    if (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) return true;
    if (parts[0] === 192 && parts[1] === 168) return true;
    if (parts[0] === 100 && parts[1] >= 64 && parts[1] <= 127) return true;
    return false;
  }
  const lower = ip.toLowerCase();
  if (lower === '::1' || lower === '::') return true;
  if (lower.startsWith('fc') || lower.startsWith('fd') || lower.startsWith('fe80:')) return true;
  return false;
}

export function isBotUserAgent(rawUa: string): BotCheckResult {
  const ua = String(rawUa || '').trim();
  if (!ua || ua.length < 10) {
    return { isBot: true, botName: 'Empty/Minimal UA' };
  }

  const knownBots: Array<[string, RegExp]> = [
    ['Googlebot', /googlebot|adsbot-google|mediapartners-google|google-inspectiontool|apis-google/i],
    ['Bingbot', /bingbot|bingpreview|adidxbot|msnbot/i],
    ['DuckDuckBot', /duckduckbot/i],
    ['YandexBot', /yandex(?:bot|images|mobilebot)/i],
    ['Baiduspider', /baiduspider/i],
    ['Applebot', /applebot/i],
    ['Meta Crawler', /facebookexternalhit|facebot|meta-externalagent|instagram/i],
    ['Twitterbot', /twitterbot/i],
    ['TelegramBot', /telegrambot/i],
    ['Discordbot', /discordbot/i],
    ['WhatsApp Preview', /whatsapp/i],
    ['Slackbot', /slackbot/i],
    ['LinkedInBot', /linkedinbot/i],
    ['AI Crawler', /gptbot|chatgpt-user|claudebot|anthropic-ai|perplexitybot|ccbot|bytespider|google-extended/i],
    ['SEO Crawler', /ahrefsbot|semrushbot|mj12bot|dotbot|petalbot|screaming frog|rogerbot|seznambot/i],
    ['Headless Browser', /headlesschrome|phantomjs|puppeteer|playwright|selenium|webdriver/i],
    ['Performance Probe', /lighthouse|gtmetrix|pagespeed|pingdom|uptimerobot|statuscake|datadog/i],
    ['HTTP Client', /\b(?:curl|wget|python-requests|python-urllib|aiohttp|httpx|node-fetch|undici|axios|go-http-client|java\/|libwww-perl|okhttp|scrapy|postmanruntime)\b/i],
    ['Generic Bot', /\b(?:bot|crawler|spider|scraper|slurp|archiver|fetcher|monitor)\b/i],
  ];

  for (const [label, pattern] of knownBots) {
    if (pattern.test(ua)) {
      return { isBot: true, botName: label };
    }
  }
  return { isBot: false, botName: '' };
}

export function isValidVisitorId(id: unknown): id is string {
  return typeof id === 'string' && /^[a-zA-Z0-9_-]{8,96}$/.test(id.trim());
}

export function generateVisitorId(): string {
  return `vis_${crypto.randomBytes(10).toString('hex')}`;
}

export function generateReferralCode(): string {
  return `sf_${crypto.randomBytes(5).toString('hex')}`;
}

export function computeIdleCappedDeltaSeconds(
  lastHeartbeatMs: number,
  nowMs: number,
  maxDeltaSeconds = 60
): number {
  if (!Number.isFinite(lastHeartbeatMs) || lastHeartbeatMs <= 0) return 0;
  const rawSeconds = Math.floor((nowMs - lastHeartbeatMs) / 1000);
  if (rawSeconds <= 0) return 0;
  // Ignore long idle gaps (e.g., background/sleeping tabs returning hours later)
  if (rawSeconds > 180) return 0;
  return Math.min(maxDeltaSeconds, rawSeconds);
}

function clampPositiveInt(raw: unknown, max: number): number | null {
  const num = Number(raw);
  if (!Number.isFinite(num) || num <= 0) return null;
  return Math.min(max, Math.round(num));
}

function clampPositiveFloat(raw: unknown, max: number): number | null {
  const num = Number(raw);
  if (!Number.isFinite(num) || num < 0) return null;
  return Math.min(max, Math.round(num * 100) / 100);
}

function extractBrowserFromFullVersionList(
  list: ClientHintsInput['fullVersionList']
): { name: string; version: string } | null {
  if (!Array.isArray(list) || list.length === 0) return null;
  const preferred: Array<[string, RegExp]> = [
    ['Edge', /microsoft edge/i],
    ['Opera', /opera/i],
    ['Samsung Internet', /samsung/i],
    ['Brave', /brave/i],
    ['Chrome', /google chrome/i],
    ['Chromium', /chromium/i],
  ];
  for (const [label, re] of preferred) {
    const match = list.find((item) => item && typeof item.brand === 'string' && re.test(item.brand));
    if (match && match.version) {
      return { name: label, version: String(match.version).slice(0, 32) };
    }
  }
  return null;
}

export function extractUtmParams(
  explicit: Partial<Record<keyof UtmParams, unknown>> = {},
  pagePath = ''
): UtmParams {
  let urlParams = new URLSearchParams();
  if (pagePath && pagePath.includes('?')) {
    try {
      urlParams = new URLSearchParams(pagePath.slice(pagePath.indexOf('?') + 1));
    } catch {
      urlParams = new URLSearchParams();
    }
  }
  const pick = (key: keyof UtmParams, queryKey: string) =>
    String(explicit[key] || urlParams.get(queryKey) || '')
      .trim()
      .replace(/[\r\n\t]/g, ' ')
      .slice(0, 120);

  return {
    utmSource: pick('utmSource', 'utm_source'),
    utmMedium: pick('utmMedium', 'utm_medium'),
    utmCampaign: pick('utmCampaign', 'utm_campaign'),
    utmTerm: pick('utmTerm', 'utm_term'),
    utmContent: pick('utmContent', 'utm_content'),
  };
}

export function parseUserAgentAndHints(
  rawUa: string,
  hints: ClientHintsInput = {}
): ParsedDeviceInfo {
  const ua = String(rawUa || '').slice(0, 600);
  const uaLower = ua.toLowerCase();
  const botCheck = isBotUserAgent(ua);

  const hintModel = String(hints.model || '').trim().slice(0, 100);
  const hintPlatform = String(hints.platform || '').trim().slice(0, 60);
  const hintPlatformVersion = String(hints.platformVersion || '').trim().slice(0, 40);
  const screenResolution = String(hints.screenResolution || '')
    .trim()
    .replace(/[^0-9xX]/g, '')
    .slice(0, 24);
  const viewport = String(hints.viewport || '')
    .trim()
    .replace(/[^0-9xX]/g, '')
    .slice(0, 24);
  const language = String(hints.language || '')
    .trim()
    .replace(/[^a-zA-Z0-9,_-]/g, '')
    .slice(0, 40);
  const timezone = String(hints.timezone || '')
    .trim()
    .replace(/[^a-zA-Z0-9/_+-]/g, '')
    .slice(0, 60);
  const connectionType = String(hints.connectionType || hints.networkInfo || '')
    .trim()
    .replace(/[^a-zA-Z0-9\s/_.-]/g, '')
    .slice(0, 60);

  // Device Type
  let deviceType: ParsedDeviceInfo['deviceType'] = 'Unknown';
  if (/smart-?tv|tizen|web0s|webos|googletv|appletv|hbbtv|netcast|roku|crkey|aft[a-z]/i.test(ua)) {
    deviceType = 'Smart TV';
  } else if (/ipad|tablet|playbook|silk|(android(?!.*mobile))/i.test(ua)) {
    deviceType = 'Tablet';
  } else if (
    /mobi|iphone|ipod|android.*mobile|windows phone|blackberry/i.test(ua) ||
    hints.mobile === true ||
    hints.mobile === 'true'
  ) {
    deviceType = 'Mobile';
  } else if (ua.length > 0 && /windows nt|macintosh|x11|linux|cros/i.test(ua)) {
    deviceType = 'Desktop';
  }

  // OS & Version
  let osName = 'Unknown';
  let osVersion = 'Unknown';
  const androidMatch = ua.match(/Android\s+([0-9.]+)/i);
  const iosMatch = ua.match(/(?:iPhone OS|CPU OS|CPU iPhone OS)\s+([0-9_]+)/i);
  const winMatch = ua.match(/Windows NT\s+([0-9.]+)/i);
  const macMatch = ua.match(/Mac OS X\s+([0-9_]+)/i);
  const crosMatch = ua.match(/CrOS\s+\S+\s+([0-9.]+)/i);

  if (androidMatch) {
    osName = 'Android';
    osVersion =
      hintPlatform.toLowerCase() === 'android' && hintPlatformVersion
        ? hintPlatformVersion
        : androidMatch[1];
  } else if (iosMatch) {
    osName = uaLower.includes('ipad') ? 'iPadOS' : 'iOS';
    osVersion = iosMatch[1].replace(/_/g, '.');
  } else if (winMatch) {
    osName = 'Windows';
    if (hintPlatform.toLowerCase() === 'windows' && hintPlatformVersion) {
      const major = parseInt(hintPlatformVersion.split('.')[0], 10);
      osVersion = Number.isFinite(major) && major >= 13 ? '11' : major >= 1 ? '10' : hintPlatformVersion;
    } else {
      const map: Record<string, string> = {
        '10.0': '10/11',
        '6.3': '8.1',
        '6.2': '8',
        '6.1': '7',
      };
      osVersion = map[winMatch[1]] || winMatch[1];
    }
  } else if (macMatch) {
    osName = 'macOS';
    osVersion =
      hintPlatform.toLowerCase() === 'macos' && hintPlatformVersion
        ? hintPlatformVersion
        : macMatch[1].replace(/_/g, '.');
  } else if (crosMatch) {
    osName = 'ChromeOS';
    osVersion = crosMatch[1];
  } else if (/linux/i.test(ua)) {
    osName = 'Linux';
  } else if (hintPlatform) {
    osName = hintPlatform;
    if (hintPlatformVersion) osVersion = hintPlatformVersion;
  }

  // Browser & Version (prefer Client Hints fullVersionList when available)
  let browserName = 'Unknown';
  let browserVersion = 'Unknown';
  const chBrowser = extractBrowserFromFullVersionList(hints.fullVersionList);
  if (chBrowser) {
    browserName = chBrowser.name;
    browserVersion = chBrowser.version;
  } else {
    const browserChecks: Array<[string, RegExp]> = [
      ['Edge', /Edg(?:A|iOS)?\/([0-9.]+)/i],
      ['Opera', /(?:OPR|Opera)\/([0-9.]+)/i],
      ['Samsung Internet', /SamsungBrowser\/([0-9.]+)/i],
      ['UC Browser', /UCBrowser\/([0-9.]+)/i],
      ['Brave', /Brave\/([0-9.]+)/i],
      ['Firefox', /(?:Firefox|FxiOS)\/([0-9.]+)/i],
      ['Chrome', /(?:Chrome|CriOS)\/([0-9.]+)/i],
      ['Safari', /Version\/([0-9.]+).*Safari/i],
    ];
    for (const [name, re] of browserChecks) {
      const m = ua.match(re);
      if (m) {
        browserName = name;
        browserVersion = m[1];
        break;
      }
    }
  }

  // Device Brand & Model (never fabricates hidden desktop OEMs like HP/Dell/Lenovo)
  const combinedForBrand = `${hintModel} ${ua}`.trim();
  let deviceBrand = 'Unknown';
  let deviceModel = hintModel || 'Unknown';

  // Extract Android UA model token like "Android 14; SM-S918B Build/..."
  if (deviceModel === 'Unknown') {
    const uaModelMatch = ua.match(/Android\s+[0-9.]+;\s*([^;)]+?)(?:\s+Build\/|[;)])/i);
    if (uaModelMatch && uaModelMatch[1]) {
      const candidate = uaModelMatch[1].trim();
      if (candidate && candidate.toLowerCase() !== 'k' && candidate.toLowerCase() !== 'wv') {
        deviceModel = candidate.slice(0, 100);
      }
    }
  }

  const brandPatterns: Array<[string, RegExp]> = [
    ['Apple', /\b(?:iPhone|iPad|iPod|Macintosh|Mac OS X)\b/i],
    ['Samsung', /\b(?:Samsung|SM-[A-Z0-9]+|GT-[A-Z0-9]+|SCH-[A-Z0-9]+|Galaxy)\b/i],
    ['POCO', /\b(?:POCO|M2012K11AG|2201116PG|23049PCD8G|2311DRK48I)\b/i],
    ['Redmi', /\b(?:Redmi|2201117|2201116|23021RAA|23129RAA|M2101K7)\b/i],
    ['Xiaomi', /\b(?:Xiaomi|Mi\s+[0-9]|MIUI|2210132|23127PN)\b/i],
    ['OnePlus', /\b(?:OnePlus|ONEPLUS|CPH2449|CPH2581|LE21\d{2}|IN20\d{2}|NE22\d{2}|PJ[A-Z0-9]+)\b/i],
    ['Realme', /\b(?:Realme|RMX[0-9]{4})\b/i],
    ['OPPO', /\b(?:OPPO|CPH[0-9]{4})\b/i],
    ['Vivo', /\b(?:vivo|V[0-9]{4}[A-Z]?|iQOO)\b/i],
    ['Google Pixel', /\b(?:Pixel\s*[0-9A-Za-z\s]*)\b/i],
    ['Motorola', /\b(?:Motorola|moto\s+[a-z0-9]+|XT[0-9]{4})\b/i],
    ['Huawei', /\b(?:Huawei|HUAWEI|HarmonyOS|EMUI|ELE-L|VOG-L|ANA-N|ELS-N)\b/i],
    ['Honor', /\b(?:HONOR|Honor)\b/i],
    ['Nothing', /\b(?:Nothing Phone|A063|A065|A142)\b/i],
    ['Nokia', /\b(?:Nokia|TA-[0-9]{4})\b/i],
    ['Sony', /\b(?:Xperia|SO-[0-9]{2}[A-Z])\b/i],
    ['Tecno', /\b(?:TECNO|Tecno)\b/i],
    ['Infinix', /\b(?:Infinix|INFINIX)\b/i],
    // Desktop OEMs — only match when genuinely exposed in UA or Client Hints
    ['HP', /\b(?:Hewlett-Packard|HP\s+(?:Pavilion|Envy|Spectre|EliteBook|ProBook|Omen|Victus|Laptop))\b/i],
    ['Dell', /\b(?:Dell|Latitude|Inspiron|XPS|Alienware)\b/i],
    ['Lenovo', /\b(?:Lenovo|ThinkPad|IdeaPad|Yoga|Legion)\b/i],
    ['Asus', /\b(?:ASUS|Asus|ZenBook|ROG|VivoBook)\b/i],
    ['Acer', /\b(?:Acer|Aspire|Predator|Nitro)\b/i],
    ['Microsoft', /\b(?:Surface(?:\s+(?:Pro|Laptop|Book|Go))?)\b/i],
  ];

  for (const [brand, re] of brandPatterns) {
    if (re.test(combinedForBrand)) {
      if (brand === 'Apple') {
        deviceBrand = /iPhone/i.test(ua)
          ? 'Apple iPhone'
          : /iPad/i.test(ua)
          ? 'Apple iPad'
          : 'Apple';
        if (deviceModel === 'Unknown') {
          deviceModel = /iPhone/i.test(ua) ? 'iPhone' : /iPad/i.test(ua) ? 'iPad' : 'Mac';
        }
      } else {
        deviceBrand = brand;
      }
      break;
    }
  }

  return {
    deviceBrand,
    deviceModel,
    deviceType,
    osName,
    osVersion,
    browserName,
    browserVersion,
    userAgent: ua || 'Unknown',
    screenResolution: screenResolution || 'Unknown',
    viewport: viewport || 'Unknown',
    language: language || 'Unknown',
    timezone: timezone || 'Unknown',
    cpuCores: clampPositiveInt(hints.cpuCores, 256),
    deviceMemory: clampPositiveFloat(hints.deviceMemory, 128),
    touchPoints: hints.touchPoints !== undefined ? clampPositiveFloat(hints.touchPoints, 50) : null,
    connectionType: connectionType || 'Unknown',
    downlink: hints.downlink !== undefined ? clampPositiveFloat(hints.downlink, 10000) : null,
    rtt: hints.rtt !== undefined ? clampPositiveInt(hints.rtt, 60000) : null,
    saveData: hints.saveData === true || hints.saveData === 'true',
    isBot: botCheck.isBot,
    botName: botCheck.botName,
  };
}

export interface RawGeoSecurityPayload {
  asn?: number | string;
  isp?: string;
  org?: string;
  domain?: string;
  security?: {
    vpn?: boolean;
    proxy?: boolean;
    tor?: boolean;
    hosting?: boolean;
    anonymous?: boolean;
  };
  privacy?: {
    vpn?: boolean;
    proxy?: boolean;
    tor?: boolean;
    hosting?: boolean;
    relay?: boolean;
  };
}

export function assessIpRiskAndAsn(
  payload: RawGeoSecurityPayload,
  ip: string
): IpRiskAssessment {
  if (!ip || isPrivateIp(ip)) {
    return {
      asn: '',
      isVpn: false,
      isProxy: false,
      isTor: false,
      isHosting: false,
      riskScore: 0,
      riskFlags: ['local_private'],
    };
  }

  const rawAsn = String(payload.asn || '').trim();
  const asn = rawAsn
    ? rawAsn.toUpperCase().startsWith('AS')
      ? rawAsn.toUpperCase()
      : `AS${rawAsn.replace(/[^0-9]/g, '')}`
    : '';
  const combined = `${payload.isp || ''} ${payload.org || ''} ${payload.domain || ''}`.toLowerCase();

  let isVpn = Boolean(payload.security?.vpn || payload.privacy?.vpn || payload.privacy?.relay);
  let isProxy = Boolean(payload.security?.proxy || payload.privacy?.proxy);
  let isTor = Boolean(payload.security?.tor || payload.privacy?.tor);
  let isHosting = Boolean(payload.security?.hosting || payload.privacy?.hosting);

  // Honest ASN/ISP heuristic indicators (never presented as 100% certainty)
  if (!isTor && /\btor\s*(?:exit|relay|project|network)\b/.test(combined)) {
    isTor = true;
  }
  if (
    !isVpn &&
    /\b(?:nordvpn|protonvpn|proton\s*ag|expressvpn|surfshark|mullvad|cyberghost|private\s*internet\s*access|windscribe|hide\.me|torguard|ipvanish|vyprvpn|warp|cloudflare\s*warp|vpn)\b/.test(
      combined
    )
  ) {
    isVpn = true;
  }
  if (!isProxy && /\b(?:proxy|anonymizer|anonymous|residential\s*proxy|socks)\b/.test(combined)) {
    isProxy = true;
  }
  if (
    !isHosting &&
    /\b(?:amazon(?:aws)?|aws|google\s*(?:cloud|llc)|microsoft\s*(?:azure|corporation)|digitalocean|hetzner|ovh(?:cloud)?|linode|akamai\s*connected|vultr|contabo|oracle\s*cloud|choopa|m247|datacamp|tzulo|hosting|datacenter|data\s*center|vps|colocation|server|cdn77|fastly|fly\.io|render|heroku|railway)\b/.test(
      combined
    )
  ) {
    isHosting = true;
  }

  let riskScore = 0;
  const riskFlags: string[] = [];
  if (isTor) {
    riskScore += 90;
    riskFlags.push('tor');
  }
  if (isVpn) {
    riskScore += 55;
    riskFlags.push('vpn');
  }
  if (isProxy) {
    riskScore += 45;
    riskFlags.push('proxy');
  }
  if (isHosting) {
    riskScore += 30;
    riskFlags.push('hosting');
  }
  riskScore = Math.min(100, riskScore);

  return {
    asn,
    isVpn,
    isProxy,
    isTor,
    isHosting,
    riskScore,
    riskFlags,
  };
}

interface GeoCacheEntry {
  expiresAt: number;
  data: GeoLookupResult;
}
const geoCache = new Map<string, GeoCacheEntry>();
const GEO_TTL_MS = 6 * 60 * 60 * 1000;

export async function lookupGeoForIp(rawIp: string, networkHint = ''): Promise<GeoLookupResult> {
  const ip = normalizeIp(rawIp);
  const safeNetHint = String(networkHint || '').slice(0, 80);

  if (!ip || isPrivateIp(ip)) {
    return {
      country: 'Local Network',
      countryCode: 'LO',
      city: 'Private / Local',
      region: 'Internal Network',
      latitude: null,
      longitude: null,
      isp: 'Local / Private Network',
      connectionProvider: 'Local Network',
      networkInfo: safeNetHint || 'Private / Loopback IP',
      asn: '',
      isVpn: false,
      isProxy: false,
      isTor: false,
      isHosting: false,
      isLocal: true,
      riskScore: 0,
      riskFlags: ['local_private'],
    };
  }

  const cached = geoCache.get(ip);
  if (cached && cached.expiresAt > Date.now()) {
    return {
      ...cached.data,
      networkInfo: safeNetHint || cached.data.networkInfo,
    };
  }

  const fallback: GeoLookupResult = {
    country: 'Unknown',
    countryCode: '',
    city: 'Unknown',
    region: 'Unknown',
    latitude: null,
    longitude: null,
    isp: 'Unknown',
    connectionProvider: 'Unknown',
    networkInfo: safeNetHint || 'Unknown',
    asn: '',
    isVpn: false,
    isProxy: false,
    isTor: false,
    isHosting: false,
    isLocal: false,
    riskScore: 0,
    riskFlags: [],
  };

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 2800);
    const resp = await fetch(`https://ipwho.is/${encodeURIComponent(ip)}`, {
      signal: controller.signal,
      headers: { Accept: 'application/json' },
    }).finally(() => clearTimeout(timer));

    if (!resp.ok) return fallback;
    const data = (await resp.json()) as {
      success?: boolean;
      country?: string;
      country_code?: string;
      region?: string;
      city?: string;
      latitude?: number;
      longitude?: number;
      connection?: { isp?: string; org?: string; asn?: number; domain?: string };
      security?: { vpn?: boolean; proxy?: boolean; tor?: boolean; hosting?: boolean; anonymous?: boolean };
    };
    if (data && data.success === false) return fallback;

    let risk = assessIpRiskAndAsn(
      {
        asn: data.connection?.asn,
        isp: data.connection?.isp,
        org: data.connection?.org,
        domain: data.connection?.domain,
        security: data.security,
      },
      ip
    );

    // Optional server-side IPinfo privacy enrichment if owner configures IPINFO_TOKEN
    const ipinfoToken = process.env.IPINFO_TOKEN?.trim();
    if (ipinfoToken) {
      try {
        const c2 = new AbortController();
        const t2 = setTimeout(() => c2.abort(), 2000);
        const r2 = await fetch(
          `https://ipinfo.io/${encodeURIComponent(ip)}/json?token=${encodeURIComponent(ipinfoToken)}`,
          { signal: c2.signal, headers: { Accept: 'application/json' } }
        ).finally(() => clearTimeout(t2));
        if (r2.ok) {
          const d2 = (await r2.json()) as {
            org?: string;
            privacy?: { vpn?: boolean; proxy?: boolean; tor?: boolean; hosting?: boolean; relay?: boolean };
          };
          risk = assessIpRiskAndAsn(
            {
              asn: risk.asn || (d2.org?.match(/^AS\d+/i)?.[0] ?? ''),
              isp: data.connection?.isp || d2.org,
              org: data.connection?.org || d2.org,
              domain: data.connection?.domain,
              security: data.security,
              privacy: d2.privacy,
            },
            ip
          );
        }
      } catch {
        // Optional enrichment failure must not block visit tracking
      }
    }

    const result: GeoLookupResult = {
      country: String(data.country || 'Unknown').slice(0, 100),
      countryCode: String(data.country_code || '').slice(0, 12),
      city: String(data.city || 'Unknown').slice(0, 120),
      region: String(data.region || 'Unknown').slice(0, 120),
      latitude:
        typeof data.latitude === 'number' && Number.isFinite(data.latitude) ? data.latitude : null,
      longitude:
        typeof data.longitude === 'number' && Number.isFinite(data.longitude) ? data.longitude : null,
      isp: String(data.connection?.isp || 'Unknown').slice(0, 160),
      connectionProvider: String(data.connection?.org || data.connection?.isp || 'Unknown').slice(0, 160),
      networkInfo: safeNetHint || (risk.asn ? risk.asn : 'Unknown'),
      asn: risk.asn,
      isVpn: risk.isVpn,
      isProxy: risk.isProxy,
      isTor: risk.isTor,
      isHosting: risk.isHosting,
      isLocal: false,
      riskScore: risk.riskScore,
      riskFlags: risk.riskFlags,
    };

    if (geoCache.size > 500) {
      const firstKey = geoCache.keys().next().value;
      if (firstKey) geoCache.delete(firstKey);
    }
    geoCache.set(ip, { expiresAt: Date.now() + GEO_TTL_MS, data: result });
    return result;
  } catch {
    return fallback;
  }
}

export function csvEscapeCell(value: unknown): string {
  let str = String(value ?? '');
  // Neutralize spreadsheet formula injection characters
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  return `"${str.replace(/"/g, '""')}"`;
}

export function sanitizePagePath(raw: unknown): string {
  const s = String(raw || '/').trim();
  if (!s.startsWith('/')) return '/';
  return s.slice(0, 240);
}
