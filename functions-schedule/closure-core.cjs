'use strict';

const MY_OFFSET_MS = 8 * 60 * 60 * 1000;
const LEAD_MS = 5 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

function isActiveClosure(closures, nowMs) {
  return Array.isArray(closures) && closures.some((closure) => {
    const start = closure?.startAt?.toMillis?.();
    const end = closure?.endAt?.toMillis?.();
    return Number.isFinite(start) && Number.isFinite(end) &&
        start <= nowMs && nowMs < end;
  });
}

function malaysiaDateParts(utcMs) {
  const local = new Date(utcMs + MY_OFFSET_MS);
  const utcDay = local.getUTCDay();
  return {
    year: local.getUTCFullYear(),
    month: local.getUTCMonth() + 1,
    day: local.getUTCDate(),
    weekday: utcDay === 0 ? 7 : utcDay,
  };
}

function malaysiaMidnightMs(year, month, day) {
  return Date.UTC(year, month - 1, day, 0, 0, 0, 0) - MY_OFFSET_MS;
}

function parseWeeklyHours(weeklyHours) {
  if (!weeklyHours || typeof weeklyHours !== 'object') return {};
  const result = {};
  for (let day = 1; day <= 7; day++) {
    const raw = weeklyHours[String(day)];
    if (!Array.isArray(raw)) continue;
    const valid = raw.filter((item) =>
      item &&
      Number.isInteger(item.open) &&
      Number.isInteger(item.close) &&
      item.open >= 0 &&
      item.open < 1440 &&
      item.close >= 0 &&
      item.close < 1440 &&
      item.open !== item.close,
    );
    if (valid.length > 0) result[day] = valid;
  }
  return result;
}

function hasWeeklyHours(hours) {
  return Object.keys(hours).length > 0;
}

function scheduleIntervalsAround(hours, nowMs) {
  const {year, month, day} = malaysiaDateParts(nowMs);
  const todayMidnight = malaysiaMidnightMs(year, month, day);
  const intervals = [];
  for (let offset = -1; offset <= 1; offset++) {
    const midnightMs = todayMidnight + offset * DAY_MS;
    const {weekday} = malaysiaDateParts(midnightMs);
    for (const item of hours[weekday] || []) {
      const startMs = midnightMs + item.open * 60000;
      const closeMinutes = item.close + (item.close < item.open ? 1440 : 0);
      const endMs = midnightMs + closeMinutes * 60000;
      intervals.push({
        startMs,
        endMs,
        openMinute: item.open,
        closeMinute: item.close,
      });
    }
  }
  return intervals;
}

function formatStallTime(minutes) {
  const hour = Math.floor(minutes / 60);
  const minute = minutes % 60;
  const period = hour < 12 ? 'AM' : 'PM';
  const displayHour = hour % 12 === 0 ? 12 : hour % 12;
  return `${displayHour}:${String(minute).padStart(2, '0')} ${period}`;
}

function canAutoOpenVendor(vendor) {
  if (!vendor || vendor.listingStatus === 'suspended') return false;
  if (typeof vendor.stallName !== 'string' || !vendor.stallName.trim()) {
    return false;
  }
  if (typeof vendor.phoneNumber !== 'string' || !vendor.phoneNumber.trim()) {
    return false;
  }
  const lat = Number(vendor.latitude);
  const lng = Number(vendor.longitude);
  return Number.isFinite(lat) &&
      Number.isFinite(lng) &&
      Math.abs(lat) <= 90 &&
      Math.abs(lng) <= 180 &&
      !(lat === 0 && lng === 0);
}

function hasActiveOverride(vendor, nowMs) {
  const overrideMs = vendor?.scheduleOverrideUntil?.toMillis?.();
  return Number.isFinite(overrideMs) && nowMs < overrideMs;
}

function notificationTokens(profile) {
  if (!profile || profile.notificationsEnabled === false) return [];
  return [...new Set([
    profile.fcmToken,
    ...(Array.isArray(profile.fcmTokens) ? profile.fcmTokens.slice(-20) : []),
  ].filter((token) => typeof token === 'string' && token.trim()))];
}

async function notifyVendor(db, messaging, event) {
  const {vendorId, title, body, type, nowMs} = event;
  const userRef = db.collection('users').doc(vendorId);
  try {
    const userDoc = await userRef.get();
    if (!userDoc.exists) return;
    if (typeof userRef.collection === 'function') {
      await userRef.collection('notifications').add({
        vendorId,
        title,
        body,
        type,
        isRead: false,
        createdAt: new Date(nowMs),
      });
    }
    const tokens = notificationTokens(userDoc.data());
    if (messaging && tokens.length > 0) {
      await messaging.sendEachForMulticast({
        tokens,
        notification: {title, body},
        data: {vendorId, type},
      });
    }
  } catch (err) {
    console.error(`Failed to notify vendor ${vendorId} (${type}):`, err);
  }
}

