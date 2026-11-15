'use strict';

const RED_FLAG_PATTERNS = [
  /short(ness)? of breath/i,
  /cannot breathe/i,
  /chest (pain|tightness)/i,
  /faint(ed|ing)?/i,
  /unconscious/i,
  /severe bleeding/i,
  /getting worse/i,
  /worsen(ing|ed)?/i,
];

function classifyPatientUpdate(message) {
  const text = String(message || '').trim();
  if (RED_FLAG_PATTERNS.some((pattern) => pattern.test(text))) {
    return { classification: 'red_flag', red_flag: true, next_status: 'needs_review' };
  }
  if (/\b(done|attended|completed|collected|received|yes|okay|ok)\b/i.test(text)) {
    return { classification: 'acknowledgement', red_flag: false, next_status: 'waiting_provider' };
  }
  if (/\b(missed|cannot attend|can't attend|did not go|unable to attend)\b/i.test(text)) {
    return { classification: 'missed', red_flag: false, next_status: 'needs_review' };
  }
  if (/\?|\b(what|when|where|how|can i|should i|need help|help with)\b/i.test(text)) {
    return { classification: 'question', red_flag: false, next_status: 'needs_review' };
  }
  return { classification: 'unknown', red_flag: false, next_status: 'waiting_provider' };
}

function canSendReminder(obligation) {
  if (!obligation) return { ok: false, reason: 'obligation_not_found' };
  if (!obligation.reminder_message) return { ok: false, reason: 'no_reminder_message' };
  if (obligation.reminder_status === 'sent' || obligation.reminder_status === 'delivered') {
    return { ok: true, already_sent: true };
  }
  if (obligation.reminder_status !== 'approved' || !obligation.reminder_approved_by) {
    return { ok: false, reason: 'clinician_approval_required' };
  }
  return { ok: true };
}

module.exports = { classifyPatientUpdate, canSendReminder };
