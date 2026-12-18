const { test } = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const net = require('node:net');
const mongoose = require('mongoose');
const { cashMethodKey, isCashMethodName, isCashPaymentMethod, summarizeCash } = require('../dist/shared/utils/cash-summary');
const { GetDailySummaryUseCase, summaryPeriodRange } = require('../dist/application/use-cases/dashboard/get-daily-summary.use-case');
const { dashboardRange } = require('../dist/application/use-cases/dashboard/dashboard-range');
const { RegisterAPPaymentUseCase } = require('../dist/application/use-cases/account-payable/register-ap-payment.use-case');
const { apPendingInCurrency } = require('../dist/application/use-cases/account-payable/ap-amounts');
const { CreatePaymentAgreementUseCase } = require('../dist/application/use-cases/payment-agreement/create-payment-agreement.use-case');
const { AddEntryUseCase } = require('../dist/application/use-cases/cash-register/add-entry.use-case');
const { DeleteEntryUseCase } = require('../dist/application/use-cases/cash-register/delete-entry.use-case');

const entry = (amount, method, overrides = {}) => ({ type: 'INCOME', category: 'SALE', amount, description: 'Movimiento', paymentMethodName: method, isDeleted: false, editHistory: [], ...overrides });

test('cash is recognised by a robust name or an explicit flag, never for foreign currency or digital methods', () => {
  for (const name of ['Efectivo', 'Efectivo MVP', ' EFÉCTIVO  caja 1 ', 'efectivo-soles', 'Cash']) assert.equal(cashMethodKey(name), 'efectivo', name);
  for (const name of ['Yape', 'Efectivo dólares', 'Cash USD', 'Transferencia', 'Efectivos varios', '']) assert.equal(isCashMethodName(name), false, name);
  assert.equal(isCashPaymentMethod({ name: 'Caja chica', isCash: true }), true);
  assert.equal(isCashPaymentMethod({ name: 'Efectivo', isCash: false }), false);
  assert.equal(isCashPaymentMethod({ name: 'Billetes', kind: 'CASH' }), true);
  const summary = summarizeCash(100, [entry(30, 'Efectivo MVP'), entry(50, 'Yape'), entry(40, 'Efectivo MVP', { type: 'EXPENSE', amountFromRegister: 15 })]);
  assert.equal(summary.expectedCash, 115);
  assert.equal(summary.methods[0].name, 'Efectivo');
});

test('the dashboard summary uses calendar periods and the register share of each expense', async () => {
  assert.deepEqual(summaryPeriodRange('daily', '2026-12-18'), { startDate: '2026-12-18', endDate: '2026-12-18' });
  assert.deepEqual(summaryPeriodRange('weekly', '2026-12-18'), { startDate: '2026-12-14', endDate: '2026-12-18' });
  assert.deepEqual(summaryPeriodRange('weekly', '2026-12-14'), { startDate: '2026-12-14', endDate: '2026-12-14' });
  assert.deepEqual(summaryPeriodRange('weekly', '2026-12-20'), { startDate: '2026-12-14', endDate: '2026-12-20' });
  assert.deepEqual(summaryPeriodRange('monthly', '2026-12-18'), { startDate: '2026-12-01', endDate: '2026-12-18' });
  const calls = [];
  const repository = { findAll: async (filter) => { calls.push(filter); return { data: [{ entries: [
    entry(118, 'Efectivo'), entry(50, 'Yape', { category: 'CAPITAL_CONTRIBUTION' }),
    entry(150, 'Efectivo', { type: 'EXPENSE' }), entry(40, 'Efectivo', { type: 'EXPENSE', amountFromRegister: 15, fundingNote: 'Caja chica' }),
    entry(500, 'Efectivo', { isDeleted: true }),
  ] }], total: 1 }; } };
  const result = await new GetDailySummaryUseCase(repository).execute('weekly', '2026-12-18');
  assert.deepEqual(calls[0], { startDate: '2026-12-14', endDate: '2026-12-18' });
  assert.deepEqual([result.totalIncome, result.totalExpense, result.externalExpense, result.capitalContributions, result.netCashFlow], [168, 165, 25, 50, 3]);
  assert.equal(result.netProfit, result.netCashFlow);
});

test('chart ranges cover whole Lima days for date-only filters', () => {
  const range = dashboardRange(new Date('2026-12-01'), new Date('2026-12-18'));
  assert.equal(range.start.getDate(), 1);
  assert.equal(range.end.getDate(), 18);
  assert.equal(range.query.startDate.toISOString(), '2026-12-01T05:00:00.000Z');
  assert.equal(range.query.endDate.toISOString(), '2026-12-19T04:59:59.999Z');
});

