import test from 'node:test';
import assert from 'node:assert/strict';
import { createAppServer } from '../src/server.mjs';
import { closeDb } from '../src/db.mjs';

let server;
let baseUrl;
let token;

test.before(async () => {
  const app = createAppServer({ dbPath: ':memory:' });
  server = app.server;
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  baseUrl = `http://127.0.0.1:${port}`;
});

test.after(async () => {
  await new Promise((resolve) => server.close(resolve));
  closeDb();
});

async function apiFetch(path, options = {}) {
  const headers = {
    ...(options.body ? { 'Content-Type': 'application/json' } : {}),
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...(options.headers || {}),
  };
  const res = await fetch(`${baseUrl}${path}`, {
    ...options,
    headers,
    body: options.body ? JSON.stringify(options.body) : undefined,
  });
  return res;
}

test('health endpoint returns ok with EQ presets and quality tiers', async () => {
  const res = await apiFetch('/api/health');
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.status, 'ok');
  assert.ok(body.eqPresets.bass_boost);
  assert.ok(body.qualityTiers.lossless);
});

test('serves web app shell and ES modules', async () => {
  const html = await apiFetch('/');
  assert.equal(html.status, 200);
  const text = await html.text();
  assert.ok(text.includes('Wow Music'));

  const js = await apiFetch('/js/app.js');
  assert.equal(js.status, 200);
  assert.ok(js.headers.get('content-type').includes('javascript'));
});

test('login with demo user returns JWT and preferences', async () => {
  const res = await apiFetch('/api/auth/login', {
    method: 'POST',
    body: { email: 'demo@wowmusic.app', password: 'Password123!' },
  });
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.ok(body.token);
  assert.equal(body.user.email, 'demo@wowmusic.app');
  token = body.token;

  const me = await apiFetch('/api/auth/me');
  assert.equal(me.status, 200);
  const meBody = await me.json();
  assert.equal(meBody.user.id, body.user.id);
});

test('updates theme, EQ, crossfade, and modular home layout preferences', async () => {
  const patch = {
    themeMode: 'amoled',
    dynamicAccent: false,
    accentOverride: '#00C9FF',
    audioQuality: 'lossless',
    crossfadeSeconds: 8,
    eqPreset: 'bass_boost',
    eqBands: [6, 4, 0, 1, 1],
    homeLayout: [
      { id: 'workout', title: 'Workout', enabled: true, pinned: true },
      { id: 'quick_picks', title: 'Quick Picks', enabled: true, pinned: false },
      { id: 'mood_mixes', title: 'Mood Mixes', enabled: false, pinned: false },
    ],
  };
  const res = await apiFetch('/api/preferences', { method: 'PATCH', body: patch });
  assert.equal(res.status, 200);
  const { preferences } = await res.json();
  assert.equal(preferences.themeMode, 'amoled');
  assert.equal(preferences.crossfadeSeconds, 8);
  assert.equal(preferences.audioQuality, 'lossless');

  const feedRes = await apiFetch('/api/feed/home');
  const feed = await feedRes.json();
  assert.equal(feed.sections[0].id, 'workout');
  assert.equal(feed.sections.some((s) => s.id === 'mood_mixes'), false);
});

test('search filters across query, genre, mood, and language', async () => {
  const langRes = await apiFetch('/api/languages');
  assert.equal(langRes.status, 200);
  const langBody = await langRes.json();
  assert.ok(langBody.languages.length >= 15, `Expected >= 15 languages, got ${langBody.languages.length}`);
  const codes = langBody.languages.map((l) => l.code);
  for (const required of ['Hindi', 'Nepali', 'Punjabi', 'Tamil', 'Telugu', 'Bengali', 'Marathi', 'Malayalam', 'English', 'Korean', 'Spanish', 'Japanese', 'French', 'Arabic', 'Portuguese']) {
    assert.ok(codes.includes(required), `Missing language: ${required}`);
  }

  const neRes = await apiFetch('/api/search?language=Nepali');
  assert.equal(neRes.status, 200);
  const neBody = await neRes.json();
  assert.ok(neBody.tracks.length >= 3);
  assert.ok(neBody.tracks.every((t) => t.language === 'Nepali'));

  const hiRes = await apiFetch('/api/search?language=Hindi');
  assert.equal(hiRes.status, 200);
  const hiBody = await hiRes.json();
  assert.ok(hiBody.tracks.length >= 2);
  assert.ok(hiBody.tracks.every((t) => t.language === 'Hindi'));

  const res = await apiFetch('/api/search?mood=Focus');
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.ok(body.tracks.length >= 3);
  assert.ok(body.tracks.every((t) => t.mood === 'Focus'));

  const qRes = await apiFetch('/api/search?q=midnight');
  const qBody = await qRes.json();
  assert.ok(qBody.tracks.some((t) => t.title === 'Midnight Express'));
});

