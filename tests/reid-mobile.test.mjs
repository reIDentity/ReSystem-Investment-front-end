// Signing in with reID by a code, below the screens: which answers are accepted, what the platform handler lets through,
// and what a failure says. The screens themselves are tested in sign-in.
import test, { afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { deviceRequest, validDeviceSignIn } from '../src/lib/reid/device.ts';
import { reidLinkOrigin } from '../src/lib/reid/links.ts';
import { proxyConfig, proxyPlatform } from '../src/lib/platform/proxy.ts';
const originalFetch = globalThis.fetch;
afterEach(() => { globalThis.fetch = originalFetch; });
const origin = 'https://app.reidentity.net';
const data = () => ({ status: 'pending', userCode: 'BCDF-GHJK', verificationUrl: origin + '/connect/device?user_code=BCDF-GHJK', qrDataUrl: 'data:image/png;base64,AAAA', interval: 5, expiresAt: new Date(Date.now() + 60000).toISOString() });
test('device QR DTO rejects untrusted destinations, credentials, mismatched codes, expired or unbounded data', () => {
  const valid = data(); assert.ok(validDeviceSignIn(valid, origin));
  for (const change of [{ verificationUrl: 'https://attacker.invalid/connect/device?user_code=BCDF-GHJK' }, { verificationUrl: origin + '/tx-approve' }, { userCode: 'WRNG-CODE' }, { qrDataUrl: 'https://external.invalid/qr' }, { interval: 0 }, { interval: 301 }, { expiresAt: new Date(0).toISOString() }, { verificationUrl: origin + '/connect/device?user_code=BCDF-GHJK&redirect=elsewhere' }]) assert.equal(validDeviceSignIn({ ...valid, ...change }, origin), false);
  assert.equal(reidLinkOrigin('https://app.reidentity.net'), origin);
});
test('BFF device endpoints preserve browser binding, exact origin, CSRF and no-store without permitting GET polling', async () => {
  const config = proxyConfig({ PLATFORM_API_BASE: 'https://api.invalid/v1', PLATFORM_APP_ORIGIN: 'https://investor.invalid', REID_APP_URL: 'https://app.reidentity.net' });
  assert.equal(config.approvalOrigin, origin);
  let calls = 0;
  const fetcher = async (_url, options) => { calls++; assert.equal(options.headers.get('Cookie'), 'resystem_reid_device=synthetic'); return Response.json({ status: 'pending', interval: 5 }); };
  const path = ['auth', 'reid', 'device', 'poll'];
  const request = headers => new Request('https://investor.invalid/api/platform/auth/reid/device/poll', { method: 'POST', headers });
  for (const headers of [{ Origin: 'https://attacker.invalid', 'X-CSRF-Token': 'synthetic' }, { Origin: config.origin }]) assert.equal((await proxyPlatform(request(headers), path, config, fetcher)).status, 403);
  const good = await proxyPlatform(request({ Origin: config.origin, 'X-CSRF-Token': 'synthetic', Cookie: 'resystem_reid_device=synthetic; foreign=secret' }), path, config, fetcher);
  assert.equal(good.status, 200); assert.match(good.headers.get('Cache-Control'), /no-store/); assert.equal(calls, 1);
  assert.equal((await proxyPlatform(new Request('https://investor.invalid/api/platform/auth/reid/device/poll'), path, config, fetcher)).status, 404);
});
test('device errors distinguish expired browser session, throttling and service failure without displaying upstream content', async () => {
  for (const [status, expected] of [[401, /Refresh this page/], [403, /Refresh this page/], [405, /being updated/], [415, /Refresh this page to update sign-in/], [429, /wait a minute/], [502, /couldn’t connect to reID/], [503, /couldn’t connect to reID/]]) {
    globalThis.fetch = async () => Response.json({ message: 'DO_NOT_DISPLAY' }, { status });
    await assert.rejects(deviceRequest('POST', 'auth/reid/device', 'synthetic'), error => expected.test(error.message) && !error.message.includes('DO_NOT_DISPLAY'));
  }
  globalThis.fetch = async () => { throw new TypeError('Internal transport detail'); };
  await assert.rejects(deviceRequest('POST', 'auth/reid/device', 'synthetic'), /Check your connection/);
  globalThis.fetch = async () => new Response('<html>Internal proxy detail</html>', { status: 200 });
  await assert.rejects(deviceRequest('POST', 'auth/reid/device', 'synthetic'), /couldn’t verify the sign-in response/);
});
