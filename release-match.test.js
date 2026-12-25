'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { matchingReleases, matchingReleaseGroup, topGenre } = require('./desktop-library-api');

const credit = (...names) => names.map((name, i) => ({ name, joinphrase: i < names.length - 1 ? ' & ' : '', artist: { name } }));
const row = (title, artist, rest = {}) => ({ id: title + artist, title, 'artist-credit': credit(...[].concat(artist)), ...rest });

test('cover search refuses another album or another artist', () => {
  const rows = [row('Greatest Hits', 'Other Band', { status: 'Official' }), row('Greatest Hits II', 'Band', { status: 'Official' }),
    row('Greatest Hits', 'Band', { status: 'Bootleg', date: '1980' }), row('Greatest Hits (Deluxe Edition)', 'Band', { status: 'Official', date: '1999' }),
    row('Greatest Hits', 'Band', { status: 'Official', date: '1985' })];
  assert.deepEqual(matchingReleases(rows, 'Band', 'Greatest Hits').map((r) => r.date), ['1985', '1999', '1980']);
  assert.deepEqual(matchingReleases([row('Кино', 'Кино')], '米津玄師', '宇多田'), []);
  assert.deepEqual(matchingReleases(undefined, 'a', 'b'), []);
});

test('understands collaborations and compilations', () => {
  assert.equal(matchingReleases([row('Duo', ['A', 'B'])], 'A & B', 'Duo').length, 1);
  assert.equal(matchingReleases([row('Duo', ['A', 'B'])], 'A', 'Duo').length, 1);
  assert.equal(matchingReleases([row('Trilha', 'Various Artists')], 'Vários Artistas', 'Trilha').length, 1);
});

test('does not guess between two albums with the same name', () => {
  const album = (date, type = 'Album', secondary = []) => row('Band', 'Band', { 'first-release-date': date, 'primary-type': type, 'secondary-types': secondary });
  assert.equal(matchingReleaseGroup([album('1994'), album('2001')], 'Band', 'Band'), null);
  assert.equal(matchingReleaseGroup([album('1994'), album('1993', 'Single'), album('2009', 'Album', ['Compilation'])], 'Band', 'Band')['first-release-date'], '1994');
  assert.equal(matchingReleaseGroup([], 'Band', 'Band'), null);
});

test('formats the most voted genre', () => {
  assert.equal(topGenre([{ name: 'rock', count: 2 }, { name: 'progressive rock', count: 9 }]), 'Progressive Rock');
  assert.equal(topGenre([{ name: 'hip hop/r&b', count: 1 }]), 'Hip Hop/R&B');
  assert.equal(topGenre(undefined), '');
});
