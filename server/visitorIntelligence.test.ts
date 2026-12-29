import test from 'node:test';
import assert from 'node:assert/strict';
import {
  assessIpRiskAndAsn,
  computeIdleCappedDeltaSeconds,
  csvEscapeCell,
  extractUtmParams,
  isBotUserAgent,
  isPrivateIp,
  isValidVisitorId,
  normalizeIp,
  parseUserAgentAndHints,
} from './visitorIntelligence.ts';

test('normalizeIp handles IPv4-mapped IPv6 and comma-separated lists', () => {
  assert.equal(normalizeIp('::ffff:192.168.1.5'), '192.168.1.5');
  assert.equal(normalizeIp('203.0.113.10, 10.0.0.1'), '203.0.113.10');
  assert.equal(normalizeIp('invalid-host'), '');
});

test('isPrivateIp distinguishes private and public addresses', () => {
  assert.equal(isPrivateIp('127.0.0.1'), true);
  assert.equal(isPrivateIp('192.168.1.25'), true);
  assert.equal(isPrivateIp('10.0.5.1'), true);
  assert.equal(isPrivateIp('::1'), true);
  assert.equal(isPrivateIp('8.8.8.8'), false);
});

test('isBotUserAgent detects crawlers, headless browsers, and HTTP clients', () => {
  assert.equal(isBotUserAgent('Googlebot/2.1 (+http://www.google.com/bot.html)').isBot, true);
  assert.equal(isBotUserAgent('HeadlessChrome/125.0.0.0').isBot, true);
  assert.equal(isBotUserAgent('curl/8.4.0').isBot, true);
  assert.equal(isBotUserAgent('').isBot, true);
  assert.equal(
    isBotUserAgent(
      'Mozilla/5.0 (Linux; Android 14; SM-S918B) AppleWebKit/537.36 Chrome/126.0.0.0 Mobile Safari/537.36'
    ).isBot,
    false
  );
});

test('assessIpRiskAndAsn scores VPN, Proxy, Tor, Hosting, and local IPs honestly', () => {
  const local = assessIpRiskAndAsn({ isp: 'Local' }, '127.0.0.1');
  assert.equal(local.riskScore, 0);
  assert.deepEqual(local.riskFlags, ['local_private']);

  const vpn = assessIpRiskAndAsn({ asn: 212238, isp: 'NordVPN Datacenter', org: 'M247 Ltd' }, '185.220.100.5');
  assert.equal(vpn.asn, 'AS212238');
  assert.equal(vpn.isVpn, true);
  assert.equal(vpn.isHosting, true);
  assert.ok(vpn.riskScore >= 55);

  const tor = assessIpRiskAndAsn(
    { asn: 'AS1234', isp: 'Tor Exit Node', security: { tor: true, proxy: true } },
    '198.51.100.1'
  );
  assert.equal(tor.isTor, true);
  assert.equal(tor.isProxy, true);
  assert.equal(tor.riskScore, 100);

  const residential = assessIpRiskAndAsn({ asn: 24186, isp: 'Bangladesh Telecommunications Company Limited' }, '103.50.10.2');
  assert.equal(residential.riskScore, 0);
  assert.equal(residential.asn, 'AS24186');
});

test('extractUtmParams extracts tags from both explicit body and URL query', () => {
  const utm = extractUtmParams(
    { utmSource: 'facebook' },
    '/?utm_medium=social&utm_campaign=eid_movies&utm_term=hindi'
  );
  assert.equal(utm.utmSource, 'facebook');
  assert.equal(utm.utmMedium, 'social');
  assert.equal(utm.utmCampaign, 'eid_movies');
  assert.equal(utm.utmTerm, 'hindi');
  assert.equal(utm.utmContent, '');
});

test('parseUserAgentAndHints detects requested mobile and exposed desktop brands accurately', () => {
  const samsung = parseUserAgentAndHints(
    'Mozilla/5.0 (Linux; Android 14; SM-S918B) AppleWebKit/537.36 Chrome/126.0.0.0 Mobile Safari/537.36',
    {
      language: 'bn-BD',
      timezone: 'Asia/Dhaka',
      viewport: '412x915',
      cpuCores: 8,
      deviceMemory: 8,
      connectionType: '4g',
      downlink: 12.5,
      rtt: 85,
    }
  );
  assert.equal(samsung.deviceBrand, 'Samsung');
  assert.equal(samsung.deviceModel, 'SM-S918B');
  assert.equal(samsung.deviceType, 'Mobile');
  assert.equal(samsung.osName, 'Android');
  assert.equal(samsung.osVersion, '14');
  assert.equal(samsung.language, 'bn-BD');
  assert.equal(samsung.timezone, 'Asia/Dhaka');
  assert.equal(samsung.cpuCores, 8);
  assert.equal(samsung.downlink, 12.5);

  const redmi = parseUserAgentAndHints(
    'Mozilla/5.0 (Linux; Android 13; Redmi Note 12 Pro) AppleWebKit/537.36 Chrome/124.0.0.0 Mobile Safari/537.36'
  );
  assert.equal(redmi.deviceBrand, 'Redmi');

  const iphone = parseUserAgentAndHints(
    'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 Version/17.4 Mobile Safari/604.1'
  );
  assert.equal(iphone.deviceBrand, 'Apple iPhone');
  assert.equal(iphone.osName, 'iOS');
  assert.equal(iphone.osVersion, '17.4');
  assert.equal(iphone.browserName, 'Safari');

  const dellHint = parseUserAgentAndHints(
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/126.0.0.0 Safari/537.36',
    { model: 'Dell Latitude 5430', platform: 'Windows', platformVersion: '15.0.0' }
  );
  assert.equal(dellHint.deviceBrand, 'Dell');
  assert.equal(dellHint.osVersion, '11');

  const genericWin = parseUserAgentAndHints(
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/126.0.0.0 Safari/537.36'
  );
  assert.equal(genericWin.deviceBrand, 'Unknown');

  const tecno = parseUserAgentAndHints(
    'Mozilla/5.0 (Linux; Android 13; TECNO CK7n) AppleWebKit/537.36 Chrome/125.0.0.0 Mobile Safari/537.36'
  );
  assert.equal(tecno.deviceBrand, 'Tecno');

  const infinix = parseUserAgentAndHints(
    'Mozilla/5.0 (Linux; Android 13; Infinix X6833B) AppleWebKit/537.36 Chrome/125.0.0.0 Mobile Safari/537.36'
  );
  assert.equal(infinix.deviceBrand, 'Infinix');
});

test('computeIdleCappedDeltaSeconds caps deltas and ignores long idle gaps', () => {
  const now = 1_000_000;
  assert.equal(computeIdleCappedDeltaSeconds(now - 25_000, now), 25);
  assert.equal(computeIdleCappedDeltaSeconds(now - 90_000, now), 60);
  assert.equal(computeIdleCappedDeltaSeconds(now - 600_000, now), 0);
});

test('csvEscapeCell neutralizes formula injection prefixes', () => {
  assert.equal(csvEscapeCell('=CMD|"/c calc"!A0'), `"'=CMD|""/c calc""!A0"`);
  assert.equal(csvEscapeCell('+1234'), `"'+1234"`);
  assert.equal(csvEscapeCell('Normal City'), '"Normal City"');
});

test('isValidVisitorId rejects unsafe strings', () => {
  assert.equal(isValidVisitorId('vis_a1b2c3d4e5f6'), true);
  assert.equal(isValidVisitorId('../bad'), false);
  assert.equal(isValidVisitorId('short'), false);
});
