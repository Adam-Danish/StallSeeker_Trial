'use strict';

const {test} = require('node:test');
const assert = require('node:assert/strict');
const {
  isActiveClosure,
  closeScheduledStalls,
  syncScheduledStalls,
} = require('./closure-core.cjs');

const timestamp = (millis) => ({toMillis: () => millis});
const closure = (start, end) => ({
  startAt: timestamp(start), endAt: timestamp(end),
});

// Malaysia time (UTC+8) helper: 2026-11-30 is Monday (weekday = 1).
const myTime = (hour, minute, day = 30) =>
  Date.UTC(2026, 10, day, hour, minute, 0, 0) - 8 * 60 * 60 * 1000;

function fakeDb(vendorDocs, userProfiles = {}) {
  const committed = [];
  const addedNotifications = [];
  return {
    committed,
    addedNotifications,
    collection(name) {
      if (name === 'vendors') {
        return {
          get: async () => ({docs: vendorDocs}),
          where(field, op, value) {
            assert.deepEqual([field, op, value], ['isOpen', '==', true]);
            return {get: async () => ({docs: vendorDocs})};
          },
        };
      }
      if (name === 'users') {
        return {
          doc(uid) {
            const profile = userProfiles[uid];
            return {
              get: async () => ({
                exists: Boolean(profile),
                data: () => profile,
              }),
              collection(sub) {
                assert.equal(sub, 'notifications');
                return {
                  add: async (record) => {
                    addedNotifications.push({uid, record});
                  },
                };
              },
            };
          },
        };
      }
      throw new Error(`Unexpected collection: ${name}`);
    },
    batch() {
      const writes = [];
      return {
        update(ref, data) { writes.push({ref, data}); },
        async commit() { committed.push(writes); },
      };
    },
  };
}

function fakeMessaging(sent) {
  return {
    sendEachForMulticast: async (payload) => {
      sent.push(payload);
      return {successCount: payload.tokens.length, failureCount: 0};
    },
  };
}

test('closure includes its start and excludes its end', () => {
  const ranges = [closure(1000, 2000)];
  assert.equal(isActiveClosure(ranges, 999), false);
  assert.equal(isActiveClosure(ranges, 1000), true);
  assert.equal(isActiveClosure(ranges, 1999), true);
  assert.equal(isActiveClosure(ranges, 2000), false);
  assert.equal(isActiveClosure([{startAt: 'bad'}], 1500), false);
});

test('scheduled job closes only stalls in an active break', async () => {
  const docs = [
    {id: 'active', ref: 'active', data: () => ({temporaryClosures: [closure(1000, 2000)]})},
    {id: 'future', ref: 'future', data: () => ({temporaryClosures: [closure(3000, 4000)]})},
    {id: 'missing', ref: 'missing', data: () => ({})},
  ];
  const db = fakeDb(docs);
  assert.equal(await closeScheduledStalls(db, 1500), 1);
  assert.deepEqual(db.committed, [[{
    ref: 'active',
    data: {isOpen: false, locationSharingActive: false},
  }]]);
});

test('scheduled job batches more than 400 closures safely', async () => {
  const docs = Array.from({length: 401}, (_, index) => ({
    id: `vendor-${index}`,
    ref: `vendor-${index}`,
    data: () => ({temporaryClosures: [closure(1000, 2000)]}),
  }));
  const db = fakeDb(docs);
  assert.equal(await closeScheduledStalls(db, 1500), 401);
  assert.deepEqual(db.committed.map((writes) => writes.length), [400, 1]);
});

