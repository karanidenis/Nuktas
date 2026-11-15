'use strict';

const crypto = require('crypto');
const express = require('express');
const db = require('../db');
const { authenticate, authorizeClinic } = require('../middleware/auth');
const { asyncHandler } = require('../utils/asyncHandler');
const triage = require('../models/triage');
const { classifyPatientUpdate, canSendReminder } = require('../models/continuity');
const sms = require('../services/sms');

const router = express.Router();

const CLINICAL_ROLES = new Set(['doctor', 'admin']);
const FOLLOWUP_TOKEN_TTL_HOURS = Math.max(1, Number(process.env.FOLLOWUP_TOKEN_TTL_HOURS) || 72);

function requireClinician(req, res, next) {
  if (!CLINICAL_ROLES.has(req.user.role)) return res.status(403).json({ error: 'Clinician or admin role required' });
  next();
}

async function obligationInClinic(id, clinicId) {
  const { rows } = await db.query(
    `SELECT o.*, p.name AS patient_name, p.phone_number AS patient_phone,
            p.preferred_language, p.consent_given, p.consent_timestamp, p.consent_revoked,
            cp.summary AS plan_summary, cp.status AS plan_status
       FROM care_obligations o
       JOIN continuity_plans cp ON cp.id=o.plan_id
       JOIN patients p ON p.id=o.patient_id
      WHERE o.id=$1 AND o.clinic_id=$2`,
    [id, clinicId]
  );
  return rows[0] || null;
}

function boardState(row) {
  if (row.status === 'completed') return 'completed';
  if (row.status === 'needs_review') return 'needs_review';
  if (row.due_at && new Date(row.due_at).getTime() < Date.now()) return 'overdue';
  if (row.status === 'waiting_patient') return 'waiting_patient';
  if (row.status === 'waiting_provider') return 'waiting_provider';
  return 'scheduled';
}

function hashToken(token) {
  return crypto.createHash('sha256').update(token).digest('hex');
}

function patientLinkBase(req) {
  return String(process.env.PATIENT_LINK_BASE_URL || process.env.CLIENT_URL || `${req.protocol}://${req.get('host')}`).replace(/\/$/, '');
}

async function issuePatientLink(req, obligation) {
  const token = crypto.randomBytes(32).toString('base64url');
  const tokenHash = hashToken(token);
  await db.query(
    `UPDATE patient_followup_tokens SET revoked_at=NOW()
      WHERE obligation_id=$1 AND consumed_at IS NULL AND revoked_at IS NULL`,
    [obligation.id]
  );
  const { rows } = await db.query(
    `INSERT INTO patient_followup_tokens
       (obligation_id,clinic_id,patient_id,token_hash,expires_at,issued_by,issued_by_name)
     VALUES ($1,$2,$3,$4,NOW()+($5 || ' hours')::interval,$6,$7)
     RETURNING id, expires_at`,
    [obligation.id, obligation.clinic_id, obligation.patient_id, tokenHash, FOLLOWUP_TOKEN_TTL_HOURS, req.user.id, req.user.name]
  );
  return { id: rows[0].id, url: `${patientLinkBase(req)}/follow-up/${token}`, expires_at: rows[0].expires_at };
}

async function publicFollowup(token) {
  const { rows } = await db.query(
    `SELECT t.id AS token_id, t.expires_at, t.consumed_at, t.revoked_at,
            o.id AS obligation_id, o.clinic_id, o.patient_id, o.title, o.instructions,
            o.due_at, o.status, o.priority, cp.summary AS plan_summary,
            p.name AS patient_name, c.name AS clinic_name
       FROM patient_followup_tokens t
       JOIN care_obligations o ON o.id=t.obligation_id
       JOIN continuity_plans cp ON cp.id=o.plan_id
       JOIN patients p ON p.id=t.patient_id
       JOIN clinics c ON c.id=t.clinic_id
      WHERE t.token_hash=$1`,
    [hashToken(token)]
  );
  return rows[0] || null;
}

// Patient-facing endpoints intentionally do not require a staff session. The
// random token is the narrow, expiring capability and is stored only as a hash.
router.get('/public/follow-up/:token', asyncHandler(async (req, res) => {
  const followup = await publicFollowup(req.params.token);
  if (!followup || followup.revoked_at) return res.status(404).json({ error: 'This follow-up link is not available.' });
  if (new Date(followup.expires_at).getTime() <= Date.now()) return res.status(410).json({ error: 'This follow-up link has expired. Please contact the clinic.' });
  res.json({
    followup: {
      clinic_name: followup.clinic_name,
      patient_name: String(followup.patient_name || 'Patient').trim().split(/\s+/)[0],
      title: followup.title,
      instructions: followup.instructions,
      plan_summary: followup.plan_summary,
      due_at: followup.due_at,
      priority: followup.priority,
      responded: Boolean(followup.consumed_at),
    },
  });
}));

