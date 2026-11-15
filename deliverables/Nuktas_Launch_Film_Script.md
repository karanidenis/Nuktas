# Nuktas launch film

Runtime: 1:49
Format: 1920×1080, H.264/AAC, 30 fps
Patient data: synthetic finalist scenario only

## Storyboard

- 00:00–00:10 — Clinic context and Nuktas promise
- 00:09–00:20 — Urgency-first patient queue
- 00:19–00:37 — Synthetic deteriorating-patient scenario and input validation
- 00:36–00:56 — Inspectable observations, SATS evidence and TEWS calculation
- 00:55–01:10 — Named clinician approval/override safety gate
- 01:09–01:32 — Remote MCP connection, tool discovery and triage call
- 01:31–01:41 — FHIR R4 and auditability
- 01:40–01:49 — Closing promise

## Voiceover

In a crowded clinic, the most urgent patient is not always the one who arrived first.

Nuktas helps care teams recognise deterioration early, without handing clinical decisions to a black box.

On a busy morning, Miriam arrives with chest tightness, dizziness, and worsening shortness of breath. Her observations are captured once. Nuktas validates the data, rejects impossible measurements, and keeps the queue visible to the whole care team.

The triage assistant applies the South African Triage Scale. It identifies oxygen saturation below ninety-two percent, calculates a TEWS score of seven, and recommends immediate emergency review. Every signal, missing observation, and source is shown.

But the system does not move Miriam on its own. A named clinician reviews the evidence, approves or overrides the recommendation, and every action is recorded.

Nuktas is also infrastructure. A hospital can connect its existing dashboard directly to our remote MCP server. Eight governed clinical tools expose the queue, observations, patient history, triage assessment, deterioration monitoring, approval requests, and approved queue updates. The result stays pending until a clinician decides.

Approved decisions can be exported as FHIR R4 resources for existing health systems, while a complete audit trail supports accountability.

Voice intake remains optional, helping teams capture structured observations where typing is slow or connectivity is uneven.

Nuktas. Safer queues. Faster escalation. Clinicians in control.

## MCP screen

The terminal scene masks the bearer token and demonstrates the existing remote smoke-test path:

```text
$ export MCP_REMOTE_TOKEN=••••••••••••••••
$ MCP_URL=https://mcp.nuktas.robopotato.co/mcp npm run smoke:remote
connecting  streamable-http  …
✓ connected  nuktas-triage-mcp
✓ tools/list  8 governed clinical tools
→ assess_triage_priority  Miriam Demo 5248
← SATS RED · TEWS 7 · target 0 min
← status: pending_clinician_approval
```
