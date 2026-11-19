import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { youtubeEmbedUrl } from '../shared/youtube.mjs';

const url = new URL(process.env.TEST_DATABASE_URL || 'about:blank');
if (!['postgres:', 'postgresql:'].includes(url.protocol) ||
    !['localhost', '127.0.0.1'].includes(url.hostname) ||
    !/^\/viaja_test_\w+$/.test(url.pathname) || url.search) {
  throw new Error('Usa TEST_DATABASE_URL para una base desechable local llamada viaja_test_*.');
}
const { TEST_ADMIN_EMAIL: email, TEST_ADMIN_PASSWORD: password } = process.env;
if (!email || !password) throw new Error('Configura TEST_ADMIN_EMAIL y TEST_ADMIN_PASSWORD.');
const backend = `
  const {server} = await import('./server/index.mjs');
  const {initializeAdmin} = await import('./server/pg-auth.mjs');
  const {pool} = await import('./server/db.mjs');
  await initializeAdmin();
  server.listen(0, '127.0.0.1', () => process.send(server.address().port));
  process.on('message', () => server.close(async () => { await pool.end(); process.disconnect(); }));
`;
let child, base, cookie;
async function start() {
  child = spawn(process.execPath, ['--input-type=module', '-e', backend], {
    env: { ...process.env, DATABASE_URL: url.href, NODE_ENV: 'test', ADMIN_EMAIL: email, ADMIN_PASSWORD: password },
    stdio: ['ignore', 'ignore', 'inherit', 'ipc']
  });
  const port = await Promise.race([once(child, 'message').then(([value]) => value),
    once(child, 'exit').then(([code]) => { throw new Error('La API terminó durante el arranque: ' + code); })]);
  base = 'http://127.0.0.1:' + port + '/api';
}
async function stop() {
  if (child?.connected) {
    const exited = once(child, 'exit');
    child.send('stop');
    await exited;
  }
}
async function request(endpoint, method = 'GET', data, status = 200, session = cookie) {
  const response = await fetch(base + endpoint, { method, headers: {
    ...(session ? {cookie: session} : {}),
    ...(data ? {'content-type':'application/json'} : {})
  }, body: data ? JSON.stringify(data) : undefined });
  const result = await response.json();
  assert.equal(response.status, status, result.error);
  if (endpoint === '/auth/login') cookie = response.headers.get('set-cookie').split(';')[0];
  return result;
}

const id = randomUUID();
const situationId = randomUUID();
const secondId = randomUUID();
const videoId = 'dQw4w9WgXcQ';
const embed = 'https://www.youtube.com/embed/' + videoId;
for (const link of [embed, 'https://youtu.be/' + videoId, 'https://www.youtube.com/shorts/' + videoId,
  'https://www.youtube.com/watch?v=' + videoId]) assert.equal(youtubeEmbedUrl(link), embed);
for (const link of ['https://example.org/watch?v=' + videoId, 'https://youtube.com.example.org/embed/' + videoId,
  'https://youtu.be/invalid', 'https://user@youtu.be/' + videoId, 'http://youtu.be/' + videoId]) {
  assert.equal(youtubeEmbedUrl(link), null);
}

try {
  await start();
  assert.equal((await request('/health')).database, 'connected');
  await request('/auth/login', 'POST', { email, password });
  const save = (state, status) => request('/admin/state', 'POST', state, status);
  let state = await request('/state');
  const initial = structuredClone(state);
  state.modules.push({id, tag:'Prueba', title:'Módulo temporal', desc:'Descripción de integración'});
  const opts = Array.from({length:10}, (_, i) => ({
    text: 'Opción ' + i, good: i === 9, consequence: 'Consecuencia ' + i, feedback: 'Lección ' + i
  }));
  state.situations.push({id:situationId,moduleId:id,where:'Situación A',img:'',q:'¿Qué harías?',opts},
    {id:secondId,moduleId:id,where:'Situación B',img:'',q:'¿Por qué?',opts:opts.slice(-2)});
  state = await save(state);
  await save(initial, 409);
  const current = s => s.situations.find(row => row.id === situationId);
  assert.equal(current(state).youtubeUrl, null);
  current(state).youtubeUrl = 'https://youtu.be/' + videoId;
  state = await save(state);
  await stop(); await start();
  state = await request('/state');
  assert.equal(current(state).youtubeUrl, embed);
  assert.equal(current(state).opts.length, 10);
  assert.equal(state.situations.filter(s => s.moduleId === id).length, 2);
  assert.equal(state.modules.find(m => m.id === id).desc, 'Descripción de integración');
  assert.equal((await request('/progress/answer','POST',{situationId,choiceIndex:9})).correct, true);
  const staleClient = structuredClone(state);
  delete current(staleClient).youtubeUrl;
  assert.equal(current(await save(staleClient)).youtubeUrl, embed);
  for (const change of [s => {s.youtubeUrl = 'https://example.org/video';}, s => {s.opts = [];},
    s => {s.opts[0].text = ' ';}, s => {s.opts.forEach(o => {o.good = false;});}]) {
    const invalid = structuredClone(state);
    invalid.site.heroTitle = 'Cambio que debe revertirse';
    change(current(invalid));
    await save(invalid, 400);
    assert.equal((await request('/state')).site.heroTitle, state.site.heroTitle);
  }
  const edited = current(state);
  edited.opts.splice(1, 1);
  edited.opts[0].text = 'Decisión editada';
  edited.youtubeUrl = 'https://www.youtube.com/shorts/123456789ab';
  state = await save(state);
  assert.equal(current(state).youtubeUrl, 'https://www.youtube.com/embed/123456789ab');
  assert.deepEqual(current(state).opts, edited.opts);
  assert.equal((await request('/progress/answer','POST',{situationId,choiceIndex:8})).correct, true);
  await request('/progress/answer','POST',{situationId,choiceIndex:9},400);
  current(state).youtubeUrl = '';
  await save(state);
  assert.equal(current(await request('/state')).youtubeUrl, null);
  await request('/admin/situations/' + situationId, 'DELETE');
  await request('/admin/modules/' + id, 'DELETE');
  state = await request('/state');
  assert.ok(!state.modules.some(m => m.id === id));
  assert.ok(!state.situations.some(s => s.moduleId === id));
  await request('/admin/state','POST',{},403,'');
  console.log('OK: CRUD HTTP, reinicio, concurrencia, permisos, retroalimentación, 10 decisiones y video.');
} finally {
  await stop();
}