test('preferredLanguages boosts matching languages in personalized Quick Picks', async () => {
  const prefRes = await apiFetch('/api/preferences', {
    method: 'PATCH',
    body: {
      preferredLanguages: ['Tamil', 'Japanese'],
      homeLayout: [
        { id: 'quick_picks', title: 'Quick Picks', enabled: true, pinned: true },
        { id: 'languages_hub', title: 'Explore by Language', enabled: true, pinned: false },
      ],
    },
  });
  assert.equal(prefRes.status, 200);
  const { preferences } = await prefRes.json();
  assert.deepEqual(preferences.preferredLanguages, ['Tamil', 'Japanese']);

  const feedRes = await apiFetch('/api/feed/home');
  const feed = await feedRes.json();
  const quickPicks = feed.sections.find((s) => s.id === 'quick_picks');
  assert.ok(quickPicks.items.slice(0, 4).every((t) => ['Tamil', 'Japanese'].includes(t.language)));
  assert.ok(feed.sections.some((s) => s.id === 'languages_hub'));
});

test('streams valid WAV audio with HTTP 206 Partial Content Range requests', async () => {
  const res = await apiFetch('/api/tracks/trk-01/stream?quality=lossless', {
    headers: { Range: 'bytes=0-1023' },
  });
  assert.equal(res.status, 206);
  assert.equal(res.headers.get('x-audio-quality'), 'lossless');
  assert.match(res.headers.get('content-range'), /^bytes 0-1023\//);
  const buf = Buffer.from(await res.arrayBuffer());
  assert.equal(buf.length, 1024);
  assert.equal(buf.subarray(0, 4).toString('ascii'), 'RIFF');
  assert.equal(buf.subarray(8, 12).toString('ascii'), 'WAVE');

  const lowRes = await apiFetch('/api/tracks/trk-01/stream?quality=data_saver', {
    headers: { Range: 'bytes=0-511' },
  });
  assert.equal(lowRes.status, 206);
  assert.equal(lowRes.headers.get('x-audio-quality'), 'data_saver');
});

test('creates smart and collaborative playlists and manages tracks', async () => {
  const smartRes = await apiFetch('/api/playlists', {
    method: 'POST',
    body: {
      title: 'Test Smart Chill',
      isSmart: true,
      smartRules: { match: 'all', rules: [{ field: 'mood', op: 'eq', value: 'Chill' }], sort: 'play_count_desc', limit: 10 },
    },
  });
  assert.equal(smartRes.status, 201);
  const { playlist: smartPl } = await smartRes.json();
  assert.equal(smartPl.isSmart, true);
  assert.ok(smartPl.tracks.length >= 2);
  assert.ok(smartPl.tracks.every((t) => t.mood === 'Chill'));

  const stdRes = await apiFetch('/api/playlists', {
    method: 'POST',
    body: { title: 'Roadtrip Mix', isCollaborative: true },
  });
  assert.equal(stdRes.status, 201);
  const { playlist: stdPl } = await stdRes.json();

  const addRes = await apiFetch(`/api/playlists/${stdPl.id}/tracks`, {
    method: 'POST',
    body: { trackId: 'trk-01' },
  });
  assert.equal(addRes.status, 200);
  const { playlist: withTrack } = await addRes.json();
  assert.equal(withTrack.trackCount, 1);

  const inviteRes = await apiFetch(`/api/playlists/${stdPl.id}/collaborators`, {
    method: 'POST',
    body: { email: 'aria@wowmusic.app' },
  });
  assert.equal(inviteRes.status, 200);
  const { playlist: withCollab } = await inviteRes.json();
  assert.equal(withCollab.collaborators.length, 1);

  const delRes = await apiFetch(`/api/playlists/${stdPl.id}`, { method: 'DELETE' });
  assert.equal(delRes.status, 200);
});

test('persists likes, playback history, playback sync state, and offline downloads', async () => {
  const likeRes = await apiFetch('/api/tracks/trk-02/like', { method: 'POST' });
  assert.equal(likeRes.status, 200);
  assert.equal((await likeRes.json()).liked, true);

  const histRes = await apiFetch('/api/playback/history', {
    method: 'POST',
    body: { trackId: 'trk-02', listenedMs: 30000, completed: true, sourceContext: 'search' },
  });
  assert.equal(histRes.status, 201);

  const syncRes = await apiFetch('/api/playback/state', {
    method: 'PUT',
    body: {
      trackId: 'trk-02',
      positionMs: 12500,
      isPlaying: true,
      shuffle: true,
      repeatMode: 'all',
      queueTrackIds: ['trk-02', 'trk-03'],
    },
  });
  assert.equal(syncRes.status, 200);

  const getSync = await apiFetch('/api/playback/state');
  const { state } = await getSync.json();
  assert.equal(state.trackId, 'trk-02');
  assert.equal(state.shuffle, true);
  assert.equal(state.repeatMode, 'all');

  const offRes = await apiFetch('/api/offline/trk-02', {
    method: 'POST',
    body: { qualityTier: 'high' },
  });
  assert.equal(offRes.status, 201);

  const listOff = await apiFetch('/api/offline');
  const offBody = await listOff.json();
  assert.equal(offBody.downloads.length, 1);
  assert.equal(offBody.downloads[0].trackId, 'trk-02');
});

test('uploads a real song file and streams it via HTTP 206 Range', async () => {
  // Minimal valid 44-byte WAV header + 512 bytes of sample payload
  const payload = Buffer.alloc(44 + 512);
  payload.write('RIFF', 0);
  payload.writeUInt32LE(payload.length - 8, 4);
  payload.write('WAVE', 8);
  payload.write('fmt ', 12);
  payload.writeUInt32LE(16, 16);
  payload.writeUInt16LE(1, 20);
  payload.writeUInt16LE(1, 22);
  payload.writeUInt32LE(11025, 24);
  payload.writeUInt32LE(22050, 28);
  payload.writeUInt16LE(2, 32);
  payload.writeUInt16LE(16, 34);
  payload.write('data', 36);
  payload.writeUInt32LE(512, 40);

  const upRes = await fetch(`${baseUrl}/api/uploads/track`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'audio/wav',
      'X-File-Name': encodeURIComponent('demo-vocal.wav'),
      'X-Track-Title': encodeURIComponent('My Real Nepali Song'),
      'X-Track-Artist': encodeURIComponent('Test Singer'),
      'X-Track-Language': encodeURIComponent('Nepali'),
      'X-Track-Mood': encodeURIComponent('Chill'),
    },
    body: payload,
  });
  assert.equal(upRes.status, 201);
  const { track } = await upRes.json();
  assert.equal(track.sourceType, 'upload');
  assert.equal(track.language, 'Nepali');
  assert.equal(track.title, 'My Real Nepali Song');

  const streamRes = await apiFetch(`/api/tracks/${track.id}/stream`, {
    headers: { Range: 'bytes=0-127' },
  });
  assert.equal(streamRes.status, 206);
  assert.equal(streamRes.headers.get('x-audio-source'), 'upload');
  const chunk = Buffer.from(await streamRes.arrayBuffer());
  assert.equal(chunk.length, 128);
  assert.equal(chunk.subarray(0, 4).toString('ascii'), 'RIFF');

  // Clean up test upload file from disk
  const fs = await import('node:fs');
  const path = await import('node:path');
  const { UPLOADS_DIR } = await import('../src/config.mjs');
  for (const name of fs.readdirSync(UPLOADS_DIR)) {
    if (name.startsWith(track.id)) fs.unlinkSync(path.join(UPLOADS_DIR, name));
  }
});