router.post('/public/follow-up/:token/respond', asyncHandler(async (req, res) => {
  const choices = {
    completed: 'Done, I completed this follow-up.',
    missed: 'I missed this follow-up.',
    needs_help: 'I need help with this follow-up.',
    worsening: 'My symptoms are worsening and I need help.',
  };
  const choice = String(req.body.choice || '');
  if (!choices[choice]) return res.status(400).json({ error: 'Choose one of the available responses.' });
  const detail = String(req.body.detail || '').trim().slice(0, 500);
  const client = await db.getClient();
  try {
    await client.query('BEGIN');
    const tokenResult = await client.query(
      `SELECT * FROM patient_followup_tokens WHERE token_hash=$1 FOR UPDATE`,
      [hashToken(req.params.token)]
    );
    const access = tokenResult.rows[0];
    if (!access || access.revoked_at) { await client.query('ROLLBACK'); return res.status(404).json({ error: 'This follow-up link is not available.' }); }
    if (access.consumed_at) { await client.query('ROLLBACK'); return res.status(409).json({ error: 'A response has already been recorded from this link.' }); }
    if (new Date(access.expires_at).getTime() <= Date.now()) { await client.query('ROLLBACK'); return res.status(410).json({ error: 'This follow-up link has expired. Please contact the clinic.' }); }
    const obligationResult = await client.query(`SELECT * FROM care_obligations WHERE id=$1`, [access.obligation_id]);
    const obligation = obligationResult.rows[0];
    if (!obligation || ['completed', 'cancelled'].includes(obligation.status)) { await client.query('ROLLBACK'); return res.status(409).json({ error: 'This follow-up is already closed.' }); }
    const message = detail ? `${choices[choice]} ${detail}` : choices[choice];
    const classification = classifyPatientUpdate(message);
    const update = (await client.query(
      `INSERT INTO patient_updates
         (obligation_id,clinic_id,patient_id,channel,message,classification,red_flag,evidence,recorded_by_name)
       VALUES ($1,$2,$3,'patient_portal',$4,$5,$6,$7,'Patient via secure link') RETURNING *`,
      [obligation.id, obligation.clinic_id, obligation.patient_id, message, classification.classification, classification.red_flag,
       { source: 'secure_patient_link', response_choice: choice }]
    )).rows[0];
    await client.query(
      `UPDATE care_obligations SET status=$2,
         reminder_status=CASE WHEN reminder_status IN ('sent','delivered') THEN 'acknowledged' ELSE reminder_status END,
         updated_at=NOW() WHERE id=$1`,
      [obligation.id, classification.next_status]
    );
    await client.query(`UPDATE patient_followup_tokens SET consumed_at=NOW() WHERE id=$1`, [access.id]);
    await client.query('COMMIT');
    await triage.writeAudit({ clinicId: obligation.clinic_id, actorType: 'patient', actorName: 'Patient via secure link', action: classification.red_flag ? 'patient_update_escalated' : 'record_patient_update', subjectType: 'care_obligation', subjectId: obligation.id, payload: { classification: classification.classification, red_flag: classification.red_flag, channel: 'patient_portal' } });
    await db.query('SELECT pg_notify($1,$2)', ['nuktas_events', JSON.stringify({ type: classification.red_flag ? 'continuity_escalation' : 'continuity_update', clinic_id: obligation.clinic_id, obligation_id: obligation.id, patient_id: obligation.patient_id })]);
    res.status(201).json({ ok: true, update: { id: update.id, classification: update.classification, red_flag: update.red_flag }, needs_clinical_review: classification.red_flag });
  } catch (error) { try { await client.query('ROLLBACK'); } catch { /* ignore */ } throw error; } finally { client.release(); }
}));

