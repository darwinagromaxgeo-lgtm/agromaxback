const test = require('node:test');
const assert = require('node:assert/strict');
const { AppAppearanceUseCase, contrastWithWhite } = require('../dist/application/use-cases/app-settings/app-appearance.use-case');

function repo() {
  let brandColor = null;
  return { getAppearance: async () => ({ brandColor }), setBrandColor: async (c) => { brandColor = c; return { brandColor }; } };
}

test('the default green and dark colors are readable with white text', () => {
  assert.ok(contrastWithWhite('#08883d') >= 4.5);
  assert.ok(contrastWithWhite('#1d4ed8') >= 4.5);
  assert.ok(contrastWithWhite('#facc15') < 4.5);
});

test('a brand color is saved in lowercase and can be reset', async () => {
  const useCase = new AppAppearanceUseCase(repo());
  assert.deepEqual(await useCase.setBrandColor('#1D4ED8'), { brandColor: '#1d4ed8' });
  assert.deepEqual(await useCase.get(), { brandColor: '#1d4ed8' });
  assert.deepEqual(await useCase.setBrandColor(null), { brandColor: null });
});

test('a color too light for white text is rejected', async () => {
  const useCase = new AppAppearanceUseCase(repo());
  await assert.rejects(useCase.setBrandColor('#fde047'), /muy claro/);
});