test('singers directory covers all 15 languages and countries', async () => {
  const res = await apiFetch('/api/singers');
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.ok(body.singers.length >= 120, `Expected >= 120 singers, got ${body.singers.length}`);
  assert.ok(body.languages.length >= 15);
  assert.ok(body.countries.includes('India'));
  assert.ok(body.countries.includes('Nepal'));

  const npRes = await apiFetch('/api/singers?language=Nepali');
  const npBody = await npRes.json();
  assert.ok(npBody.singers.some((s) => s.name === 'Sajjan Raj Vaidya'));
  assert.ok(npBody.singers.some((s) => s.name === 'Narayan Gopal'));

  const hiRes = await apiFetch('/api/singers?country=India&q=Arijit');
  const hiBody = await hiRes.json();
  assert.ok(hiBody.singers.some((s) => s.name === 'Arijit Singh'));
});

test('online song search and Audius full-song search endpoints return structured responses', async () => {
  const res = await apiFetch('/api/online/search?q=arijit+singh&language=Hindi');
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.ok(Array.isArray(body.tracks));

  const fullRes = await apiFetch('/api/full/search?q=hindi+lofi&language=Hindi');
  assert.equal(fullRes.status, 200);
  const fullBody = await fullRes.json();
  assert.ok(Array.isArray(fullBody.tracks));

  const trendRes = await apiFetch('/api/full/trending?time=week&limit=6');
  assert.equal(trendRes.status, 200);
  const trendBody = await trendRes.json();
  assert.ok(Array.isArray(trendBody.tracks));

  const newRes = await apiFetch('/api/online/new?country=in&limit=6');
  assert.equal(newRes.status, 200);
  const newBody = await newRes.json();
  assert.ok(Array.isArray(newBody.tracks));
});

