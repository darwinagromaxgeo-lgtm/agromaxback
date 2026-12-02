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

const id = n => String(n).padStart(24, '0');
const oid = n => new mongoose.Types.ObjectId(id(n));
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
async function freePort() {
  const server = net.createServer();
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;
  await new Promise(resolve => server.close(resolve));
  return port;
}

test('catalog review diagnoses the whole branch and safely completes shared data and branch prices', { timeout: 90000 }, async t => {
  const temporary = fs.mkdtempSync(path.join(os.tmpdir(), 'agromax-catalog-review-'));
  fs.mkdirSync(path.join(temporary, 'db'));
  const processes = [], descriptors = [];
  const launch = (name, command, args, options = {}) => {
    const log = fs.openSync(path.join(temporary, name + '.log'), 'a', 0o600);
    descriptors.push(log);
    const child = spawn(command, args, { ...options, stdio: ['ignore', log, log] });
    processes.push(child);
    return child;
  };
  let connection;
  try {
    const mongoPort = await freePort(), appPort = await freePort();
    const uri = `mongodb://127.0.0.1:${mongoPort}/agromax_mvp_catalogreview?directConnection=true`;
    launch('mongo', process.env.MONGOD_BIN || path.join(os.homedir(), '.cache/agromax-runtime/mongodb/bin/mongod'), [
      '--dbpath', path.join(temporary, 'db'), '--port', String(mongoPort), '--bind_ip', '127.0.0.1', '--replSet', 'product-test',
    ]);
    for (let attempt = 0; attempt < 80; attempt++) {
      try { connection = await mongoose.createConnection(uri, { serverSelectionTimeoutMS: 200 }).asPromise(); break; }
      catch { await delay(100); }
    }
    assert.ok(connection, 'Disposable MongoDB must start');
    const db = connection.db;
    await db.admin().command({ replSetInitiate: { _id: 'product-test', members: [{ _id: 0, host: `127.0.0.1:${mongoPort}` }] } });
    for (let attempt = 0; attempt < 100; attempt++) {
      if ((await db.admin().command({ hello: 1 })).isWritablePrimary) break;
      await delay(100);
    }
    const password = randomBytes(18).toString('hex');
    await seed({ MVP_MODE: 'true', MONGODB_URI: uri, MVP_ADMIN_PASSWORD: password });
    await db.collection('branches').insertOne({ _id: oid(8100), code: 'OTRA', name: 'Otra sucursal', companies: [oid(8001)], isActive: true });
    await db.collection('companies').insertMany([
      { _id: oid(8200), name: 'Segunda empresa', ruc: '20600000002', isActive: true },
      { _id: oid(8201), name: 'Inactiva', ruc: '20600000003', isActive: false },
      { _id: oid(8202), name: 'No pertenece a la sucursal', ruc: '20600000004', isActive: true },
    ]);
    await db.collection('branches').updateOne({ _id: oid(8002) }, { $set: { companies: [oid(8001), oid(8200), oid(8201), oid(8299)] } });
    const secret = randomBytes(32).toString('hex');
    const app = launch('backend', process.execPath, ['dist/main.js'], {
      cwd: path.resolve(__dirname, '..'),
      env: { ...process.env, AGROMAX_ENV_FILE: path.join(temporary, 'absent.env'), MONGODB_URI: uri, PORT: String(appPort), JWT_SECRET: secret,
        GREENTER_ENABLED: 'false', GREENTER_ALLOW_PRODUCTION: 'false', GREENTER_SIMULATION_ENABLED: 'false', DECOLECTA_API_KEY: '' },
    });
    for (let attempt = 0; attempt < 150; attempt++) {
      if (app.exitCode !== null) throw new Error('Backend exited. Log: ' + path.join(temporary, 'backend.log'));
      try { if ((await fetch(`http://127.0.0.1:${appPort}/api/health`)).ok) break; } catch {}
      await delay(100);
    }
    let authorization;
    const request = async (method, route, body, expected = method === 'POST' ? 201 : 200, branch = id(8002)) => {
      const response = await fetch(`http://127.0.0.1:${appPort}/api${route}`, {
        method, headers: { 'Content-Type': 'application/json', ...(branch ? { 'x-branch-id': branch } : {}), ...(authorization ? { Authorization: authorization } : {}) },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      });
      const json = await response.json();
      assert.equal(response.status, expected, `${route}: ${JSON.stringify(json)}; log: ${temporary}/backend.log`);
      return json.data;
    };
    authorization = 'Bearer ' + (await request('POST', '/auth/login', { username: 'mvpadmin', password })).accessToken;
    const adminAuthorization = authorization;
    const payload = {
      name: 'PRODUCTO PRUEBA', description: '', categoryId: id(8004), unit: 'Bolsa', activeIngredients: [], billingEnabled: true,
      initialStocks: [{ companyId: id(8001), quantity: 10 }], location: '',
      prices: [{ priceTierId: id(8005), price: 100 }], taxType: 'GRAVADO', tracksLot: false,
    };
    const snapshot = async () => {
      const result = {};
      for (const collection of ['products', 'stocks', 'stock_movements']) result[collection] = await db.collection(collection).find().sort({ _id: 1 }).toArray();
      return result;
    };
    const raw = (n, extra = {}) => ({ _id: oid(n), name: 'Producto revisión ' + n, category: oid(8004), unit: 'UND', taxType: 'GRAVADO', catalogStatus: 'READY', isActive: true, prices: [{ priceTier: oid(8005), price: 55 }], updatedAt: new Date('2026-11-01T12:00:00Z'), ...extra });
    await db.collection('categories').insertOne({ _id: oid(8290), name: 'Por clasificar', isActive: true });
    await db.collection('price-tiers').insertOne({ _id: oid(8205), name: 'Mayorista', priority: 2, isActive: true });
    await db.collection('branches').updateOne({ _id: oid(8100) }, { $set: { companies: [oid(8001), oid(8200)] } });
    await db.collection('products').insertMany([
      raw(8300, { unit: 'PENDIENTE', taxType: 'PENDIENTE', category: oid(8290), prices: [{ priceTier: oid(8205), company: oid(8001), branch: oid(8002), price: 10 }, { priceTier: oid(8005), company: oid(8200), branch: oid(8100), price: 70 }] }),
      raw(8301, { prices: [] }), raw(8302, { prices: [{ priceTier: oid(8005), company: oid(8001), branch: oid(8100), price: 80 }], catalogImport: { branchId: id(8002) } }),
      raw(8303), raw(8304, { isActive: false, prices: [] }), raw(8305, { prices: [], catalogImport: { deduplication: { inventoryConsolidated: true, canonicalProductId: id(8300) } } }),
      raw(8306, { catalogStatus: 'PENDING_REVIEW' }), raw(8310, { tracksLot: true }),
      ...Array.from({ length: 25 }, (_, i) => raw(8400 + i, { name: 'A listo ' + i })),
    ]);
    await db.collection('stocks').insertMany([{ product: oid(8301), branch: oid(8002), company: oid(8001), quantity: 3 }, { product: oid(8310), branch: oid(8002), company: oid(8001), quantity: 77 }]);
    await db.collection('product_lots').insertMany([{ product: oid(8310), branch: oid(8002), company: oid(8001), lotNumber: 'ACTIVE', currentQuantity: 2.5, initialQuantity: 2.5, isActive: true }, { product: oid(8310), branch: oid(8002), company: oid(8001), lotNumber: 'INACTIVE', currentQuantity: 5, initialQuantity: 5, isActive: false }]);
    const review = (query = '', branch = id(8002), expected = 200) => request('GET', '/products/catalog-review?companyId=' + id(8001) + '&priceTierId=' + id(8005) + query, undefined, expected, branch);
    const complete = (product, changes = {}, branch = id(8002), expected = 200) => request('PUT', '/products/' + product.id + '/catalog-completion', {
      branchId: branch, companyId: id(8001), priceTierId: id(8005), expectedUpdatedAt: product.updatedAt || null, ...changes,
    }, expected, branch);
    const findRow = async (number, branch = id(8002)) => (await review('&status=ALL&search=' + number, branch)).data.find(row => row.product.id === id(number));
    await t.test('ordinary creation and edits use the same missing-data rules as the pending tab', async () => {
      const incomplete = await request('POST', '/products', { name: 'Manual con categoría pendiente', categoryId: id(8290), unit: 'UND', taxType: 'GRAVADO', prices: [{ priceTierId: id(8005), price: 10 }] });
      assert.equal(incomplete.catalogStatus, 'PENDING_REVIEW');
      const edited = await request('PUT', '/products/' + incomplete.id, { categoryId: id(8004) });
      assert.equal(edited.catalogStatus, 'READY');
      const noPrice = await request('POST', '/products', { name: 'Manual sin precio', categoryId: id(8004), unit: 'UND', taxType: 'GRAVADO' });
      assert.equal(noPrice.catalogStatus, 'PENDING_REVIEW');
    });
    await t.test('diagnosis finds every pending item beyond the first page and distinguishes missing data from zero stock', async () => {
      const before = await snapshot();
      const result = await review('&limit=100');
      for (const n of [8300, 8301, 8302, 8306]) assert.ok(result.data.some(row => row.product.id === id(n)), 'Pending ' + n);
      for (const n of [8303, 8304, 8305, 8310]) assert.ok(!result.data.some(row => row.product.id === id(n)), 'Not pending ' + n);
      assert.deepEqual(result.data.find(row => row.product.id === id(8300)).pending.map(reason => reason.code).sort(), ['CATEGORY', 'PRICE', 'TAX', 'UNIT']);
      const zero = await findRow(8303); assert.equal(zero.dataStatus, 'COMPLETE'); assert.equal(zero.stockStatus, 'EMPTY'); assert.equal(zero.quantity, 0);
      const lots = await findRow(8310); assert.equal(lots.quantity, 2.5);
      assert.deepEqual(await snapshot(), before, 'Reading diagnostics never rewrites catalog flags or inventory');
      assert.equal((await review('&limit=2&page=2')).data.length, 2);
      assert.ok((await review('&reason=CATEGORY')).data.every(row => row.pending.some(reason => reason.code === 'CATEGORY')));
      assert.ok((await review('&availability=AVAILABLE')).data.every(row => row.quantity > 0));
      assert.equal((await review('&search=8302', id(8100))).total, 0, 'A branch price is not missing in its own branch');
    });
    await t.test('scope, company, range and filter validation happen before any change', async () => {
      await review('', null, 400); await review('', id(8999), 404);
      await request('GET', '/products/catalog-review?companyId=' + id(8202) + '&priceTierId=' + id(8005), undefined, 400);
      await request('GET', '/products/catalog-review?companyId=' + id(8001) + '&priceTierId=' + id(8999), undefined, 400);
      for (const query of ['&reason=INVALID', '&limit=0', '&limit=101', '&page=1.5']) await review(query, id(8002), 400);
      const row = await findRow(8303);
      for (const patch of [{ branchId: id(8100) }, { categoryId: id(8290) }, { unit: 'Unidad inventada' }, { price: 0 }, { price: -1 }, { price: null }, { categoryId: null }, { unit: null }, { taxType: null }, { stock: 50 }, { expectedUpdatedAt: undefined }]) await complete(row.product, patch, id(8002), 400);
    });
    await t.test('completion changes only the selected branch/company/range price and shared fields, while preserving zero stock', async () => {
      const row = await findRow(8300, id(8100));
      const original = await db.collection('products').findOne({ _id: oid(8300) });
      const beforeStock = await db.collection('stocks').find().toArray();
      const saved = await complete(row.product, { categoryId: id(8004), unit: 'Unidad', taxType: 'EXONERADO', price: 25 }, id(8100));
      assert.equal(saved.pending.length, 0); assert.equal(saved.product.catalogStatus, 'READY');
      assert.equal(saved.product.prices.length, original.prices.length + 1);
      assert.ok(saved.product.prices.some(price => price.branchId === id(8100) && price.companyId === id(8001) && price.priceTierId === id(8005) && price.price === 25));
      for (const previous of original.prices) assert.ok(saved.product.prices.some(price => price.branchId === previous.branch.toString() && price.companyId === previous.company.toString() && price.priceTierId === previous.priceTier.toString() && price.price === previous.price));
      const other = await findRow(8300); assert.deepEqual(other.pending.map(reason => reason.code), ['PRICE']); assert.equal(other.product.taxType, 'EXONERADO');
      assert.deepEqual(await db.collection('stocks').find().toArray(), beforeStock);
      assert.equal(await db.collection('stock_movements').countDocuments({ product: oid(8300) }), 0);
      const audit = await db.collection('product_catalog_changes').findOne({ product: oid(8300) });
      assert.equal(audit.user.toString(), id(8003)); assert.equal(audit.branch.toString(), id(8100)); assert.equal(audit.before.taxType, 'PENDIENTE'); assert.equal(audit.after.taxType, 'EXONERADO');
      assert.equal((await review('&search=8300', id(8100))).total, 0);
    });
    await t.test('stale forms and concurrent completions cannot overwrite another administrator', async () => {
      const row = await findRow(8301);
      await request('PUT', '/products/' + row.product.id, { description: 'Modificado por otro administrador' });
      const before = await snapshot(); await complete(row.product, { price: 100 }, id(8002), 409); assert.deepEqual(await snapshot(), before);
      const latest = await findRow(8301);
      const responses = await Promise.all([100, 110].map(async price => {
        const response = await fetch(`http://127.0.0.1:${appPort}/api/products/${latest.product.id}/catalog-completion`, { method: 'PUT', headers: { Authorization: authorization, 'Content-Type': 'application/json', 'x-branch-id': id(8002) }, body: JSON.stringify({ branchId: id(8002), companyId: id(8001), priceTierId: id(8005), expectedUpdatedAt: latest.product.updatedAt, price }) }); return response.status;
      }));
      assert.deepEqual(responses.sort(), [200, 409]);
    });
    await t.test('audit failures roll back the product and permit retrying the unchanged form', async () => {
      const row = await findRow(8306), before = await snapshot();
      await db.command({ collMod: 'product_catalog_changes', validator: { $expr: { $eq: [1, 0] } } });
      try { await complete(row.product, {}, id(8002), 500); assert.deepEqual(await snapshot(), before); }
      finally { await db.command({ collMod: 'product_catalog_changes', validator: {} }); }
      const saved = await complete(row.product); assert.equal(saved.product.catalogStatus, 'READY'); assert.equal(saved.pending.length, 0);
    });
    await t.test('a count uses the existing audited flow and never marks an exhausted product as incomplete', async () => {
      const row = await findRow(8303);
      const { randomUUID } = require('node:crypto');
      await request('POST', '/stock-adjustments/batch', { companyId: id(8001), requestId: randomUUID(), reason: 'Conteo físico sintético', items: [{ productId: row.product.id, type: 'SET', quantity: 4, expectedQuantity: 0 }] });
      const counted = await findRow(8303); assert.equal(counted.quantity, 4); assert.equal(counted.dataStatus, 'COMPLETE');
      assert.equal(await db.collection('stock_movements').countDocuments({ product: oid(8303), branch: oid(8002) }), 1);
    });
    await t.test('sellers consult only their assigned branch and cannot edit catalog data', async () => {
      const seller = await request('POST', '/users', { username: 'review-seller', password: 'test-only-password', fullName: 'Vendedor', role: 'VENDEDOR', branchAssignments: [{ branchId: id(8002), role: 'VENDEDOR' }] });
      const { JwtService } = require('@nestjs/jwt'); authorization = 'Bearer ' + new JwtService({ secret }).sign({ sub: seller.id, username: seller.username, role: 'VENDEDOR' });
      await review(); await review('', id(8100), 403);
      const row = await findRow(8303); const before = await snapshot();
      await complete(row.product, { price: 1 }, id(8002), 403); assert.deepEqual(await snapshot(), before);
      authorization = adminAuthorization;
    });
  } finally {
    for (const child of processes.reverse()) {
      if (child.exitCode !== null) continue;
      const ended = new Promise(resolve => child.once('exit', resolve)); child.kill('SIGTERM');
      const timer = setTimeout(() => child.kill('SIGKILL'), 5000); await ended; clearTimeout(timer);
    }
    if (connection) await connection.close();
    for (const descriptor of descriptors) fs.closeSync(descriptor);
  }
});
