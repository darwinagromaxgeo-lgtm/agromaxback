const { test } = require('node:test');
const assert = require('node:assert/strict');
require('reflect-metadata');
const { RegisterPurchaseUseCase } = require('../dist/application/use-cases/purchase/register-purchase.use-case');
const { EditPurchaseItemsUseCase } = require('../dist/application/use-cases/purchase/edit-purchase-items.use-case');
const { GetPurchasesUseCase } = require('../dist/application/use-cases/purchase/get-purchases.use-case');

function registerUseCase(tiers = []) {
  const calls = { created: [], payables: [] };
  const purchaseRepository = { create: async data => { calls.created.push(data); return { id: 'p1', ...data }; } };
  const priceTierRepository = { findAll: async () => tiers };
  const productRepository = { findById: async () => null, update: async () => null };
  const createAccountPayable = { execute: async data => { calls.payables.push(data); return data; } };
  const noop = { execute: async () => undefined };
  const useCase = new RegisterPurchaseUseCase(
    purchaseRepository, {}, productRepository, priceTierRepository, noop, createAccountPayable, noop, { findAll: async () => [] },
  );
  return { useCase, calls };
}

const base = {
  companyId: 'c1', supplier: 'Proveedor', paymentType: 'CREDITO', paymentScheduleType: 'INSTALLMENTS',
  totalCost: 100, items: [{ productId: 'prod1', quantity: 10, unitCost: 10 }],
};

test('rejects credit purchases whose installments do not add up to the total', async () => {
  const { useCase, calls } = registerUseCase();
  await assert.rejects(
    useCase.execute({ ...base, installments: [{ amount: 40, dueDate: '2027-01-01' }, { amount: 40, dueDate: '2027-02-01' }] }),
    /suma de las cuotas \(80\.00\) debe ser igual al total de la compra \(100\.00\)/,
  );
  await assert.rejects(useCase.execute({ ...base, installments: [] }), /al menos una cuota/);
  assert.equal(calls.created.length, 0, 'nothing must be written when the schedule is invalid');
});

test('accepts installments that match the total (PEN and USD)', async () => {
  const { useCase, calls } = registerUseCase();
  await useCase.execute({ ...base, installments: [{ amount: 33.33, dueDate: '2027-01-01' }, { amount: 33.33, dueDate: '2027-02-01' }, { amount: 33.34, dueDate: '2027-03-01' }] });
  await useCase.execute({
    ...base, totalCost: undefined, totalCostUsd: 50, exchangeRate: 3.5,
    installments: [{ amount: 25, dueDate: '2027-01-01' }, { amount: 25, dueDate: '2027-02-01' }],
  });
  assert.equal(calls.created.length, 2);
  assert.equal(calls.payables.length, 2);
  assert.equal(calls.payables[1].currency, 'USD');
});

test('single-date credit and cash purchases are not affected by the installment check', async () => {
  const { useCase, calls } = registerUseCase();
  await useCase.execute({ ...base, paymentScheduleType: 'SINGLE_DATE', dueDate: '2027-01-01' });
  await useCase.execute({ ...base, paymentType: 'CONTADO', paymentScheduleType: undefined });
  assert.equal(calls.created.length, 2);
});

test('a changed price tier order cannot save a purchase with prices assigned to the wrong tier', async () => {
  const { useCase, calls } = registerUseCase([{ id: 'retail', priority: 1 }, { id: 'wholesale', priority: 2 }]);
  const input = { ...base, paymentType: 'CONTADO', paymentScheduleType: undefined };
  await assert.rejects(useCase.execute({ ...input, priceTierIds: ['wholesale', 'retail'] }), /rangos de precio cambiaron/);
  assert.equal(calls.created.length, 0);
  await useCase.execute({ ...input, priceTierIds: ['retail', 'wholesale'] });
  assert.equal(calls.created.length, 1);
});

test('editing a purchase after deactivating a tier only updates explicitly changed catalog prices', async () => {
  const purchase = {
    companyId: 'c1', receptionStatus: 'PENDING',
    items: [{ productId: 'prod1', quantity: 1, unitCost: 10, precioVenta: 15, precioMinorista: 13 }],
  };
  const product = {
    id: 'prod1',
    prices: [
      { priceTierId: 'retail', companyId: 'c1', price: 15 },
      { priceTierId: 'wholesale', companyId: 'c1', price: 13 },
    ],
  };
  const changes = [];
  const useCase = new EditPurchaseItemsUseCase(
    { findById: async () => purchase, updateItem: async () => undefined }, {},
    { findById: async () => product, update: async (_id, data) => changes.push(data) },
    {}, { findAll: async () => [{ id: 'wholesale', priority: 2 }] }, {}, {}, {},
  );
  await useCase.execute('p1', { priceTierIds: ['wholesale'], edits: [{ productId: 'prod1', quantity: 2 }] });
  assert.equal(changes.length, 0);
  await useCase.execute('p1', { priceTierIds: ['wholesale'], edits: [{ productId: 'prod1', precioVenta: 14 }] });
  assert.deepEqual(changes[0].prices, [product.prices[0], { ...product.prices[1], price: 14 }]);
});

test('purchase list date filter compares date-only issue dates by calendar day', async () => {
  let received;
  const useCase = new GetPurchasesUseCase({ findAll: async filter => { received = filter; return { data: [], total: 0 }; } });
  await useCase.execute({ startDate: '2026-12-18', endDate: '2026-12-18', page: 1, limit: 20 });
  // issueDate is stored as UTC midnight for the chosen day: it must fall inside the issue range
  const issueDate = new Date('2026-12-18');
  assert.ok(received.issueStartDate <= issueDate && issueDate <= received.issueEndDate);
  // reception timestamps keep the Lima-day bounds
  assert.equal(received.startDate.toISOString(), '2026-12-18T05:00:00.000Z');
  assert.equal(received.endDate.toISOString(), '2026-12-19T04:59:59.999Z');
});
