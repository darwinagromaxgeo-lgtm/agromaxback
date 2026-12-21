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

test('per-user permissions open or close cancel, custom prices, credit and costs on the server', { timeout: 90000 }, async () => {
  const temporary = fs.mkdtempSync(path.join(os.tmpdir(), 'agromax-user-permissions-'));
  fs.mkdirSync(path.join(temporary, 'db'));
  const processes = [], descriptors = [];
  const launch = (name, command, args, options = {}) => {
    const log = fs.openSync(path.join(temporary, `${name}.log`), 'a', 0o600); descriptors.push(log);
    const child = spawn(command, args, { ...options, stdio: ['ignore', log, log] }); processes.push(child); return child;
  };
  let connection;
  try {
    const mongoPort = await freePort(), appPort = await freePort();
    const uri = `mongodb://127.0.0.1:${mongoPort}/agromax_mvp_permissions?directConnection=true`;
    launch('mongo', process.env.MONGOD_BIN || path.join(os.homedir(), '.cache/agromax-runtime/mongodb/bin/mongod'), ['--dbpath', path.join(temporary, 'db'), '--port', String(mongoPort), '--bind_ip', '127.0.0.1', '--replSet', 'credit-test']);
    for (let attempt = 0; attempt < 60; attempt++) {
      try { connection = await mongoose.createConnection(uri, { serverSelectionTimeoutMS: 200 }).asPromise(); break; }
      catch { await delay(100); }
    }
    assert.ok(connection, 'Disposable MongoDB must start');
    const db = connection.db;
    await db.admin().command({ replSetInitiate: { _id: 'credit-test', members: [{ _id: 0, host: `127.0.0.1:${mongoPort}` }] } });
    for (let attempt = 0; attempt < 100; attempt++) {
      if ((await db.admin().command({ hello: 1 })).isWritablePrimary) break;
      await delay(100);
    }
    const password = randomBytes(16).toString('hex');
    await seed({ MVP_MODE: 'true', MONGODB_URI: uri, MVP_ADMIN_PASSWORD: password });
    await db.collection('payment_methods').updateOne({ _id: new mongoose.Types.ObjectId(id(8006)) }, { $set: { name: 'Efectivo' } });
    const jwtSecret = randomBytes(32).toString('hex');
    const backend = path.resolve(__dirname, '..');
    const app = launch('backend', process.execPath, ['dist/main.js'], { cwd: backend, env: { ...process.env, AGROMAX_ENV_FILE: path.join(temporary, 'absent.env'), MONGODB_URI: uri, PORT: String(appPort), JWT_SECRET: jwtSecret, GREENTER_ENABLED: 'false', GREENTER_SIMULATION_ENABLED: 'false', GREENTER_ALLOW_PRODUCTION: 'false', DECOLECTA_API_KEY: '' } });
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
    const admin = authorization;
    const seller = await request('POST', '/users', { username: 'perm-seller', password: 'synthetic-seller-password', fullName: 'Vendedor permisos', role: 'VENDEDOR', branchAssignments: [{ branchId: id(8002), role: 'VENDEDOR' }] });
    assert.deepEqual(seller.permissions ?? {}, {});
    const { JwtService } = require('@nestjs/jwt');
    const sellerAuth = `Bearer ${new JwtService({ secret: jwtSecret }).sign({ sub: seller.id, username: seller.username, role: 'VENDEDOR' })}`;
    const setPermissions = async (permissions, expected = 200) => { authorization = admin; const r = await request('PUT', `/users/${seller.id}/permissions`, { permissions }, expected); authorization = sellerAuth; return r; };
    const item = { productId: id(8010), companyId: id(8001), quantity: 1, priceTier: id(8005), unitPrice: 118 };
    const cash = (price) => ({ voucherType: 'NONE', items: [{ ...item, unitPrice: price }], payments: [{ paymentMethodId: id(8006), amount: price }] });
    const credit = { voucherType: 'NONE', isCredit: true, clientId: id(8021), creditName: 'Campaña permisos', items: [item] };

    // Fixed profiles can't be adjusted, and unknown keys are rejected.
    await request('PUT', `/users/${id(8003)}/permissions`, { permissions: { viewCosts: false } }, 400);
    await request('PUT', `/users/${seller.id}/permissions`, { permissions: { deleteEverything: true } }, 400);
    await request('PUT', `/users/${seller.id}/permissions`, { permissions: { cancelSales: 'true' } }, 400);

    // Defaults: credit yes; cancel, custom prices, costs no.
    authorization = sellerAuth;
    await request('POST', '/sales', credit);
    const sale = await request('POST', '/sales', cash(118));
    await request('DELETE', `/sales/${sale.id}`, { reason: 'Prueba' }, 403);
    await request('POST', '/sales', cash(110), 403);
    await request('GET', '/dashboard/summary', undefined, 403);
    const products = await request('GET', '/products?limit=5');
    assert.ok(products.data.length > 0);
    await connection.db.collection('products').updateOne({ _id: new mongoose.Types.ObjectId(id(8010)) }, { $set: { minSalePrice: 105, minMarginPercent: 5 } });
    const hidden = await request('GET', '/products?limit=50');
    assert.ok(hidden.data.every((product) => !('minSalePrice' in product) && !('minMarginPercent' in product)), 'Sellers without viewCosts never receive cost-derived fields');

    // Granting permissions opens each action.
    const saved = await setPermissions({ cancelSales: true, changePrices: true, sellOnCredit: false, viewCosts: true });
    assert.deepEqual(saved.permissions, { cancelSales: true, changePrices: true, sellOnCredit: false, viewCosts: true });
    await request('POST', '/sales', credit, 403);
    const cheaper = await request('POST', '/sales', cash(110));
    assert.equal(cheaper.total, 110);
    await request('POST', '/sales', cash(100), 403); // below the minimum price (105)
    await request('DELETE', `/sales/${sale.id}`, { reason: 'Prueba' });
    await request('GET', '/dashboard/summary');
    const visible = await request('GET', '/products?limit=50');
    assert.equal(visible.data.find((product) => product.id === id(8010)).minSalePrice, 105);

    // "Restablecer rol" stores nothing and returns to the defaults.
    const reset = await setPermissions({ cancelSales: false, changePrices: false, sellOnCredit: true, viewCosts: false });
    assert.deepEqual(reset.permissions, {});
    await request('DELETE', `/sales/${cheaper.id}`, { reason: 'Prueba' }, 403);

    // Changing the role drops overrides that no longer apply.
    await setPermissions({ cancelSales: true });
    authorization = admin;
    const warehouse = await request('PUT', `/users/${seller.id}`, { role: 'ALMACENERO', branchAssignments: [{ branchId: id(8002), role: 'ALMACENERO' }] });
    assert.deepEqual(warehouse.permissions, {});

    const { effectivePermissions } = require('../dist/domain/permissions');
    assert.deepEqual(effectivePermissions({ role: 'ADMIN', permissions: { viewCosts: false } }), { cancelSales: true, changePrices: true, sellOnCredit: true, viewCosts: true });
    assert.deepEqual(effectivePermissions({ role: 'CONTABILIDAD', permissions: { cancelSales: true } }).cancelSales, false);
    const { stripCostFields } = require('../dist/presentation/interceptors/cost-visibility.interceptor');
    const when = new Date();
    assert.deepEqual(stripCostFields({ data: [{ name: 'x', minSalePrice: 1, nested: { minMarginPercent: 2, keep: 3 }, when }] }), { data: [{ name: 'x', nested: { keep: 3 }, when }] });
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
