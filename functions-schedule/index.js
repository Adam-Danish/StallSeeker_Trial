'use strict';

const {onSchedule} = require('firebase-functions/v2/scheduler');
const {initializeApp} = require('firebase-admin/app');
const {getFirestore} = require('firebase-admin/firestore');
const {getMessaging} = require('firebase-admin/messaging');
const {syncScheduledStalls} = require('./closure-core.cjs');

initializeApp();

// Automatically open/close stalls according to weeklyHours & temporaryClosures,
// respecting manual overrides and alerting vendors 5 minutes before transitions.
exports.closeStallsForScheduledBreaks = onSchedule(
    {schedule: 'every 1 minutes', timeZone: 'Asia/Kuala_Lumpur'},
    async () => {
      await syncScheduledStalls(getFirestore(), Date.now(), {
        messaging: getMessaging(),
      });
    });