router.get('/clinics/:clinic_id/continuity/board', authenticate, authorizeClinic, asyncHandler(async (req, res) => {
  const { rows } = await db.query(
    `SELECT o.*, cp.summary AS plan_summary, cp.status AS plan_status,
            p.name AS patient_name, p.phone_number AS patient_phone, p.preferred_language,
            p.consent_given, p.consent_timestamp, p.consent_revoked,
            COALESCE((SELECT jsonb_agg(u ORDER BY u.inserted_at DESC) FROM
              (SELECT id, channel, message, classification, red_flag, evidence, recorded_by_name, inserted_at
                 FROM patient_updates WHERE obligation_id=o.id ORDER BY inserted_at DESC LIMIT 5) u), '[]'::jsonb) AS patient_updates,
            COALESCE((SELECT jsonb_agg(d ORDER BY d.inserted_at DESC) FROM
              (SELECT id, channel, destination, status, external_id, simulated, error, inserted_at FROM reminder_deliveries
                WHERE obligation_id=o.id ORDER BY inserted_at DESC LIMIT 3) d), '[]'::jsonb) AS deliveries
       FROM care_obligations o
       JOIN continuity_plans cp ON cp.id=o.plan_id
       JOIN patients p ON p.id=o.patient_id
      WHERE o.clinic_id=$1 AND o.status <> 'cancelled' AND cp.status <> 'cancelled'
      ORDER BY CASE o.status WHEN 'needs_review' THEN 0 WHEN 'waiting_provider' THEN 1 WHEN 'waiting_patient' THEN 2 WHEN 'scheduled' THEN 3 WHEN 'draft' THEN 4 ELSE 5 END,
               o.due_at NULLS LAST, o.inserted_at DESC
      LIMIT 100`,
    [req.params.clinic_id]
  );
  const obligations = rows.map((row) => ({ ...row, board_state: boardState(row) }));
  const counts = obligations.reduce((acc, item) => { acc[item.board_state] = (acc[item.board_state] || 0) + 1; return acc; }, {});
  res.json({ obligations, counts, generated_at: new Date().toISOString() });
}));

router.post('/clinics/:clinic_id/continuity/plans', authenticate, authorizeClinic, requireClinician, asyncHandler(async (req, res) => {
  const clinicId = req.params.clinic_id;
  const { rows } = await db.query(
    `SELECT p.id AS patient_id, p.name AS patient_name, p.phone_number, qe.id AS queue_entry_id
       FROM patients p JOIN queue_entries qe ON qe.patient_id=p.id
      WHERE qe.clinic_id=$1 AND ($2::uuid IS NULL OR p.id=$2)
      ORDER BY qe.inserted_at DESC LIMIT 1`,
    [clinicId, req.body.patient_id || null]
  );
  if (!rows[0]) return res.status(409).json({ error: 'No patient visit is available for a follow-up plan.' });
  const patient = rows[0];
  const client = await db.getClient();
  try {
    await client.query('BEGIN');
    await client.query(`UPDATE continuity_plans SET status='cancelled', updated_at=NOW() WHERE clinic_id=$1 AND patient_id=$2 AND status IN ('draft','active')`, [clinicId, patient.patient_id]);
    const plan = (await client.query(
      `INSERT INTO continuity_plans
         (clinic_id,patient_id,queue_entry_id,status,summary,discharge_instructions,created_by,created_by_name,approved_by,approved_by_name,approved_at)
       VALUES ($1,$2,$3,'active',$4,$5,$6,$7,$6,$7,NOW()) RETURNING *`,
      [clinicId, patient.patient_id, patient.queue_entry_id,
       'Post-discharge respiratory and cardiovascular follow-up',
       'Return for urgent clinical assessment if breathing difficulty, chest pain, fainting or worsening symptoms occur.',
       req.user.id, req.user.name]
    )).rows[0];
    const items = [
      ['medication','Medication reconciliation','Confirm the patient understands the clinician-authored medication list.','Pharmacy team','important','scheduled','4 hours',null,null,'not_required','Task/medication-reconciliation'],
      ['observation','Blood-pressure check','Record a repeat blood-pressure observation at the clinic or approved community facility.','Nursing team','important','waiting_patient','24 hours','sms',`Nuktas: ${patient.patient_name}, please complete your blood-pressure check tomorrow. Reply DONE, MISSED, or describe any worsening symptoms.`,'draft','Observation/blood-pressure-followup'],
      ['follow_up','Clinical follow-up','Review breathing, chest symptoms and the discharge plan with a clinician.','Emergency follow-up team','urgent','waiting_patient','48 hours','sms',`Nuktas: ${patient.patient_name}, your clinical follow-up is due within 48 hours. If breathing or chest symptoms worsen, seek urgent care now.`,'draft','Appointment/clinical-followup'],
    ];
    const obligations = [];
    for (const item of items) {
      const result = await client.query(
        `INSERT INTO care_obligations
           (plan_id,clinic_id,patient_id,kind,title,instructions,owner_type,owner_name,priority,status,due_at,reminder_channel,reminder_message,reminder_status,fhir_reference)
         VALUES ($1,$2,$3,$4,$5,$6,'team',$7,$8,$9,NOW()+$10::interval,$11,$12,$13,$14) RETURNING *`,
        [plan.id, clinicId, patient.patient_id, ...item]
      );
      obligations.push(result.rows[0]);
    }
    await client.query('COMMIT');
    const synthetic = patient.phone_number?.startsWith('+25470099');
    await triage.writeAudit({ clinicId, actorType: 'user', actorId: req.user.id, actorName: req.user.name, action: 'continuity_plan_created', subjectType: 'continuity_plan', subjectId: plan.id, payload: { patient_id: patient.patient_id, obligations: obligations.length, synthetic_record: synthetic } });
    res.status(201).json({ ok: true, synthetic_record: synthetic, plan, obligations });
  } catch (error) { await client.query('ROLLBACK'); throw error; } finally { client.release(); }
}));