test('youtube status, config, and unconfigured search handle keys safely without leaking secrets', async () => {
  const status0 = await (await apiFetch('/api/youtube/status')).json();
  assert.equal(typeof status0.configured, 'boolean');

  const unconf = await apiFetch('/api/youtube/search?q=arijit+singh');
  assert.equal(unconf.status, 200);
  const unconfBody = await unconf.json();
  assert.ok(Array.isArray(unconfBody.tracks));

  const saveRes = await apiFetch('/api/youtube/config', {
    method: 'POST',
    body: { apiKey: 'AIzaSyTestFakeKey1234567890' },
  });
  assert.equal(saveRes.status, 200);
  const saveBody = await saveRes.json();
  assert.equal(saveBody.configured, true);
  assert.equal(saveBody.apiKey, undefined); // Must never echo secret

  const status1 = await (await apiFetch('/api/youtube/status')).json();
  assert.equal(status1.configured, true);
  assert.equal(status1.apiKey, undefined);

  const clearRes = await apiFetch('/api/youtube/config', {
    method: 'POST',
    body: { apiKey: '' },
  });
  assert.equal(clearRes.status, 200);
  assert.equal((await clearRes.json()).configured, false);
});

test('email and phone OTP login enforces cooldown, wrong-code checks, and single-use', async () => {
  // 1. Email OTP request
  const reqEmail = await fetch(`${baseUrl}/api/auth/otp/request`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ identifier: 'otpuser@wowmusic.app' }),
  });
  assert.equal(reqEmail.status, 200);
  const emailData = await reqEmail.json();
  assert.equal(emailData.channel, 'email');
  assert.match(emailData.devOtp, /^\d{6}$/);

  // 2. Resend cooldown returns 429
  const dupEmail = await fetch(`${baseUrl}/api/auth/otp/request`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ identifier: 'otpuser@wowmusic.app' }),
  });
  assert.equal(dupEmail.status, 429);

  // 3. Wrong OTP rejected with 401
  const wrongCode = emailData.devOtp === '000000' ? '111111' : '000000';
  const badVerify = await fetch(`${baseUrl}/api/auth/otp/verify`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ identifier: 'otpuser@wowmusic.app', code: wrongCode }),
  });
  assert.equal(badVerify.status, 401);

  // 4. Correct OTP creates account & returns JWT
  const okVerify = await fetch(`${baseUrl}/api/auth/otp/verify`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ identifier: 'otpuser@wowmusic.app', code: emailData.devOtp, displayName: 'OTP Tester' }),
  });
  assert.equal(okVerify.status, 200);
  const okBody = await okVerify.json();
  assert.ok(okBody.token);
  assert.equal(okBody.isNewUser, true);
  assert.equal(okBody.user.authProvider, 'email_otp');

  // 5. Replaying same OTP fails (single-use)
  const replay = await fetch(`${baseUrl}/api/auth/otp/verify`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ identifier: 'otpuser@wowmusic.app', code: emailData.devOtp }),
  });
  assert.equal(replay.status, 400);

  // 6. Phone OTP (bare 10-digit Indian number auto-normalizes to +91...)
  const reqPhone = await fetch(`${baseUrl}/api/auth/otp/request`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ identifier: '9876543210' }),
  });
  assert.equal(reqPhone.status, 200);
  const phoneData = await reqPhone.json();
  assert.equal(phoneData.channel, 'phone');
  assert.equal(phoneData.identifier, '+919876543210');

  const okPhone = await fetch(`${baseUrl}/api/auth/otp/verify`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ identifier: '9876543210', code: phoneData.devOtp }),
  });
  assert.equal(okPhone.status, 200);
  const phoneUser = await okPhone.json();
  assert.equal(phoneUser.user.phone, '+919876543210');
  assert.equal(phoneUser.user.authProvider, 'phone_otp');

  // 7. OTP provider status endpoint never exposes raw secrets
  const st = await (await fetch(`${baseUrl}/api/auth/otp/status`)).json();
  assert.equal(typeof st.emailConfigured, 'boolean');
  assert.equal(typeof st.smsConfigured, 'boolean');
  assert.equal(st.resendApiKey, undefined);
  assert.equal(st.twilioAuthToken, undefined);
});

