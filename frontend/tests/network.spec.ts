import { test, expect, request as createRequest, APIRequestContext } from '@playwright/test';
import type { AccessUrl } from '../src/api';

const origin = 'http://127.0.0.1:18080';
const password = 'MovieNight!123';

async function prepareRoom(request: APIRequestContext, label: string) {
  const signup = await request.post('/api/v1/auth/register', {
    headers: { Origin: origin },
    data: { name: label + ' Host', password },
  });
  expect(signup.status()).toBe(200);
  const settings = await (await request.get('/api/v1/settings')).json();
  const room = await (
    await request.post('/api/v1/rooms', { headers: { Origin: origin }, data: { title: label } })
  ).json();
  const invite = await (
    await request.post(`/api/v1/rooms/${room.id}/invites`, { headers: { Origin: origin }, data: {} })
  ).json();
  return {
    addresses: settings.addresses as AccessUrl[],
    roomId: room.id as string,
    invite: invite as { token: string; urls: AccessUrl[] },
  };
}

async function joinRoom(
  connectOrigin: string,
  browserOrigin: string,
  label: string,
  roomId: string,
  invite: { token: string; urls: AccessUrl[] },
) {
  const guest = await createRequest.newContext({
    baseURL: connectOrigin,
    extraHTTPHeaders: { Origin: browserOrigin, Host: new URL(browserOrigin).host },
  });
  try {
    expect((await guest.get('/api/v1/health', { timeout: 5000 })).status()).toBe(200);
    const signup = await guest.post('/api/v1/auth/register', { data: { name: label + ' Guest', password } });
    expect(signup.status()).toBe(200);
    expect(signup.headers()['set-cookie']).not.toContain('; Secure');
    expect(invite.urls.some((item) => item.url.startsWith(browserOrigin + '/#invite='))).toBe(true);
    const redeem = await guest.post('/api/v1/invites/redeem', { data: { token: invite.token } });
    expect(redeem.status()).toBe(200);
    expect((await guest.get('/api/v1/rooms/' + roomId)).status()).toBe(200);
    expect(
      (
        await guest.post('/api/v1/rooms', {
          headers: { Origin: 'http://untrusted.invalid' },
          data: { title: 'Forged' },
        })
      ).status(),
    ).toBe(403);
  } finally {
    await guest.dispose();
  }
}

test('loopback aliases can share the same room', async ({ request }) => {
  const { addresses, roomId, invite } = await prepareRoom(request, 'Alias');
  expect(addresses.some((address) => address.url === 'http://localhost:18080')).toBe(true);
  await joinRoom('http://localhost:18080', 'http://localhost:18080', 'Alias', roomId, invite);
});

test('an advertised LAN origin is authorized on the same room service', async ({ request }) => {
  const { addresses, roomId, invite } = await prepareRoom(request, 'LAN Origin');
  const lan = addresses.find((address) => address.label === 'Same network');
  test.skip(!lan, 'No LAN interface available on this test host.');
  // Route the request over loopback while retaining the advertised LAN Host and Origin.
  // The following test additionally verifies actual IP connectivity when the host permits it.
  await joinRoom(origin, lan!.url, 'LAN Origin', roomId, invite);
});

test('actual LAN address can redeem an invitation', async ({ request }) => {
  test.skip(!process.env.MOVIEDATE_LAN_TEST, 'Set MOVIEDATE_LAN_TEST=1 for a physical LAN route check.');
  const { addresses, roomId, invite } = await prepareRoom(request, 'LAN Route');
  const lan = addresses.find((address) => address.label === 'Same network');
  test.skip(!lan, 'No usable LAN interface found on this test host.');
  const probe = await createRequest.newContext({ baseURL: lan!.url });
  let reachable = false;
  try {
    reachable = (await probe.get('/api/v1/health', { timeout: 5000 })).ok();
  } catch {
    /* The network may be blocked by the host or VPN. */
  } finally {
    await probe.dispose();
  }
  test.skip(!reachable, 'Host network did not deliver HTTP requests to its advertised LAN IP.');
  await joinRoom(lan!.url, lan!.url, 'LAN Route', roomId, invite);
});

test('configured HTTPS origins receive secure session cookies', async ({ request }) => {
  const response = await request.post('/api/v1/auth/register', {
    headers: { Origin: 'https://movies.test' },
    data: { name: 'Secure Cookie', password },
  });
  expect(response.status()).toBe(200);
  expect(response.headers()['set-cookie']).toContain('; Secure');
  expect(response.headers()['set-cookie']).toContain('HttpOnly');
});