router.post('/clinics/:clinic_id/continuity/obligations/:id/approve-reminder', authenticate, authorizeClinic, requireClinician, asyncHandler(async (req, res) => {
  const obligation = await obligationInClinic(req.params.id, req.params.clinic_id);
  if (!obligation) return res.status(404).json({ error: 'Obligation not found' });
  if (!obligation.reminder_message) return res.status(409).json({ error: 'This obligation has no reminder draft' });
  const { rows } = await db.query(
    `UPDATE care_obligations SET reminder_status='approved', reminder_approved_by=$2,
       reminder_approved_by_name=$3, reminder_approved_at=NOW(), updated_at=NOW()
     WHERE id=$1 RETURNING *`, [obligation.id, req.user.id, req.user.name]
  );
  await triage.writeAudit({ clinicId: req.params.clinic_id, actorType: 'user', actorId: req.user.id, actorName: req.user.name, action: 'approve_followup_reminder', subjectType: 'care_obligation', subjectId: obligation.id, payload: { channel: obligation.reminder_channel } });
  res.json({ ok: true, obligation: rows[0] });
}));

router.post('/clinics/:clinic_id/continuity/obligations/:id/send-reminder', authenticate, authorizeClinic, asyncHandler(async (req, res) => {
  const obligation = await obligationInClinic(req.params.id, req.params.clinic_id);
  const gate = canSendReminder(obligation);
  if (!gate.ok) return res.status(409).json({ error: gate.reason });
  if (gate.already_sent) return res.json({ ok: true, already_sent: true, obligation });
  if (!obligation.consent_given || obligation.consent_revoked) return res.status(409).json({ error: 'Messaging consent is not active on the patient record. Update consent before sending.' });
  const destination = String(obligation.patient_phone || '').trim();
  const patientLink = await issuePatientLink(req, obligation);
  if (!/^\+[1-9]\d{7,14}$/.test(destination)) return res.status(422).json({ error: 'The patient record does not contain a valid E.164 phone number.', followup_url: patientLink.url, expires_at: patientLink.expires_at });
  if (destination.startsWith('+25470099')) return res.status(422).json({ error: 'This synthetic patient has no deliverable phone number. Use the secure patient link or update the patient record.', followup_url: patientLink.url, expires_at: patientLink.expires_at });
  const outboundMessage = `${obligation.reminder_message} Respond securely: ${patientLink.url}`;
  const result = sms.isConfigured() ? await sms.sendSms(destination, outboundMessage) : null;
  const sent = Boolean(result?.sid);
  const status = sent ? 'sent' : 'failed';
  await db.query(
    `INSERT INTO reminder_deliveries (obligation_id,clinic_id,patient_id,channel,destination,status,external_id,simulated,error)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
    [obligation.id, obligation.clinic_id, obligation.patient_id, obligation.reminder_channel || 'sms', destination, status, result?.sid || null, false, sent ? null : 'Twilio is not configured or rejected the message']
  );
  if (sent) await db.query(`UPDATE care_obligations SET reminder_status='sent', reminder_sent_at=NOW(), updated_at=NOW() WHERE id=$1`, [obligation.id]);
  await triage.writeAudit({ clinicId: req.params.clinic_id, actorType: 'user', actorId: req.user.id, actorName: req.user.name, action: sent ? 'send_approved_reminder' : 'send_approved_reminder_failed', subjectType: 'care_obligation', subjectId: obligation.id, payload: { simulated: false, channel: obligation.reminder_channel, provider_message_id: result?.sid || null, followup_token_id: patientLink.id } });
  res.status(sent ? 200 : 503).json({ ok: sent, simulated: false, status, external_id: result?.sid || null, followup_url: patientLink.url, expires_at: patientLink.expires_at, error: sent ? undefined : 'SMS delivery is unavailable. The secure patient link is ready to copy.' });
}));

router.post('/clinics/:clinic_id/continuity/obligations/:id/patient-link', authenticate, authorizeClinic, asyncHandler(async (req, res) => {
  const obligation = await obligationInClinic(req.params.id, req.params.clinic_id);
  if (!obligation) return res.status(404).json({ error: 'Obligation not found' });
  if (['completed', 'cancelled'].includes(obligation.status)) return res.status(409).json({ error: 'This follow-up is already closed' });
  const link = await issuePatientLink(req, obligation);
  await triage.writeAudit({ clinicId: req.params.clinic_id, actorType: 'user', actorId: req.user.id, actorName: req.user.name, action: 'issue_patient_followup_link', subjectType: 'care_obligation', subjectId: obligation.id, payload: { token_id: link.id, expires_at: link.expires_at } });
  res.status(201).json({ ok: true, followup_url: link.url, expires_at: link.expires_at });
}));

router.post('/clinics/:clinic_id/continuity/obligations/:id/patient-update', authenticate, authorizeClinic, asyncHandler(async (req, res) => {
  const obligation = await obligationInClinic(req.params.id, req.params.clinic_id);
  if (!obligation) return res.status(404).json({ error: 'Obligation not found' });
  const message = String(req.body.message || '').trim();
  if (!message) return res.status(400).json({ error: 'message is required' });
  const classification = classifyPatientUpdate(message);
  const update = (await db.query(
    `INSERT INTO patient_updates (obligation_id,clinic_id,patient_id,channel,message,classification,red_flag,evidence,recorded_by,recorded_by_name)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING *`,
    [obligation.id, obligation.clinic_id, obligation.patient_id, req.body.channel || 'sms', message, classification.classification, classification.red_flag, { source: 'patient_reported' }, req.user.id, req.user.name]
  )).rows[0];
  await db.query(`UPDATE care_obligations SET status=$2, reminder_status=CASE WHEN reminder_status='sent' THEN 'acknowledged' ELSE reminder_status END, updated_at=NOW() WHERE id=$1`, [obligation.id, classification.next_status]);
  await triage.writeAudit({ clinicId: req.params.clinic_id, actorType: 'user', actorId: req.user.id, actorName: req.user.name, action: classification.red_flag ? 'patient_update_escalated' : 'record_patient_update', subjectType: 'care_obligation', subjectId: obligation.id, payload: { classification: classification.classification, red_flag: classification.red_flag } });
  await db.query('SELECT pg_notify($1,$2)', ['nuktas_events', JSON.stringify({ type: classification.red_flag ? 'continuity_escalation' : 'continuity_update', clinic_id: obligation.clinic_id, obligation_id: obligation.id, patient_id: obligation.patient_id })]);
  res.status(201).json({ ok: true, update, obligation_status: classification.next_status });
}));

router.post('/clinics/:clinic_id/continuity/obligations/:id/complete', authenticate, authorizeClinic, requireClinician, asyncHandler(async (req, res) => {
  const obligation = await obligationInClinic(req.params.id, req.params.clinic_id);
  if (!obligation) return res.status(404).json({ error: 'Obligation not found' });
  const evidence = req.body.evidence || {};
  const { rows } = await db.query(
    `UPDATE care_obligations SET status='completed', completion_evidence=$2, completed_by=$3,
       completed_by_name=$4, completed_at=NOW(), updated_at=NOW() WHERE id=$1 RETURNING *`,
    [obligation.id, evidence, req.user.id, req.user.name]
  );
  await triage.writeAudit({ clinicId: req.params.clinic_id, actorType: 'user', actorId: req.user.id, actorName: req.user.name, action: 'complete_care_obligation', subjectType: 'care_obligation', subjectId: obligation.id, payload: { evidence } });
  res.json({ ok: true, obligation: rows[0] });
}));

module.exports = router;