function apFixture(ap) {
  const state = { ap: { status: 'PENDING', paidAmount: 0, payments: [], installments: [], paymentScheduleType: 'SINGLE_DATE', ...ap } };
  const repository = {
    findById: async () => state.ap,
    addPayment: async (_id, payment) => { state.ap = { ...state.ap, payments: [...state.ap.payments, payment] }; },
    update: async (_id, data) => { state.ap = { ...state.ap, ...data }; return state.ap; },
  };
  return { state, useCase: new RegisterAPPaymentUseCase(repository) };
}

test('a USD debt keeps its pending balance in dollars while payments are recorded in soles', async () => {
  const { state, useCase } = apFixture({ currency: 'USD', totalAmount: 100, totalAmountPen: 370, pendingAmount: 100 });
  await useCase.execute('ap', { amount: 185, codigoTransferencia: 'OP-1' });
  assert.deepEqual([state.ap.paidAmount, state.ap.pendingAmount, state.ap.status], [185, 50, 'PARTIAL']);
  assert.equal(apPendingInCurrency(state.ap), 50);
  await assert.rejects(useCase.execute('ap', { amount: 186, codigoTransferencia: 'OP-2' }), /excede/);
  await useCase.execute('ap', { amount: 185, codigoTransferencia: 'OP-3' });
  assert.deepEqual([state.ap.paidAmount, state.ap.pendingAmount, state.ap.status], [370, 0, 'PAID']);

  const soles = apFixture({ currency: 'PEN', totalAmount: 80, pendingAmount: 80 });
  await soles.useCase.execute('ap', { amount: 30, codigoTransferencia: 'OP-4' });
  assert.deepEqual([soles.state.ap.paidAmount, soles.state.ap.pendingAmount, soles.state.ap.status], [30, 50, 'PARTIAL']);
});

test('older USD records that stored the soles remainder are read back in dollars', () => {
  const legacy = { currency: 'USD', status: 'PARTIAL', totalAmount: 100, totalAmountPen: 370, paidAmount: 185, pendingAmount: 185, payments: [{ amount: 185 }] };
  assert.equal(apPendingInCurrency(legacy), 50);
  assert.equal(apPendingInCurrency({ ...legacy, paidAmount: 0, pendingAmount: 100, payments: [] }), 100);
  assert.equal(apPendingInCurrency({ ...legacy, status: 'PAID' }), 0);
  assert.equal(apPendingInCurrency({ currency: 'PEN', status: 'PARTIAL', totalAmount: 80, paidAmount: 30, pendingAmount: 50, payments: [{}] }), 50);
});

test('a payment agreement totals legacy USD invoices in dollars', async () => {
  const aps = {
    a: { id: 'a', supplier: 'Proveedor', purchaseId: 'p1', currency: 'USD', status: 'PARTIAL', totalAmount: 100, totalAmountPen: 370, paidAmount: 185, pendingAmount: 185, payments: [{ amount: 185 }] },
    b: { id: 'b', supplier: 'Proveedor', purchaseId: 'p2', currency: 'USD', status: 'PENDING', totalAmount: 20, totalAmountPen: 74, paidAmount: 0, pendingAmount: 20, payments: [] },
  };
  let created;
  const useCase = new CreatePaymentAgreementUseCase(
    { create: async (data) => (created = { id: 'ag', ...data }) },
    { findById: async (id) => aps[id], update: async () => undefined, updateMany: async () => undefined },
  );
  await useCase.execute({ accountPayableIds: ['a', 'b'], paymentScheduleType: 'SINGLE_DATE', currency: 'USD', dueDate: '2027-01-15' });
  assert.equal(created.totalAmount, 70);
  assert.deepEqual(created.invoices.map((invoice) => invoice.amount), [50, 20]);
});

test('linked sale data is copied to the cash entry and voids need a real reason', async () => {
  const pushed = [];
  const register = { id: 'register', status: 'OPEN', revision: 0, openingBalance: 0, entries: [{ id: 'manual', type: 'EXPENSE', category: 'OTHER', amount: 5, description: 'Gasto', isDeleted: false, editHistory: [] }] };
  const repository = { findById: async () => register, addEntry: async (_id, value) => { pushed.push(value); return register; }, updateOpenEntry: async (...args) => { pushed.push(args); return register; } };
  const methods = { findById: async id => ({ id, name: 'Yape', isActive: true }) };
  await new AddEntryUseCase(repository, methods).execute('register', { type: 'INCOME', category: 'SALE', amount: 30, paymentMethodId: 'yape', description: 'Venta [Yape]', referenceId: 'sale', referenceType: 'Sale', voucherType: 'NONE', voucherSeries: 'NVMV', voucherNumber: '00000001' }, 'user', { clientName: ' Cliente de prueba ' });
  assert.deepEqual([pushed[0].clientName, pushed[0].voucherSeries, pushed[0].voucherNumber], ['Cliente de prueba', 'NVMV', '00000001']);
  await new AddEntryUseCase(repository, methods).execute('register', { type: 'INCOME', category: 'OTHER', amount: 3, paymentMethodId: 'yape', description: 'Manual' }, 'user');
  assert.equal(pushed[1].clientName, undefined);

  const billing = { hasSubmittedSale: async () => false };
  const remove = new DeleteEntryUseCase(repository, billing);
  for (const reason of ['', '    ', 'abc ']) await assert.rejects(remove.execute('register', 'manual', { reason }, 'user'), /mínimo 5/);
  await remove.execute('register', 'manual', { reason: '  Registro duplicado  ' }, 'user');
  assert.equal(pushed.at(-1)[2].deleteReason, 'Registro duplicado');
});

