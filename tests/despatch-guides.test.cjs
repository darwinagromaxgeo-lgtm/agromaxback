const { test } = require('node:test');
const assert = require('node:assert/strict');
const { spawn, execFileSync } = require('node:child_process');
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
// The real billing service runs in simulation mode: Greenter builds and signs the guide, nothing reaches SUNAT.
const runtime = path.resolve(__dirname, '../../.runtime/php-runtime');
const php = process.env.PHP_BIN || path.join(runtime, 'usr/bin/php8.3');
const phpAvailable = fs.existsSync(php);
const phpEnv = () => process.env.PHP_BIN ? {} : { LD_LIBRARY_PATH: execFileSync('find', [runtime, '-name', '*.so*', '-printf', '%h\n']).toString().split('\n').filter((v, i, a) => v && a.indexOf(v) === i).join(':') };

test('a purchase guide is numbered, built by Greenter in simulation and stored with its PDF and XML', { timeout: 120000, skip: !phpAvailable && 'PHP runtime not available' }, async () => {
  const temporary = fs.mkdtempSync(path.join(os.tmpdir(), 'agromax-despatch-'));
  fs.mkdirSync(path.join(temporary, 'db'));
  const processes = [], descriptors = [];
  const launch = (name, command, args, options = {}) => {
    const log = fs.openSync(path.join(temporary, `${name}.log`), 'a', 0o600); descriptors.push(log);
    const child = spawn(command, args, { ...options, stdio: ['ignore', log, log] }); processes.push(child); return child;
  };
  let connection;
  try {
    const mongoPort = await freePort(), appPort = await freePort(), billingPort = await freePort();
    const uri = `mongodb://127.0.0.1:${mongoPort}/agromax_mvp_despatch?directConnection=true`;
    launch('mongo', process.env.MONGOD_BIN || path.join(os.homedir(), '.cache/agromax-runtime/mongodb/bin/mongod'), ['--dbpath', path.join(temporary, 'db'), '--port', String(mongoPort), '--bind_ip', '127.0.0.1', '--replSet', 'despatch-test']);
    for (let attempt = 0; attempt < 60; attempt++) {
      try { connection = await mongoose.createConnection(uri, { serverSelectionTimeoutMS: 200 }).asPromise(); break; } catch { await delay(100); }
    }
    assert.ok(connection, 'Disposable MongoDB must start');
    const db = connection.db;
    await db.admin().command({ replSetInitiate: { _id: 'despatch-test', members: [{ _id: 0, host: `127.0.0.1:${mongoPort}` }] } });
    for (let attempt = 0; attempt < 100; attempt++) { if ((await db.admin().command({ hello: 1 })).isWritablePrimary) break; await delay(100); }
    const password = randomBytes(16).toString('hex'), key = randomBytes(16).toString('hex'), ruc = '20600000001';
    await seed({ MVP_MODE: 'true', MONGODB_URI: uri, MVP_ADMIN_PASSWORD: password });
    const service = path.resolve(__dirname, '../../facturacion-service');
    launch('billing', php, [...(process.env.PHP_BIN ? [] : ['-c', path.join(runtime, 'php.ini')]), '-S', `127.0.0.1:${billingPort}`, '-t', 'public', 'public/index.php'], { cwd: service, env: { ...process.env, ...phpEnv(), AGROMAX_MODE: 'simulation', AGROMAX_API_KEY: key, COMPANY_RUC: ruc } });
    const backend = path.resolve(__dirname, '..');
    const app = launch('backend', process.execPath, ['dist/main.js'], { cwd: backend, env: { ...process.env, AGROMAX_ENV_FILE: path.join(temporary, 'absent.env'), MONGODB_URI: uri, PORT: String(appPort), JWT_SECRET: randomBytes(32).toString('hex'), GREENTER_ENABLED: 'false', GREENTER_SIMULATION_ENABLED: 'true', GREENTER_ALLOW_PRODUCTION: 'false', GREENTER_SERVICE_URL: `http://127.0.0.1:${billingPort}`, GREENTER_API_KEY: key, GREENTER_ISSUER_RUC: ruc, DECOLECTA_API_KEY: '' } });
    for (let attempt = 0; attempt < 150; attempt++) {
      if (app.exitCode !== null) throw new Error(`Test backend exited. Log: ${path.join(temporary, 'backend.log')}`);
      try { if ((await fetch(`http://127.0.0.1:${appPort}/api/health`)).ok && (await fetch(`http://127.0.0.1:${billingPort}/api/health`)).ok) break; } catch {}
      await delay(100);
    }
    let authorization;
    const request = async (method, route, body, expected = method === 'POST' ? 201 : 200) => {
      const response = await fetch(`http://127.0.0.1:${appPort}/api${route}`, { method, headers: { 'Content-Type': 'application/json', 'x-branch-id': id(8002), ...(authorization ? { Authorization: authorization } : {}) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
      const data = await response.json();
      assert.equal(response.status, expected, `${route}: ${JSON.stringify(data)}`); return expected >= 400 ? data : data.data;
    };
    authorization = `Bearer ${(await request('POST', '/auth/login', { username: 'mvpadmin', password })).accessToken}`;

    const status = await request('GET', '/despatch-guides/status');
    assert.equal(status.ready, true, status.message);
    assert.equal(status.simulation, true);
    assert.equal(status.series, 'TDEM');

    const purchase = await request('POST', '/purchases', { companyId: id(8001), supplier: 'PROVEEDOR & SEMILLAS S.A.C.', supplierRuc: '20100182263', documentType: 'FACTURA', documentSeries: 'F010', documentNumber: '00000483', paymentType: 'CREDITO', paymentScheduleType: 'SINGLE_DATE', dueDate: '2030-01-01',
      items: [{ productId: id(8010), quantity: 40, unitCost: 10 }], bonificationItems: [{ productId: id(8010), quantity: 2 }] });
    const prepared = await request('GET', `/despatch-guides/purchase/${purchase.id}`);
    assert.equal(prepared.purchase.supplierRuc, '20100182263');
    assert.equal(prepared.purchase.document, 'F010-483');
    assert.deepEqual(prepared.items.map(item => [item.productId, item.quantity]), [[id(8010), 42]]);

    const today = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Lima' });
    const input = { purchaseId: purchase.id, transferDate: today, grossWeight: 1000.5, weightUnit: 'KGM', packages: 42,
      departure: { ubigeo: '150103', address: 'AV. LOS PROVEEDORES 123 <ALMACÉN>' }, arrival: { ubigeo: '130201', address: 'CALLE PRINCIPAL 456' },
      transportMode: '02', vehiclePlate: 'ABC123', drivers: [{ documentType: '1', documentNumber: '12345678', firstName: 'JUAN', lastName: 'PÉREZ', license: 'Q12345678' }],
      items: prepared.items.map(({ productId, description, unit, quantity }) => ({ productId, description, unit, quantity })) };
    const guide = await request('POST', '/despatch-guides', input);
    assert.equal(guide.status, 'SIMULATED', JSON.stringify({ ...guide, pdfBase64: undefined, xmlBase64: undefined }));
    assert.equal(guide.number, 'TDEM-00000001');
    assert.equal(Buffer.from(guide.pdfBase64, 'base64').subarray(0, 5).toString(), '%PDF-');
    const xml = Buffer.from(guide.xmlBase64, 'base64').toString('utf8');
    for (const fragment of ['<cbc:ID>TDEM-1</cbc:ID>', '>02</cbc:HandlingCode>', '20100182263', 'F010-483', '<cbc:ID>ABC123</cbc:ID>', 'Q12345678', 'unitCode="KGM">1000.500<', '>42</cbc:DeliveredQuantity>']) assert.ok(xml.includes(fragment), `XML must include ${fragment}`);

    const publicTransport = { ...input, transportMode: '01', transferDate: undefined, carrierDeliveryDate: today, vehiclePlate: undefined, drivers: undefined, carrier: { ruc: '20512345678', name: 'TRANSPORTES SAC' } };
    const second = await request('POST', '/despatch-guides', publicTransport);
    assert.equal(second.number, 'TDEM-00000002');
    assert.equal(second.status, 'SIMULATED');
    const publicXml = Buffer.from(second.xmlBase64, 'base64').toString('utf8');
    assert.ok(!publicXml.includes('DriverPerson'));
    assert.ok(publicXml.includes(`<cbc:OccurrenceDate>${today}</cbc:OccurrenceDate>`));
    assert.ok(!publicXml.includes('<cbc:StartDate>'));
    assert.match(JSON.stringify((await request('POST', '/despatch-guides', { ...publicTransport, carrierDeliveryDate: undefined }, 400)).message), /fecha de entrega/);
    assert.match(JSON.stringify((await request('POST', '/despatch-guides', { ...publicTransport, vehiclePlate: input.vehiclePlate, drivers: input.drivers }, 400)).message), /fecha de inicio/);

    for (const [change, message] of [
      [{ vehiclePlate: undefined }, /placa/], [{ drivers: [] }, /conductor/], [{ transferDate: '2020-01-01' }, /antes de hoy/],
      [{ transportMode: '01', carrier: undefined }, /transportista/], [{ transportMode: '01', carrier: { ruc: '20512345678', name: 'TRANSPORTES SAC' }, drivers: undefined }, /placa y el conductor/], [{ transportMode: '01', carrier: { ruc, name: 'MISMA EMPRESA' } }, /privado/],
      [{ vehiclePlate: 'ABC-123' }, /placa/i], [{ departure: { ubigeo: '15', address: 'X' } }, /ubigeo/], [{ items: [] }, /items/], [{ grossWeight: 0 }, /grossWeight/],
      [{ purchaseId: id(999999) }, /Compra no encontrada/],
    ]) {
      const error = await request('POST', '/despatch-guides', { ...input, ...change }, change.purchaseId ? 404 : 400);
      assert.match(JSON.stringify(error.message), message);
    }
    const list = await request('GET', '/despatch-guides');
    assert.equal(list.total, 2, 'Rejected requests never reserve a number');
    assert.deepEqual(list.data.map(item => item.number), ['TDEM-00000002', 'TDEM-00000001']);
    assert.ok(list.data.every(item => !('pdfBase64' in item) && item.supplierRuc === '20100182263' && item.relatedDocument === 'F010-483'));
    const linked = await request('GET', `/despatch-guides?purchaseId=${purchase.id}&limit=1`);
    assert.equal(linked.total, 2);
    assert.deepEqual(linked.data.map(item => item.purchaseId), [purchase.id]);
    const unrelated = await request('GET', `/despatch-guides?purchaseId=${id(999999)}`);
    assert.equal(unrelated.total, 0);
    assert.deepEqual(unrelated.data, []);
    await request('GET', '/despatch-guides?purchaseId=incorrecto', undefined, 400);
    assert.equal((await request('GET', `/despatch-guides/${guide.id}`)).number, 'TDEM-00000001');
    assert.equal((await request('POST', `/despatch-guides/${guide.id}/check`)).status, 'SIMULATED');
    assert.equal((await request('GET', `/despatch-guides/purchase/${purchase.id}`)).previous.length, 2);

    const otherBranch = await fetch(`http://127.0.0.1:${appPort}/api/despatch-guides/${guide.id}`, { headers: { Authorization: authorization, 'x-branch-id': id(8100) } });
    assert.notEqual(otherBranch.status, 200, 'A guide is visible only in its branch');
  } finally {
    await connection?.close().catch(() => {});
    for (const child of processes.reverse()) { child.kill('SIGTERM'); }
    await delay(300);
    for (const descriptor of descriptors) fs.closeSync(descriptor);
    fs.rmSync(temporary, { recursive: true, force: true });
  }
});
