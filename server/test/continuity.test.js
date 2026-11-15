'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { classifyPatientUpdate, canSendReminder } = require('../src/models/continuity');

test('patient-reported breathing deterioration is escalated', () => {
  assert.deepEqual(classifyPatientUpdate('I am still short of breath and getting worse'), {
    classification: 'red_flag', red_flag: true, next_status: 'needs_review',
  });
});

test('patient acknowledgement waits for provider evidence review', () => {
  assert.deepEqual(classifyPatientUpdate('Done, I attended the appointment'), {
    classification: 'acknowledgement', red_flag: false, next_status: 'waiting_provider',
  });
});

test('a patient asking for help is routed to clinical review', () => {
  assert.deepEqual(classifyPatientUpdate('I need help with this follow-up.'), {
    classification: 'question', red_flag: false, next_status: 'needs_review',
  });
});

test('reminder gate holds without named approval', () => {
  assert.equal(canSendReminder({ reminder_message: 'Draft', reminder_status: 'draft' }).reason, 'clinician_approval_required');
});

test('reminder gate opens after named approval and is idempotent', () => {
  assert.deepEqual(canSendReminder({ reminder_message: 'Approved', reminder_status: 'approved', reminder_approved_by: 'user' }), { ok: true });
  assert.deepEqual(canSendReminder({ reminder_message: 'Approved', reminder_status: 'sent', reminder_approved_by: 'user' }), { ok: true, already_sent: true });
});
