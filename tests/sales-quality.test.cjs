const { test } = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const net = require('node:net');
const { randomBytes } = require('node:crypto');
const mongoose = require('mongoose');
const { seed } = require('../scripts/seed-mvp.cjs');

const id = number => String(number).padStart(24, '0');
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
async function freePort() {
  const listener = net.createServer();
  await new Promise(resolve => listener.listen(0, '127.0.0.1', resolve));
  const port = listener.address().port;
  await new Promise(resolve => listener.close(resolve));
  return port;
}

test('quote validity, client contact clearing and credit cancellation keep sales data consistent', { timeout: 90000 }, async () => {
  const temporary = fs.mkdtempSync(path.join(os.tmpdir(), 'agromax-sales-quality-'));
  fs.mkdirSync(path.join(temporary, 'db'));
  const processes = [], descriptors = [];
  const launch = (name, command, args, options = {}) => {
    const log = fs.openSync(path.join(temporary, `${name}.log`), 'a', 0o600); descriptors.push(log);
    const child = spawn(command, args, { ...options, stdio: ['ignore', log, log] }); processes.push(child); return child;
  };
  let connection;
  try {
    const mongoPort = await freePort(), appPort = await freePort();
    const uri = `mongodb://127.0.0.1:${mongoPort}/agromax_mvp_sales_quality?directConnection=true`;
    launch('mongo', process.env.MONGOD_BIN || path.join(os.homedir(), '.cache/agromax-runtime/mongodb/bin/mongod'), ['--dbpath', path.join(temporary, 'db'), '--port', String(mongoPort), '--bind_ip', '127.0.0.1', '--replSet', 'sales-quality-test']);
    for (let attempt = 0; attempt < 60; attempt++) {
      try { connection = await mongoose.createConnection(uri, { serverSelectionTimeoutMS: 200 }).asPromise(); break; }
      catch { await delay(100); }
    }
    assert.ok(connection, 'Disposable MongoDB must start');
    const db = connection.db;
    await db.admin().command({ replSetInitiate: { _id: 'sales-quality-test', members: [{ _id: 0, host: `127.0.0.1:${mongoPort}` }] } });
    for (let attempt = 0; attempt < 100; attempt++) {
      if ((await db.admin().command({ hello: 1 })).isWritablePrimary) break;
      await delay(100);
    }
    const password = randomBytes(16).toString('hex');
    await seed({ MVP_MODE: 'true', MONGODB_URI: uri, MVP_ADMIN_PASSWORD: password });
    const backend = path.resolve(__dirname, '..');
    const app = launch('backend', process.execPath, ['dist/main.js'], { cwd: backend, env: { ...process.env, AGROMAX_ENV_FILE: path.join(temporary, 'absent.env'), MONGODB_URI: uri, PORT: String(appPort), JWT_SECRET: randomBytes(32).toString('hex'), GREENTER_ENABLED: 'false', GREENTER_SIMULATION_ENABLED: 'false', GREENTER_ALLOW_PRODUCTION: 'false', DECOLECTA_API_KEY: '' } });
    for (let attempt = 0; attempt < 150; attempt++) {
      if (app.exitCode !== null) throw new Error(`Test backend exited. Log: ${path.join(temporary, 'backend.log')}`);
      try { if ((await fetch(`http://127.0.0.1:${appPort}/api/health`)).ok) break; } catch {}
      await delay(100);
    }
    let authorization;
    const request = async (method, route, body, expected = method === 'POST' ? 201 : 200, branch = id(8002)) => {
      const response = await fetch(`http://127.0.0.1:${appPort}/api${route}`, { method, headers: { 'Content-Type': 'application/json', 'x-branch-id': branch, ...(authorization ? { Authorization: authorization } : {}) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
      const data = await response.json();
      assert.equal(response.status, expected, `${route}: ${JSON.stringify(data)}`); return data.data;
    };
    authorization = `Bearer ${(await request('POST', '/auth/login', { username: 'mvpadmin', password })).accessToken}`;

    const limaDay = (offset = 0) => { const date = new Date(Date.now() + offset * 86400000); return date.toLocaleDateString('en-CA', { timeZone: 'America/Lima' }); };
    // Quote validity: a plain day means "valid through that day in Lima"; past days are rejected.
    const quoteInput = { companyId: id(8001), items: [{ productId: id(8010), companyId: id(8001), quantity: 1, priceTier: id(8005), unitPrice: 118 }] };
    await request('POST', '/quotes', { ...quoteInput, validUntil: limaDay(-2) }, 400);
    const fresh = await request('POST', '/quotes', { ...quoteInput, validUntil: limaDay(1) });
    assert.equal(new Date(fresh.validUntil).toISOString(), new Date(`${limaDay(1)}T23:59:59.999-05:00`).toISOString());
    const defaulted = await request('POST', '/quotes', quoteInput);
    assert.equal(new Date(defaulted.validUntil).toISOString(), new Date(`${limaDay(15)}T23:59:59.999-05:00`).toISOString());
    const expired = await request('POST', '/quotes', quoteInput);
    const legacyToday = await request('POST', '/quotes', quoteInput);
    const { Types } = mongoose;
    // Older records stored the day as UTC midnight: an old one is expired, today's is still valid in Lima.
    await db.collection('quotes').updateOne({ _id: new Types.ObjectId(expired.id) }, { $set: { validUntil: new Date(`${limaDay(-3)}T00:00:00.000Z`) } });
    await db.collection('quotes').updateOne({ _id: new Types.ObjectId(legacyToday.id) }, { $set: { validUntil: new Date(`${limaDay(0)}T00:00:00.000Z`) } });
    const listed = async status => (await request('GET', `/quotes?limit=50${status ? `&status=${status}` : ''}`)).data.map(quote => quote.id).sort();
    assert.deepEqual(await listed('EXPIRED'), [expired.id]);
    assert.deepEqual(await listed('PENDING'), [fresh.id, defaulted.id, legacyToday.id].sort());
    assert.equal((await request('GET', `/quotes/${expired.id}`)).status, 'EXPIRED');
    assert.equal((await request('GET', '/quotes?limit=50')).data.find(quote => quote.id === expired.id).status, 'EXPIRED');

    // Editing a client can clear its optional contact fields.
    const client = await request('POST', '/clients', { name: 'CLIENTE DE CONTACTO', documentNumber: '76543210', phone: '999888777', email: 'cliente@example.com', address: 'Jr. Prueba 123' });
    const cleared = await request('PUT', `/clients/${client.id}`, { name: 'CLIENTE DE CONTACTO', documentNumber: '76543210', phone: '', email: '', address: '' });
    assert.deepEqual([cleared.phone || '', cleared.email || '', cleared.address || ''], ['', '', '']);
    await request('PUT', `/clients/${client.id}`, { email: 'no-es-correo' }, 400);

    // Cancelling a credit requires a reason and removes its payments from any cash register, even old ones.
    const sale = await request('POST', '/sales', { clientId: client.id, voucherType: 'NONE', isCredit: true, creditName: 'Campaña antigua', items: [{ productId: id(8010), companyId: id(8001), quantity: 1, priceTier: id(8005), unitPrice: 118 }], payments: [{ paymentMethodId: id(8006), amount: 18 }] });
    const [credit] = await request('GET', `/credits/client/${client.id}/open`);
    const register = await db.collection('cash_registers').findOne({ 'entries.0': { $exists: true } });
    await db.collection('cash_registers').updateOne({ _id: register._id }, { $set: { date: '2020-01-01', status: 'CLOSED' } });
    await db.collection('credit_accounts').updateOne({ _id: new Types.ObjectId(credit.id) }, { $set: { 'payments.0.paymentDate': new Date('2020-01-01T15:00:00Z') } });
    const { _id, entries, ...template } = register;
    await db.collection('cash_registers').insertMany(Array.from({ length: 130 }, (_, index) => ({ ...template, _id: new Types.ObjectId(), date: `2021-${String(1 + Math.floor(index / 28)).padStart(2, '0')}-${String(1 + index % 28).padStart(2, '0')}`, status: 'CLOSED', entries: [] })));
    await request('DELETE', `/credits/${credit.id}`, undefined, 400);
    await request('DELETE', `/credits/${credit.id}`, { reason: 'no' }, 400);
    await request('DELETE', `/credits/${credit.id}`, { reason: 'Venta registrada al cliente equivocado' });
    const entry = (await db.collection('cash_registers').findOne({ _id: register._id })).entries[0];
    assert.equal(entry.isDeleted, true);
    assert.match(entry.deleteReason, /cliente equivocado/);
    const cancelled = await db.collection('sales').findOne({ _id: new Types.ObjectId(sale.id) });
    assert.equal(cancelled.isCancelled, true);
    assert.match(cancelled.cancelReason, /cliente equivocado/);
    assert.equal((await request('PUT', `/clients/${client.id}`, { isActive: false })).isActive, false);
    // Inactive clients leave the default list (POS) but the Clientes page can still list and reactivate them.
    const search = encodeURIComponent(client.documentNumber || client.name);
    assert.equal((await request('GET', `/clients?search=${search}`)).data.some(item => item.id === client.id), false);
    assert.equal((await request('GET', `/clients?search=${search}&includeInactive=true`)).data.some(item => item.id === client.id && item.isActive === false), true);
    assert.equal((await request('GET', `/clients/${client.id}`)).isActive, false);
    await request('GET', '/clients/not-an-id', undefined, 404);
    await request('GET', `/clients?includeInactive=yes`, undefined, 400);
    assert.equal((await request('PUT', `/clients/${client.id}`, { isActive: true })).isActive, true);
  } finally {
    for (const child of processes.reverse()) {
      if (child.exitCode !== null) continue;
      const ended = new Promise(resolve => child.once('exit', resolve)); child.kill('SIGTERM');
      const timeout = setTimeout(() => child.kill('SIGKILL'), 5000); await ended; clearTimeout(timeout);
    }
    if (connection) await connection.close();
    for (const descriptor of descriptors) fs.closeSync(descriptor);
  }
});