async function closeScheduledStalls(db, nowMs) {
  const openVendors = await db.collection('vendors')
      .where('isOpen', '==', true).get();
  let batch = db.batch();
  let pending = 0;
  let closed = 0;
  for (const doc of openVendors.docs) {
    if (!isActiveClosure(doc.data().temporaryClosures, nowMs)) continue;
    batch.update(doc.ref, {isOpen: false, locationSharingActive: false});
    pending++;
    closed++;
    if (pending === 400) {
      await batch.commit();
      batch = db.batch();
      pending = 0;
    }
  }
  if (pending > 0) await batch.commit();
  return closed;
}

async function syncScheduledStalls(db, nowMs, options = {}) {
  const {messaging = null} = options;
  const snapshot = await db.collection('vendors').get();
  let batch = db.batch();
  let pending = 0;
  const stats = {opened: 0, closed: 0, warned: 0};
  const notifications = [];

  async function queueUpdate(ref, data) {
    batch.update(ref, data);
    pending++;
    if (pending === 400) {
      await batch.commit();
      batch = db.batch();
      pending = 0;
    }
  }

  for (const doc of snapshot.docs) {
    const vendor = doc.data() || {};
    const vendorId = doc.id;
    const stallName = typeof vendor.stallName === 'string' && vendor.stallName.trim()
      ? vendor.stallName.trim()
      : 'Your stall';
    const isOpen = vendor.isOpen === true;
    const closures = vendor.temporaryClosures;
    const inBreak = isActiveClosure(closures, nowMs);
    const hours = parseWeeklyHours(vendor.weeklyHours);
    const hasHours = hasWeeklyHours(hours);
    const intervals = hasHours ? scheduleIntervalsAround(hours, nowMs) : [];
    const activeInterval = intervals.find(
      (item) => item.startMs <= nowMs && nowMs < item.endMs,
    );
    const overrideActive = hasActiveOverride(vendor, nowMs);

    if (isOpen) {
      if (inBreak) {
        await queueUpdate(doc.ref, {isOpen: false, locationSharingActive: false});
        stats.closed++;
        notifications.push({
          vendorId,
          title: 'Stall closed automatically',
          body: `${stallName} has closed for your scheduled break.`,
          type: 'stall_auto_closed',
          nowMs,
        });
        continue;
      }
      if (hasHours && !activeInterval && !overrideActive) {
        await queueUpdate(doc.ref, {isOpen: false, locationSharingActive: false});
        stats.closed++;
        notifications.push({
          vendorId,
          title: 'Stall closed automatically',
          body: `${stallName} has closed based on your opening hours.`,
          type: 'stall_auto_closed',
          nowMs,
        });
        continue;
      }
      if (activeInterval && !overrideActive &&
          activeInterval.endMs - LEAD_MS <= nowMs &&
          nowMs < activeInterval.endMs) {
        const key = `close_warn:${activeInterval.endMs}`;
        if (vendor.lastScheduleNoticeKey !== key) {
          await queueUpdate(doc.ref, {lastScheduleNoticeKey: key});
          stats.warned++;
          notifications.push({
            vendorId,
            title: 'Stall closing soon',
            body: `${stallName} will automatically close at ${formatStallTime(activeInterval.closeMinute)}.`,
            type: 'stall_closing_soon',
            nowMs,
          });
        }
      }
      continue;
    }

    // Currently closed: check auto-open or 5-minute pre-open alert.
    if (!hasHours || inBreak || overrideActive || !canAutoOpenVendor(vendor)) {
      continue;
    }

    if (activeInterval) {
      await queueUpdate(doc.ref, {
        isOpen: true,
        locationSharingActive: false,
        lastScheduleNoticeKey: `opened:${activeInterval.startMs}`,
      });
      stats.opened++;
      notifications.push({
        vendorId,
        title: 'Stall opened automatically',
        body: `${stallName} is now open based on your opening hours.`,
        type: 'stall_auto_opened',
        nowMs,
      });
      continue;
    }

    const upcoming = intervals.find(
      (item) =>
        item.startMs - LEAD_MS <= nowMs &&
        nowMs < item.startMs &&
        !isActiveClosure(closures, item.startMs),
    );
    if (upcoming) {
      const key = `open_warn:${upcoming.startMs}`;
      if (vendor.lastScheduleNoticeKey !== key) {
        await queueUpdate(doc.ref, {lastScheduleNoticeKey: key});
        stats.warned++;
        notifications.push({
          vendorId,
          title: 'Stall opening soon',
          body: `${stallName} will automatically open at ${formatStallTime(upcoming.openMinute)}.`,
          type: 'stall_opening_soon',
          nowMs,
        });
      }
    }
  }

  if (pending > 0) await batch.commit();
  await Promise.all(
    notifications.map((event) => notifyVendor(db, messaging, event)),
  );
  return stats;
}

module.exports = {
  isActiveClosure,
  closeScheduledStalls,
  syncScheduledStalls,
  parseWeeklyHours,
  scheduleIntervalsAround,
  canAutoOpenVendor,
  hasActiveOverride,
  formatStallTime,
};
