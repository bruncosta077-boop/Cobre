const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const read = (name) => fs.readFileSync(path.join(__dirname, name), 'utf8');

test('capas da tela usam miniatura e a tela cheia usa a original', () => {
  const source = read('renderer.js');
  const start = source.indexOf('const sizedCover'), end = source.indexOf('const bg = ', start);
  assert.ok(start > 0 && end > start);
  const make = new Function('devicePixelRatio', source.slice(start, end) + 'return { sizedCover, fullCover };');
  const { sizedCover, fullCover } = make(1), dense = make(2).sizedCover;
  const cover = 'cobre://app/media/abc';
  assert.equal(sizedCover(cover, { clientWidth: 160 }), cover + '?s=192');
  assert.equal(dense(cover, { clientWidth: 160 }), cover + '?s=384');
  assert.equal(sizedCover(cover + '?v=2', { clientWidth: 300 }), cover + '?v=2&s=384');
  assert.equal(sizedCover(cover, { clientWidth: 1200 }), cover);
  assert.equal(sizedCover('data:image/jpeg;base64,AA', { clientWidth: 160 }), 'data:image/jpeg;base64,AA');
  assert.equal(fullCover('url("' + cover + '?v=2&s=384")'), 'url("' + cover + '?v=2")');
  assert.equal(fullCover('url("' + cover + '?s=192")'), 'url("' + cover + '")');
});

test('os tamanhos pedidos pela tela são os mesmos aceitos pelo processo principal', () => {
  const screen = read('renderer.js').match(/const size = \[([\d, ]+)\]\.find/)[1];
  const main = read('main.js').match(/COVER_SIZES = \[([\d, ]+)\]/)[1];
  assert.equal(screen, main);
});

test('a animação consulta a janela, porque document.hidden não muda na bandeja', () => {
  for (const name of ['renderer.js', 'features.js']) {
    const uses = read(name).split('\n').filter((line) => line.includes('document.hidden') && !line.includes('const unseen'));
    assert.deepEqual(uses, [], name);
  }
  assert.match(read('main.js'), /for \(const name of \['show', 'hide', 'minimize', 'restore'\]\)/);
});
