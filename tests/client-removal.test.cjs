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

test('clients: removal respects debt and history; location and credit limit are stored and enforced', { timeout: 90000 }, async () => {
  const temporary = fs.mkdtempSync(path.join(os.tmpdir(), 'agromax-client-removal-'));
  fs.mkdirSync(path.join(temporary, 'db'));
  const processes = [], descriptors = [];
  const launch = (name, command, args, options = {}) => {
    const log = fs.openSync(path.join(temporary, `${name}.log`), 'a', 0o600); descriptors.push(log);
    const child = spawn(command, args, { ...options, stdio: ['ignore', log, log] }); processes.push(child); return child;
  };
  let connection;
  try {
    const mongoPort = await freePort(), appPort = await freePort();
    const uri = `mongodb://127.0.0.1:${mongoPort}/agromax_mvp_client_removal?directConnection=true`;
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
    const seller = await request('POST', '/users', { username: 'client-seller', password: 'synthetic-seller-password', fullName: 'Vendedor clientes', role: 'VENDEDOR', branchAssignments: [{ branchId: id(8002), role: 'VENDEDOR' }] });
    const { JwtService } = require('@nestjs/jwt');
    const sellerAuth = `Bearer ${new JwtService({ secret: jwtSecret }).sign({ sub: seller.id, username: seller.username, role: 'VENDEDOR' })}`;

    // A client nobody used: it can be deleted, but only by an admin.
    const fresh = await request('POST', '/clients', { name: 'CLIENTE SIN MOVIMIENTOS', documentNumber: '11112222' });
    let check = await request('GET', `/clients/${fresh.id}/removal-check`);
    assert.deepEqual([check.pendingDebt, check.sales, check.quotes, check.credits, check.canDeactivate, check.canDelete, check.reason], [0, 0, 0, 0, true, true, undefined]);
    authorization = sellerAuth;
    await request('DELETE', `/clients/${fresh.id}`, undefined, 403);
    authorization = admin;
    assert.deepEqual(await request('DELETE', `/clients/${fresh.id}`), { id: fresh.id, deleted: true });
    await request('GET', `/clients/${fresh.id}`, undefined, 404);
    await request('DELETE', `/clients/${fresh.id}`, undefined, 404);
    await request('GET', '/clients/not-an-id/removal-check', undefined, 404);

    // A client with pending credit: neither deleted nor deactivated.
    const debtor = await request('POST', '/clients', { name: 'CLIENTE CON DEUDA', documentNumber: '33334444' });
    const sale = await request('POST', '/sales', { clientId: debtor.id, voucherType: 'NONE', isCredit: true, creditName: 'Campaña', items: [{ productId: id(8010), companyId: id(8001), quantity: 1, priceTier: id(8005), unitPrice: 118 }], payments: [{ paymentMethodId: id(8006), amount: 18 }] });
    assert.equal(sale.isCredit, true);
    check = await request('GET', `/clients/${debtor.id}/removal-check`);
    assert.deepEqual([check.pendingDebt, check.openCredits, check.credits, check.sales, check.canDeactivate, check.canDelete], [100, 1, 1, 1, false, false]);
    assert.match(check.reason, /deuda pendiente de S\/ 100\.00/);
    let refused = await fetch(`http://127.0.0.1:${appPort}/api/clients/${debtor.id}`, { method: 'DELETE', headers: { 'x-branch-id': id(8002), Authorization: admin } });
    assert.equal(refused.status, 409);
    assert.match([].concat((await refused.json()).message).join(" "), /deuda pendiente/);
    await request('PUT', `/clients/${debtor.id}`, { isActive: false }, 409);
    // Editing other fields of a debtor still works.
    assert.equal((await request('PUT', `/clients/${debtor.id}`, { phone: '999888777', isActive: true })).phone, '999888777');
    assert.equal((await request('GET', `/clients/${debtor.id}`)).isActive, true);

    // Once paid, it can be deactivated (and reactivated), but its history keeps it from being deleted.
    const [credit] = await request('GET', `/credits/client/${debtor.id}/open`);
    await request('POST', `/credits/${credit.id}/payments`, { paymentMethodId: id(8006), amount: 100 });
    check = await request('GET', `/clients/${debtor.id}/removal-check`);
    assert.deepEqual([check.pendingDebt, check.openCredits, check.canDeactivate, check.canDelete], [0, 0, true, false]);
    assert.match(check.reason, /1 venta, 1 crédito registradas.*inactívalo/);
    await request('DELETE', `/clients/${debtor.id}`, undefined, 409);
    authorization = sellerAuth;
    assert.equal((await request('PUT', `/clients/${debtor.id}`, { isActive: false })).isActive, false);
    assert.equal((await request('PUT', `/clients/${debtor.id}`, { isActive: true })).isActive, true);
    authorization = admin;
    assert.ok(await db.collection('clients').findOne({ _id: new mongoose.Types.ObjectId(debtor.id) }));

    // Location and credit limit. Only an admin sets the limit; sellers can still edit the rest.
    authorization = sellerAuth;
    await request('POST', '/clients', { name: 'LIMITE VENDEDOR', creditLimit: 50 }, 403);
    const sellerClient = await request('POST', '/clients', { name: 'CLIENTE DEL VENDEDOR', ubigeo: '130201', hamlet: 'Caserío El Milagro' });
    assert.deepEqual([sellerClient.ubigeo, sellerClient.hamlet, sellerClient.creditLimit], ['130201', 'Caserío El Milagro', undefined]);
    assert.equal((await request('PUT', `/clients/${sellerClient.id}`, { phone: '911222333', creditLimit: 0 })).phone, '911222333');
    await request('PUT', `/clients/${sellerClient.id}`, { creditLimit: 50 }, 403);
    authorization = admin;
    await request('POST', '/clients', { name: 'UBIGEO MALO', ubigeo: '12' }, 400);
    await request('POST', '/clients', { name: 'LIMITE MALO', creditLimit: -1 }, 400);
    const limited = await request('POST', '/clients', { name: 'CLIENTE CON LIMITE', documentNumber: '55556666', ubigeo: '130202', hamlet: 'Centro poblado Chiquitoy', creditLimit: 200 });
    assert.deepEqual([limited.ubigeo, limited.hamlet, limited.creditLimit], ['130202', 'Centro poblado Chiquitoy', 200]);
    const creditSale = (unitPrice, deposit) => ({ clientId: limited.id, voucherType: 'NONE', isCredit: true, creditName: 'Campaña límite', items: [{ productId: id(8010), companyId: id(8001), quantity: 1, priceTier: id(8005), unitPrice }], payments: deposit ? [{ paymentMethodId: id(8006), amount: deposit }] : [] });
    await request('POST', '/sales', creditSale(118, 18)); // owes 100
    const salesBefore = await db.collection('sales').countDocuments({ client: new mongoose.Types.ObjectId(limited.id) });
    const over = await fetch(`http://127.0.0.1:${appPort}/api/sales`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-branch-id': id(8002), Authorization: admin }, body: JSON.stringify(creditSale(118)) });
    assert.equal(over.status, 400);
    assert.match([].concat((await over.json()).message).join(' '), /Supera el límite de crédito de CLIENTE CON LIMITE\. Límite S\/ 200\.00, deuda actual S\/ 100\.00, disponible S\/ 100\.00; esta venta deja S\/ 118\.00/);
    assert.equal(await db.collection('sales').countDocuments({ client: new mongoose.Types.ObjectId(limited.id) }), salesBefore, 'a refused credit must not leave a sale behind');
    await request('POST', '/sales', creditSale(118, 18)); // exactly reaches the 200 limit
    await request('POST', '/sales', creditSale(30), 400);
    // Cash sales are never limited.
    await request('POST', '/sales', { clientId: limited.id, voucherType: 'NONE', items: [{ productId: id(8010), companyId: id(8001), quantity: 1, priceTier: id(8005), unitPrice: 118 }], payments: [{ paymentMethodId: id(8006), amount: 118 }] });
    // Clearing: empty location and a 0 limit remove the fields (no limit any more).
    const cleared = await request('PUT', `/clients/${limited.id}`, { ubigeo: '', hamlet: '', creditLimit: 0 });
    assert.deepEqual([cleared.ubigeo, cleared.hamlet, cleared.creditLimit], [undefined, undefined, undefined]);
    await request('POST', '/sales', creditSale(30));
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
