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

test('the warehouse profile reaches inventory but not sales, cash, purchases, finances, companies or users; admins cannot demote the last administrator', { timeout: 90000 }, async () => {
  const temporary = fs.mkdtempSync(path.join(os.tmpdir(), 'agromax-warehouse-access-'));
  fs.mkdirSync(path.join(temporary, 'db'));
  const processes = [], descriptors = [];
  const launch = (name, command, args, options = {}) => {
    const log = fs.openSync(path.join(temporary, `${name}.log`), 'a', 0o600); descriptors.push(log);
    const child = spawn(command, args, { ...options, stdio: ['ignore', log, log] }); processes.push(child); return child;
  };
  let connection;
  try {
    const mongoPort = await freePort(), appPort = await freePort();
    const uri = `mongodb://127.0.0.1:${mongoPort}/agromax_mvp_warehouseaccess?directConnection=true`;
    launch('mongo', process.env.MONGOD_BIN || path.join(os.homedir(), '.cache/agromax-runtime/mongodb/bin/mongod'), ['--dbpath', path.join(temporary, 'db'), '--port', String(mongoPort), '--bind_ip', '127.0.0.1', '--replSet', 'warehouse-test']);
    for (let attempt = 0; attempt < 60; attempt++) {
      try { connection = await mongoose.createConnection(uri, { serverSelectionTimeoutMS: 200 }).asPromise(); break; }
      catch { await delay(100); }
    }
    assert.ok(connection, 'Disposable MongoDB must start');
    const db = connection.db;
    await db.admin().command({ replSetInitiate: { _id: 'warehouse-test', members: [{ _id: 0, host: `127.0.0.1:${mongoPort}` }] } });
    for (let attempt = 0; attempt < 100; attempt++) {
      if ((await db.admin().command({ hello: 1 })).isWritablePrimary) break;
      await delay(100);
    }
    const password = randomBytes(16).toString('hex');
    await seed({ MVP_MODE: 'true', MONGODB_URI: uri, MVP_ADMIN_PASSWORD: password });
    const jwtSecret = randomBytes(32).toString('hex');
    const backend = path.resolve(__dirname, '..');
    const main = path.join(process.env.AGROMAX_BACKEND_DIST || path.join(backend, 'dist'), 'main.js');
    const app = launch('backend', process.execPath, [main], { cwd: backend, env: { ...process.env, AGROMAX_ENV_FILE: path.join(temporary, 'absent.env'), MONGODB_URI: uri, PORT: String(appPort), JWT_SECRET: jwtSecret, GREENTER_ENABLED: 'false', GREENTER_SIMULATION_ENABLED: 'false', GREENTER_ALLOW_PRODUCTION: 'false', DECOLECTA_API_KEY: '' } });
    for (let attempt = 0; attempt < 150; attempt++) {
      if (app.exitCode !== null) throw new Error(`Test backend exited. Log: ${path.join(temporary, 'backend.log')}`);
      try { if ((await fetch(`http://127.0.0.1:${appPort}/api/health`)).ok) break; } catch {}
      await delay(100);
    }
    let authorization;
    const request = async (method, route, body, expected = method === 'POST' ? 201 : 200) => {
      const response = await fetch(`http://127.0.0.1:${appPort}/api${route}`, { method, headers: { 'Content-Type': 'application/json', 'x-branch-id': id(8002), ...(authorization ? { Authorization: authorization } : {}) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
      const data = await response.json();
      assert.equal(response.status, expected, `${method} ${route}: ${JSON.stringify(data)}`); return data.data ?? data;
    };
    const admin = await request('POST', '/auth/login', { username: 'mvpadmin', password });
    authorization = `Bearer ${admin.accessToken}`;
    const adminAuthorization = authorization;
    const warehousePassword = randomBytes(18).toString('base64url');
    const keeper = await request('POST', '/users', { username: 'almacen-test', password: warehousePassword, fullName: 'Almacenero sintético', role: 'ALMACENERO', branchAssignments: [{ branchId: id(8002), role: 'ALMACENERO' }] });
    authorization = `Bearer ${(await request('POST', '/auth/login', { username: keeper.username, password: warehousePassword })).accessToken}`;
    assert.equal((await request('GET', '/auth/me')).role, 'ALMACENERO');
    for (const route of ['/branches/accessible', '/products', '/categories', '/units', '/companies', '/stock-movements', '/stock-requests']) await request('GET', route);
    const denied = [
      ['GET', '/sales'], ['POST', '/sales', {}], ['GET', '/cash-registers/today'], ['POST', '/cash-registers/open', {}],
      ['GET', '/purchases'], ['POST', '/purchases', {}], ['GET', '/accounts-payable'], ['GET', '/accounts-payable/alerts'], ['GET', '/payment-agreements'],
      ['GET', '/loans'], ['GET', '/credits'], ['GET', '/quotes'], ['GET', '/dashboard/summary'], ['GET', '/billing/documents'], ['GET', '/billing/credit-notes'],
      ['GET', '/users'], ['POST', '/users', {}], ['POST', '/companies', { name: 'No autorizada', ruc: '20999999991' }], ['PUT', '/companies/' + id(8001), { name: 'Cambio no autorizado' }], ['DELETE', '/companies/' + id(8001)],
    ];
    for (const [method, route, body] of denied) await request(method, route, body, 403);
    const company = await db.collection('companies').findOne({ _id: new mongoose.Types.ObjectId(id(8001)) });
    assert.notEqual(company.name, 'Cambio no autorizado'); assert.equal(company.isActive, true);
    assert.equal(await db.collection('companies').countDocuments({ ruc: '20999999991' }), 0);

    authorization = adminAuthorization;
    await request('PUT', '/users/' + admin.user.id, { role: 'VENDEDOR', branchAssignments: [{ branchId: id(8002), role: 'VENDEDOR' }] }, 400);
    const second = await request('POST', '/users', { username: 'admin-dos', password: warehousePassword, fullName: 'Segundo administrador', role: 'VENDEDOR', branchAssignments: [{ branchId: id(8002), role: 'VENDEDOR' }] });
    await request('PUT', '/users/' + second.id, { role: 'ADMIN' });
    await request('PUT', '/users/' + admin.user.id, { role: 'VENDEDOR', branchAssignments: [{ branchId: id(8002), role: 'VENDEDOR' }] }, 400);
    await request('PUT', '/users/' + second.id, { role: 'VENDEDOR', branchAssignments: [{ branchId: id(8002), role: 'VENDEDOR' }] });
    await request('PUT', '/companies/' + id(8001), { phone: '999888777' });
    assert.equal((await db.collection('companies').findOne({ _id: new mongoose.Types.ObjectId(id(8001)) })).phone, '999888777');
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