async function freePort() {
  const listener = net.createServer();
  await new Promise(resolve => listener.listen(0, '127.0.0.1', resolve));
  const port = listener.address().port;
  await new Promise(resolve => listener.close(resolve));
  return port;
}

test('the payables summary never adds dollars to soles', { timeout: 60000 }, async () => {
  const temporary = fs.mkdtempSync(path.join(os.tmpdir(), 'agromax-ap-summary-'));
  fs.mkdirSync(path.join(temporary, 'db'));
  const port = await freePort();
  const mongod = spawn(process.env.MONGOD_BIN || path.join(os.homedir(), '.cache/agromax-runtime/mongodb/bin/mongod'), ['--dbpath', path.join(temporary, 'db'), '--port', String(port), '--bind_ip', '127.0.0.1'], { stdio: 'ignore' });
  let connection;
  try {
    for (let attempt = 0; attempt < 100 && !connection; attempt++) {
      try { connection = await mongoose.createConnection(`mongodb://127.0.0.1:${port}/agromax_ap_summary`, { serverSelectionTimeoutMS: 200 }).asPromise(); }
      catch { await new Promise(resolve => setTimeout(resolve, 100)); }
    }
    assert.ok(connection, 'Disposable MongoDB must start');
    const { AccountPayableDocument, AccountPayableSchema } = require('../dist/infrastructure/database/mongodb/schemas/account-payable.schema');
    const { MongoAccountPayableRepository } = require('../dist/infrastructure/database/mongodb/repositories/mongo-account-payable.repository');
    const model = connection.model(AccountPayableDocument.name, AccountPayableSchema);
    const purchase = () => new mongoose.Types.ObjectId();
    const past = new Date(Date.now() - 10 * 86400000), future = new Date(Date.now() + 30 * 86400000);
    await model.insertMany([
      { purchase: purchase(), supplier: 'Soles', totalAmount: 80, paidAmount: 30, pendingAmount: 50, status: 'PARTIAL', paymentScheduleType: 'SINGLE_DATE', dueDate: future, currency: 'PEN', payments: [{ amount: 30, paymentDate: new Date(), codigoTransferencia: 'A' }] },
      { purchase: purchase(), supplier: 'Soles vencido', totalAmount: 40, paidAmount: 0, pendingAmount: 40, status: 'PENDING', paymentScheduleType: 'SINGLE_DATE', dueDate: past, currency: 'PEN' },
      // Older record: the soles remainder (185) was stored as pendingAmount of a USD debt.
      { purchase: purchase(), supplier: 'Dólares antiguo', totalAmount: 100, totalAmountPen: 370, paidAmount: 185, pendingAmount: 185, status: 'PARTIAL', paymentScheduleType: 'SINGLE_DATE', dueDate: past, currency: 'USD', payments: [{ amount: 185, paymentDate: new Date(), codigoTransferencia: 'B' }] },
      { purchase: purchase(), supplier: 'Dólares nuevo', totalAmount: 20, totalAmountPen: 74, paidAmount: 0, pendingAmount: 20, status: 'PENDING', paymentScheduleType: 'SINGLE_DATE', dueDate: future, currency: 'USD' },
      { purchase: purchase(), supplier: 'Pagado', totalAmount: 10, paidAmount: 10, pendingAmount: 0, status: 'PAID', paymentScheduleType: 'SINGLE_DATE', dueDate: past, currency: 'PEN' },
    ]);
    const summary = await new MongoAccountPayableRepository(model).getSummary();
    assert.deepEqual(summary.byCurrency, {
      PEN: { pending: 90, overdue: 40, count: 2, overdueCount: 1 },
      USD: { pending: 70, overdue: 50, count: 2, overdueCount: 1 },
    });
    assert.deepEqual([summary.totalPending, summary.totalOverdue, summary.count], [90, 40, 4]);
  } finally {
    await connection?.close();
    mongod.kill('SIGTERM');
    await new Promise(resolve => mongod.once('exit', resolve));
    fs.rmSync(temporary, { recursive: true, force: true });
  }
});
