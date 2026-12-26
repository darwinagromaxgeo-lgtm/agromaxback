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

test('purchase orders: numbering, IGV, approval, conversion into a purchase and cancellation', { timeout: 90000 }, async () => {
  const temporary = fs.mkdtempSync(path.join(os.tmpdir(), 'agromax-purchase-orders-'));
  fs.mkdirSync(path.join(temporary, 'db'));
  const processes = [], descriptors = [];
  const launch = (name, command, args, options = {}) => {
    const log = fs.openSync(path.join(temporary, `${name}.log`), 'a', 0o600); descriptors.push(log);
    const child = spawn(command, args, { ...options, stdio: ['ignore', log, log] }); processes.push(child); return child;
  };
  let connection;
  try {
    const mongoPort = await freePort(), appPort = await freePort();
    const uri = `mongodb://127.0.0.1:${mongoPort}/agromax_mvp_purchase_orders?directConnection=true`;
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
    const seller = await request('POST', '/users', { username: 'po-seller', password: 'synthetic-seller-password', fullName: 'Vendedor OC', role: 'VENDEDOR', branchAssignments: [{ branchId: id(8002), role: 'VENDEDOR' }] });
    const { JwtService } = require('@nestjs/jwt');
    const sellerAuth = `Bearer ${new JwtService({ secret: jwtSecret }).sign({ sub: seller.id, username: seller.username, role: 'VENDEDOR' })}`;
    const raw = async (method, route, body, auth = admin) => {
      const response = await fetch(`http://127.0.0.1:${appPort}/api${route}`, { method, headers: { 'Content-Type': 'application/json', 'x-branch-id': id(8002), Authorization: auth }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
      return { status: response.status, message: [].concat((await response.json()).message).join(' ') };
    };
    const base = { companyId: id(8001), supplier: 'PROVEEDOR SINTETICO SAC', supplierRuc: '20111111111', supplierContact: 'Ana Ruiz', issueDate: '2026-12-01', deliveryPlace: 'Almacén Sausal', transport: 'Directo (a cargo del proveedor)', requestedBy: 'Jefe de tienda', notes: 'Entregar en horario de mañana' };

    // Prices without IGV: 10 × 100 = 1000 + 180 IGV.
    let first = await request('POST', '/purchase-orders', { ...base, items: [{ productId: id(8010), quantity: 10, unitPrice: 100 }] });
    assert.deepEqual([first.orderNumber, first.status, first.subtotal, first.igv, first.total, first.items[0].productName, first.items[0].unitPriceConIgv], ['OC-000001', 'PENDING', 1000, 180, 1180, 'MVP - Producto gravado', 118]);
    assert.equal(first.createdByName !== undefined, true);
    // Prices with IGV: 2 × 118 = 236 → 200 + 36.
    let second = await request('POST', '/purchase-orders', { ...base, priceIncludesIgv: true, paymentForm: 'CREDITO', creditDays: 30, items: [{ productId: id(8010), quantity: 2, unitPrice: 118 }] });
    assert.deepEqual([second.orderNumber, second.subtotal, second.igv, second.total, second.creditDays], ['OC-000002', 200, 36, 236, 30]);

    // Validation.
    assert.equal((await raw('POST', '/purchase-orders', { ...base, items: [] })).status, 400);
    assert.match((await raw('POST', '/purchase-orders', { ...base, items: [{ productId: id(8010), quantity: 1, unitPrice: 1 }, { productId: id(8010), quantity: 1, unitPrice: 1 }] })).message, /aparece dos veces/);
    assert.match((await raw('POST', '/purchase-orders', { ...base, currency: 'USD', items: [{ productId: id(8010), quantity: 1, unitPrice: 1 }] })).message, /tipo de cambio/);
    assert.match((await raw('POST', '/purchase-orders', { ...base, paymentForm: 'CREDITO', items: [{ productId: id(8010), quantity: 1, unitPrice: 1 }] })).message, /días de crédito/);
    assert.equal((await raw('POST', '/purchase-orders', { ...base, supplierRuc: '123', items: [{ productId: id(8010), quantity: 1, unitPrice: 1 }] })).status, 400);

    // Sellers don't see purchase orders.
    assert.equal((await raw('GET', '/purchase-orders', undefined, sellerAuth)).status, 403);

    // Only an approved order converts; editing an approved order sends it back to pending.
    assert.match((await raw('POST', `/purchase-orders/${first.id}/convert`, { companyId: id(8001), supplier: base.supplier, items: [{ productId: id(8010), quantity: 10, unitCost: 118 }] })).message, /está pendiente/);
    first = await request('PATCH', `/purchase-orders/${first.id}/approve`);
    assert.equal(first.status, 'APPROVED'); assert.ok(first.approvedByName); assert.ok(first.approvedAt);
    first = await request('PUT', `/purchase-orders/${first.id}`, { ...base, notes: '', items: [{ productId: id(8010), quantity: 12, unitPrice: 100 }] });
    assert.deepEqual([first.status, first.approvedBy, first.notes, first.total], ['PENDING', undefined, undefined, 1416]);
    first = await request('PATCH', `/purchase-orders/${first.id}/approve`);
    assert.equal((await raw('PATCH', `/purchase-orders/${first.id}/approve`)).status, 409);

    // Conversion registers the purchase (stock enters later, on reception) and links both.
    const stockBefore = (await db.collection('stocks').findOne({ product: new mongoose.Types.ObjectId(id(8010)), branch: new mongoose.Types.ObjectId(id(8002)) }))?.quantity;
    const purchaseBody = { companyId: id(8001), supplier: base.supplier, supplierRuc: base.supplierRuc, paymentType: 'CONTADO', documentType: 'FACTURA', documentSeries: 'F001', documentNumber: '900', items: [{ productId: id(8010), quantity: 12, unitCost: 118 }] };
    assert.match((await raw('POST', `/purchase-orders/${first.id}/convert`, { ...purchaseBody, companyId: id(8999) })).message, /misma empresa/);
    const purchase = await request('POST', `/purchase-orders/${first.id}/convert`, purchaseBody);
    assert.deepEqual([purchase.purchaseOrderId, purchase.purchaseOrderNumber, purchase.receptionStatus], [first.id, 'OC-000001', 'PENDING']);
    first = await request('GET', `/purchase-orders/${first.id}`);
    assert.deepEqual([first.status, first.convertedPurchaseId], ['CONVERTED', purchase.id]);
    assert.ok(first.convertedAt);
    assert.equal((await request('GET', `/purchases/${purchase.id}`)).purchaseOrderNumber, 'OC-000001');
    assert.equal((await db.collection('stocks').findOne({ product: new mongoose.Types.ObjectId(id(8010)), branch: new mongoose.Types.ObjectId(id(8002)) }))?.quantity, stockBefore);
    assert.equal((await raw('POST', `/purchase-orders/${first.id}/convert`, { ...purchaseBody, documentNumber: '901' })).status, 409);
    assert.equal((await raw('PUT', `/purchase-orders/${first.id}`, { ...base, items: [{ productId: id(8010), quantity: 1, unitPrice: 1 }] })).status, 409);
    assert.equal((await raw('PATCH', `/purchase-orders/${first.id}/cancel`, { reason: 'x' })).status, 409);

    // A purchase that fails (same invoice number again) leaves the order approved.
    await request('PATCH', `/purchase-orders/${second.id}/approve`);
    assert.equal((await raw('POST', `/purchase-orders/${second.id}/convert`, { ...purchaseBody, items: [{ productId: id(8010), quantity: 2, unitCost: 118 }] })).status, 409);
    second = await request('GET', `/purchase-orders/${second.id}`);
    assert.deepEqual([second.status, second.convertedAt, second.convertedPurchaseId], ['APPROVED', undefined, undefined]);

    // Cancellation needs a reason; a cancelled order can't be edited or approved.
    assert.equal((await raw('PATCH', `/purchase-orders/${second.id}/cancel`, { reason: '  ' })).status, 400);
    second = await request('PATCH', `/purchase-orders/${second.id}/cancel`, { reason: 'Proveedor sin stock' });
    assert.deepEqual([second.status, second.cancelReason], ['CANCELLED', 'Proveedor sin stock']);
    assert.equal((await raw('PATCH', `/purchase-orders/${second.id}/approve`)).status, 409);

    // Listing and filters.
    assert.equal((await request('GET', '/purchase-orders')).total, 2);
    assert.deepEqual((await request('GET', '/purchase-orders?status=CANCELLED')).data.map(order => order.orderNumber), ['OC-000002']);
    assert.equal((await request('GET', '/purchase-orders?search=OC-000001')).total, 1);
    assert.equal((await request('GET', '/purchase-orders?search=20111111111')).total, 2);
    assert.equal((await raw('GET', `/purchase-orders/${id(8999)}`)).status, 404);
    // Deleting the converted purchase reopens the order (APPROVED) so it can be converted again.
    const deleted = await request('DELETE', `/purchases/${purchase.id}`);
    assert.equal(deleted.purchaseOrderReopened, true);
    first = await request('GET', `/purchase-orders/${first.id}`);
    assert.deepEqual([first.status, first.convertedPurchaseId, first.convertedAt], ['APPROVED', undefined, undefined]);
    const again = await request('POST', `/purchase-orders/${first.id}/convert`, { ...purchaseBody, documentNumber: '902' });
    assert.equal((await request('GET', `/purchase-orders/${first.id}`)).convertedPurchaseId, again.id);
    // A new order keeps counting.
    assert.equal((await request('POST', '/purchase-orders', { ...base, items: [{ productId: id(8010), quantity: 1, unitPrice: 5 }] })).orderNumber, 'OC-000003');

    const valuationUrl = `/stock/valuation?companyId=${id(8001)}`;
    assert.equal((await raw('GET', valuationUrl, undefined, sellerAuth)).status, 403);
    assert.equal((await raw('GET', `/stock/valuation?companyId=${id(8999)}`)).status, 403);
    const pendingValuation = await request('GET', valuationUrl);
    assert.equal(pendingValuation.find(row => row.productId === id(8010)).purchase, undefined);

    await request('POST', `/purchases/${again.id}/receive`, { items: [{ productId: id(8010), quantity: 2 }] });
    const objectId = number => new mongoose.Types.ObjectId(id(number));
    await db.collection('products').updateOne({ _id: objectId(8011) }, { $set: { tracksLot: true, isActive: false } });
    await db.collection('product_lots').insertMany([
      { product: objectId(8011), company: objectId(8001), branch: objectId(8002), lotNumber: 'L1', currentQuantity: 7, isActive: true },
      { product: objectId(8011), company: objectId(8001), branch: objectId(8002), lotNumber: 'L2', currentQuantity: 5, isActive: false },
    ]);
    await db.collection('purchases').insertOne({
      branch: objectId(8998), company: objectId(8001), date: new Date('2026-12-31'),
      items: [{ product: objectId(8010), receivedQty: 7, unitCost: 999 }],
    });
    const accounting = await request('POST', '/users', {
      username: 'valuation-accounting', password: 'synthetic-accounting-password', fullName: 'Contabilidad',
      role: 'CONTABILIDAD', branchAssignments: [{ branchId: id(8002), role: 'CONTABILIDAD' }],
    });
    authorization = `Bearer ${new JwtService({ secret: jwtSecret }).sign({ sub: accounting.id, username: accounting.username, role: 'CONTABILIDAD' })}`;
    const valuation = await request('GET', valuationUrl);
    const withCost = valuation.find(row => row.productId === id(8010));
    assert.deepEqual([withCost.quantity, withCost.purchase.unitCost, withCost.purchase.documentNumber], [stockBefore + 2, 118, '902']);
    const tracked = valuation.find(row => row.productId === id(8011));
    assert.deepEqual([tracked.quantity, tracked.isActive, tracked.purchase], [7, false, undefined]);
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