test('admin endpoints enforce role checks and return overview, users, and viewer-ready exports', async () => {
  // Unauthenticated blocked
  const unauth = await fetch(`${baseUrl}/api/admin/overview`);
  assert.equal(unauth.status, 401);

  // Demo owner is admin -> overview & users succeed
  const ovRes = await apiFetch('/api/admin/overview');
  assert.equal(ovRes.status, 200);
  const ov = await ovRes.json();
  assert.ok(ov.stats.tracks >= 29);
  assert.ok(ov.stats.languages >= 15);
  assert.ok(Array.isArray(ov.byLanguage));
  assert.ok(Array.isArray(ov.recentOtps));

  const usersRes = await apiFetch('/api/admin/users');
  assert.equal(usersRes.status, 200);
  const { users } = await usersRes.json();
  assert.ok(users.length >= 2);

  // Exports work (CSV, JSON, viewer-compatible rollback-journal SQLite)
  const csvRes = await apiFetch('/api/admin/export/tracks.csv');
  assert.equal(csvRes.status, 200);
  assert.ok((await csvRes.text()).includes('Nepali'));

  const jsonRes = await apiFetch('/api/admin/export/json');
  assert.equal(jsonRes.status, 200);
  const snap = await jsonRes.json();
  assert.ok(Array.isArray(snap.tracks));

  const sqliteRes = await apiFetch('/api/admin/export/sqlite');
  assert.equal(sqliteRes.status, 200);
  const sqlBuf = Buffer.from(await sqliteRes.arrayBuffer());
  assert.equal(sqlBuf.subarray(0, 15).toString('ascii'), 'SQLite format 3');
  assert.equal(sqlBuf[18], 1); // Classic DELETE rollback mode for online SQLite viewers
  assert.equal(sqlBuf[19], 1);

  // Non-admin user blocked with 403
  const regRes = await fetch(`${baseUrl}/api/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'regularlistener@wowmusic.app', password: 'Password123!' }),
  });
  const { token: nonAdminToken } = await regRes.json();
  const forbidden = await fetch(`${baseUrl}/api/admin/overview`, {
    headers: { Authorization: `Bearer ${nonAdminToken}` },
  });
  assert.equal(forbidden.status, 403);
});
