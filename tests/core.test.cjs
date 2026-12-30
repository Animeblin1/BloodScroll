const { test } = require('node:test');
const assert = require('node:assert/strict');
global.window = {};
require('../web/core.js');
const {feed_request, feed_next, feed_after, feed_card, feed_access} = window.feed;
test('only explicit refresh sets refresh, paging never does', () => {
  assert.equal(feed_request(1,0,1,1,0), 5);
  assert.equal(feed_request(1,0,0,1,0), 1);
  assert.equal(feed_request(0,0,1,0,1), 6);
  assert.equal(feed_request(0,0,0,0,1), 2);
  assert.equal(feed_request(1,1,1,0,0), 3);
  assert.equal(feed_request(0,1,1,0,0), 4);
});
test('stop paging on repeated position, do not stop at a short page', () => {
  assert.equal(feed_next(2,1,0,0),0);
  assert.equal(feed_next(2,2,1,1),1);
  assert.equal(feed_next(1,3,0,1),2);
  assert.equal(feed_next(3,0,0,1),0);
  // Recommended search is one-shot: never auto-repeat the identical query.
  assert.equal(feed_next(3,5,5,1),0);
  assert.equal(feed_next(6,3,0,0),0);
  assert.equal(feed_next(6,3,2,1),1);
});
test('album identity includes channel; repeated and hidden messages are ignored', () => {
  const album = 9223372036854775807n;
  assert.equal(feed_card(1n,album,1n,album,0,0),2);
  assert.equal(feed_card(2n,album,1n,album,0,0),1);
  assert.equal(feed_card(1n,0n,1n,0n,0,0),1);
  assert.equal(feed_card(1n,album,1n,album,1,0),0);
  assert.equal(feed_card(1n,album,1n,album,0,1),0);
  assert.equal(feed_after(3,-1n,3n,3,-1n,4n),0);
  assert.equal(feed_after(4,-1n,3n,3,-1n,4n),1);
  // Same date, different channels: the chat id breaks the tie.
  assert.equal(feed_after(3,-2n,9n,3,-1n,1n),0);
  assert.equal(feed_after(3,-1n,1n,3,-2n,9n),1);
});
test('server feature flags', () => {
  assert.equal(feed_access(0,0,1),0);
  assert.equal(feed_access(1,1,0),2);
  assert.equal(feed_access(1,1,1),1);
});
