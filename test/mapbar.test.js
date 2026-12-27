// The map bar's one line about a session (renderer/mapbar.js).
const test = require('node:test');
const assert = require('node:assert');
const { firstSentence, headline } = require('../renderer/mapbar.js');

test('firstSentence: the first sentence, without markdown marks', () => {
  assert.equal(firstSentence('Saatlik tahmin karta eklendi. Testler geçti.'), 'Saatlik tahmin karta eklendi.');
  assert.equal(firstSentence('## **Üç kırık bağlantı** düzeltildi! `cli.md` de öyle.'), 'Üç kırık bağlantı düzeltildi!');
  assert.equal(firstSentence('- `app.js` ve v0.10.2 notları güncellendi. Sonra'), 'app.js ve v0.10.2 notları güncellendi.');
  assert.equal(firstSentence('noktası olmayan cevap'), 'noktası olmayan cevap');
});

test('firstSentence: a few words are not enough, and a list number does not end it', () => {
  assert.equal(firstSentence('Bitti. Sepet testleri de geçiyor. Başka?'), 'Bitti. Sepet testleri de geçiyor.');
  assert.equal(firstSentence('Şunları yaptım, sırayla: 1. Testleri düzelttim. 2. Commit'), 'Şunları yaptım, sırayla: 1. Testleri düzelttim.');
  for (const v of ['', null, undefined, '   ', '***']) assert.equal(firstSentence(v), '');
});

test('headline: what it waits for, does now, or answered', () => {
  const tool = { name: 'Edit', brief: 'WeatherCard.tsx', ts: 100 };
  assert.equal(headline({ status: 'waiting', waitingFor: 'Bash: npm i', lastText: 'x' }), 'Bekliyor: Bash: npm i');
  assert.equal(headline({ status: 'waiting' }), 'Senden cevap bekliyor');
  assert.equal(headline({ status: 'busy', recentTools: [tool] }, 50), 'Düzenliyor: WeatherCard.tsx');
  assert.equal(headline({ status: 'busy', recentTools: [tool] }, 200), 'Düşünüyor…', 'a tool of the turn before');
  assert.equal(headline({ status: 'busy', recentTools: [] }), 'Düşünüyor…');
  assert.equal(headline({ status: 'busy', recentTools: [{ name: 'mcp__x', brief: '', ts: 1 }] }), 'mcp__x');
  assert.equal(headline({ status: 'idle', lastText: 'Okuma süresi eklendi. Bitti.' }), 'Okuma süresi eklendi.');
  assert.equal(headline({ status: 'sleeping', lastText: '' }), 'Henüz bir cevap yazmadı');
});
