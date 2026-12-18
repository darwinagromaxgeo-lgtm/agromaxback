const { test } = require('node:test');
const assert = require('node:assert/strict');
require('reflect-metadata');
const { RegisterPurchaseUseCase } = require('../dist/application/use-cases/purchase/register-purchase.use-case');
const { GetPurchasesUseCase } = require('../dist/application/use-cases/purchase/get-purchases.use-case');

function registerUseCase() {
  const calls = { created: [], payables: [] };
  const purchaseRepository = { create: async data => { calls.created.push(data); return { id: 'p1', ...data }; } };
  const priceTierRepository = { findAll: async () => [] };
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