test('syncScheduledStalls warns 5 minutes before open and deduplicates', async () => {
  const vendor = {
    stallName: 'Nasi Lemak',
    phoneNumber: '0123456789',
    latitude: 3.139,
    longitude: 101.6869,
    isOpen: false,
    weeklyHours: {'1': [{open: 8 * 60, close: 17 * 60}]},
  };
  const db = fakeDb(
    [{id: 'v1', ref: 'v1', data: () => vendor}],
    {v1: {fcmToken: 'tok-1'}},
  );
  const sent = [];
  const stats1 = await syncScheduledStalls(db, myTime(7, 55), {
    messaging: fakeMessaging(sent),
  });
  assert.deepEqual(stats1, {opened: 0, closed: 0, warned: 1});
  assert.equal(sent.length, 1);
  assert.equal(sent[0].data.type, 'stall_opening_soon');
  assert.equal(db.addedNotifications.length, 1);

  // Second run at 7:57 with saved key does not duplicate alert.
  vendor.lastScheduleNoticeKey = db.committed[0][0].data.lastScheduleNoticeKey;
  const stats2 = await syncScheduledStalls(db, myTime(7, 57), {
    messaging: fakeMessaging(sent),
  });
  assert.deepEqual(stats2, {opened: 0, closed: 0, warned: 0});
  assert.equal(sent.length, 1);
});

test('syncScheduledStalls auto-opens at 8am, warns at 4:55pm, auto-closes at 5pm', async () => {
  const vendor = {
    stallName: 'Satay Corner',
    phoneNumber: '0123456789',
    latitude: 3.139,
    longitude: 101.6869,
    isOpen: false,
    weeklyHours: {'1': [{open: 8 * 60, close: 17 * 60}]},
  };
  const db = fakeDb(
    [{id: 'v1', ref: 'v1', data: () => vendor}],
    {v1: {fcmToken: 'tok-1'}},
  );
  const sent = [];

  // 8:00 AM -> auto-open
  const openStats = await syncScheduledStalls(db, myTime(8, 0), {
    messaging: fakeMessaging(sent),
  });
  assert.deepEqual(openStats, {opened: 1, closed: 0, warned: 0});
  assert.equal(db.committed[0][0].data.isOpen, true);
  assert.equal(db.committed[0][0].data.locationSharingActive, false);
  assert.equal(sent[0].data.type, 'stall_auto_opened');

  // 4:55 PM -> closing soon warning
  vendor.isOpen = true;
  const warnStats = await syncScheduledStalls(db, myTime(16, 55), {
    messaging: fakeMessaging(sent),
  });
  assert.deepEqual(warnStats, {opened: 0, closed: 0, warned: 1});
  assert.equal(sent[1].data.type, 'stall_closing_soon');

  // 5:00 PM -> auto-close
  const closeStats = await syncScheduledStalls(db, myTime(17, 0), {
    messaging: fakeMessaging(sent),
  });
  assert.deepEqual(closeStats, {opened: 0, closed: 1, warned: 0});
  assert.equal(db.committed[2][0].data.isOpen, false);
  assert.equal(sent[2].data.type, 'stall_auto_closed');
});

test('syncScheduledStalls respects manual override until expiry', async () => {
  const vendor = {
    stallName: 'Mee Goreng',
    phoneNumber: '0123456789',
    latitude: 3.139,
    longitude: 101.6869,
    isOpen: false,
    weeklyHours: {'1': [{open: 8 * 60, close: 17 * 60}]},
    scheduleOverrideUntil: timestamp(myTime(17, 0)),
  };
  const db = fakeDb(
    [{id: 'v1', ref: 'v1', data: () => vendor}],
    {v1: {fcmToken: 'tok-1'}},
  );
  const sent = [];
  // Manually closed at 2pm during 8am-5pm -> stays closed.
  const stats = await syncScheduledStalls(db, myTime(14, 0), {
    messaging: fakeMessaging(sent),
  });
  assert.deepEqual(stats, {opened: 0, closed: 0, warned: 0});
  assert.equal(sent.length, 0);
});

test('syncScheduledStalls does not auto-open stalls missing valid location', async () => {
  const vendor = {
    stallName: 'No Location',
    phoneNumber: '0123456789',
    latitude: 0,
    longitude: 0,
    isOpen: false,
    weeklyHours: {'1': [{open: 8 * 60, close: 17 * 60}]},
  };
  const db = fakeDb([{id: 'v1', ref: 'v1', data: () => vendor}]);
  const stats = await syncScheduledStalls(db, myTime(8, 0));
  assert.deepEqual(stats, {opened: 0, closed: 0, warned: 0});
});
