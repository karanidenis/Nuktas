import { Badge, Box, Button, Divider, Grid, HStack, Spinner, Text, VStack } from "@chakra-ui/react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Navigate, useParams } from "react-router-dom";
import { AppShell } from "../components/AppShell";
import type { User } from "../types";

interface Props { token: string | null; user: User | null; onLogout: () => void; }
interface PatientUpdate { id: string; message: string; classification: string; red_flag: boolean; inserted_at: string; }
interface Delivery { id: string; destination?: string; status: string; external_id?: string; error?: string; inserted_at: string; }
interface Obligation {
  id: string; patient_name: string; patient_phone: string; consent_given: boolean; consent_revoked: boolean; consent_timestamp?: string;
  plan_summary: string; kind: string; title: string;
  instructions?: string; owner_name?: string; due_at?: string; priority: string; status: string; board_state: string;
  reminder_message?: string; reminder_status: string; reminder_approved_by_name?: string; fhir_reference?: string;
  patient_updates: PatientUpdate[]; deliveries: Delivery[];
}

type Filter = "all" | "needs_review" | "waiting_patient" | "waiting_provider" | "scheduled" | "completed";
const filters: Array<{ key: Filter; label: string }> = [
  { key: "all", label: "All" }, { key: "needs_review", label: "Needs attention" },
  { key: "waiting_patient", label: "Waiting on patient" }, { key: "waiting_provider", label: "Waiting on team" },
  { key: "scheduled", label: "Scheduled" }, { key: "completed", label: "Completed" },
];

function statusLabel(status: string) {
  return ({ needs_review: "Needs attention", waiting_patient: "Waiting on patient", waiting_provider: "Waiting on team", scheduled: "Scheduled", completed: "Completed", overdue: "Overdue" } as Record<string, string>)[status] || status.replaceAll("_", " ");
}
function statusTone(status: string) {
  if (["needs_review", "overdue"].includes(status)) return "red";
  if (status === "waiting_patient") return "orange";
  if (status === "waiting_provider") return "purple";
  if (status === "completed") return "green";
  return "blue";
}
function formatDue(value?: string) {
  if (!value) return "No due date";
  const date = new Date(value); const diff = date.getTime() - Date.now(); const hours = Math.round(Math.abs(diff) / 3_600_000);
  if (diff < 0) return `${hours}h overdue`;
  if (hours < 24) return `Due in ${Math.max(1, hours)}h`;
  return `Due ${date.toLocaleDateString(undefined, { month: "short", day: "numeric" })}`;
}
function maskDestination(value?: string) { return !value || value.length < 7 ? value || "—" : `${value.slice(0, 4)}•••${value.slice(-3)}`; }

export function ContinuityPage({ token, user, onLogout }: Props) {
  const { clinic_id } = useParams<{ clinic_id: string }>(); const base = import.meta.env.VITE_API_URL || "";
  const headers: Record<string, string> = token ? { Authorization: `Bearer ${token}` } : {};
  const [obligations, setObligations] = useState<Obligation[]>([]); const [selectedId, setSelectedId] = useState<string | null>(null);
  const [filter, setFilter] = useState<Filter>("all"); const [loading, setLoading] = useState(true); const [busy, setBusy] = useState("");
  const [message, setMessage] = useState(""); const [messageTone, setMessageTone] = useState<"error" | "success">("success");
  const [patientLink, setPatientLink] = useState(""); const [linkExpiresAt, setLinkExpiresAt] = useState("");

  const refresh = useCallback(async () => {
    if (!clinic_id || !token) return;
    try {
      const res = await fetch(`${base}/api/v1/clinics/${clinic_id}/continuity/board`, { headers }); const data = await res.json();
      if (!res.ok) throw new Error(data.error || `Board failed: ${res.status}`);
      setObligations(data.obligations || []); setSelectedId((current) => current || data.obligations?.[0]?.id || null);
    } catch (error: unknown) { setMessage(error instanceof Error ? error.message : "Unable to load follow-up work"); setMessageTone("error"); } finally { setLoading(false); }
  }, [base, clinic_id, token]);
  useEffect(() => { refresh(); const id = setInterval(refresh, 6000); return () => clearInterval(id); }, [refresh]);

  const selected = obligations.find((item) => item.id === selectedId) || null;
  const syntheticPhone = Boolean(selected?.patient_phone?.startsWith("+25470099"));
  const patientSmsReady = Boolean(selected?.patient_phone && !syntheticPhone && selected.consent_given && !selected.consent_revoked);
  useEffect(() => {
    if (!selected) return;
    setPatientLink(""); setLinkExpiresAt("");
  }, [selected?.id]);
  const visible = useMemo(() => filter === "all" ? obligations : obligations.filter((item) => item.board_state === filter || (filter === "needs_review" && item.board_state === "overdue")), [filter, obligations]);
  useEffect(() => { if (visible.length && !visible.some((item) => item.id === selectedId)) setSelectedId(visible[0].id); }, [selectedId, visible]);
  const counts = useMemo(() => ({
    all: obligations.length,
    needs_review: obligations.filter((item) => ["needs_review", "overdue"].includes(item.board_state)).length,
    waiting_patient: obligations.filter((item) => item.board_state === "waiting_patient").length,
    waiting_provider: obligations.filter((item) => item.board_state === "waiting_provider").length,
    scheduled: obligations.filter((item) => item.board_state === "scheduled").length,
    completed: obligations.filter((item) => item.board_state === "completed").length,
  }), [obligations]);
  useEffect(() => {
    const handler = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (target?.closest("input, textarea, select, [contenteditable='true']") || document.querySelector('[role="dialog"]')) return;
      const filterKeys: Filter[] = ["all", "needs_review", "waiting_patient", "waiting_provider", "scheduled", "completed"];
      const number = Number(event.key);
      if (number >= 1 && number <= filterKeys.length) { event.preventDefault(); setFilter(filterKeys[number - 1]); return; }
      if (!["j", "k", "arrowdown", "arrowup"].includes(event.key.toLowerCase()) || !visible.length) return;
      event.preventDefault(); const current = Math.max(0, visible.findIndex((item) => item.id === selectedId));
      const direction = ["j", "arrowdown"].includes(event.key.toLowerCase()) ? 1 : -1;
      setSelectedId(visible[Math.min(visible.length - 1, Math.max(0, current + direction))].id);
    };
    window.addEventListener("keydown", handler); return () => window.removeEventListener("keydown", handler);
  }, [selectedId, visible]);

  const action = async (path: string, label: string, body?: unknown) => {
    if (!clinic_id) return null; setBusy(label); setMessage("");
    try {
      const res = await fetch(`${base}/api/v1/clinics/${clinic_id}/continuity/${path}`, { method: "POST", headers: { ...headers, "Content-Type": "application/json" }, body: JSON.stringify(body || {}) });
      const data = await res.json(); if (!res.ok) throw Object.assign(new Error(data.error || `${label} failed: ${res.status}`), { data });
      setMessage(label === "Create plan" ? "Follow-up plan created from the latest visit." : `${label} recorded.`); setMessageTone("success"); await refresh(); return data;
    } catch (error: unknown) {
      const err = error as Error & { data?: { followup_url?: string; expires_at?: string } };
      if (err.data?.followup_url) { setPatientLink(err.data.followup_url); setLinkExpiresAt(err.data.expires_at || ""); }
      setMessage(err.message); setMessageTone("error"); return err.data || null;
    } finally { setBusy(""); }
  };
  const issuePatientLink = async () => { if (!selected) return; const data = await action(`obligations/${selected.id}/patient-link`, "Create patient link"); if (data?.followup_url) { setPatientLink(data.followup_url); setLinkExpiresAt(data.expires_at || ""); } };
  const sendReminder = async () => { if (!selected) return; const data = await action(`obligations/${selected.id}/send-reminder`, "Send reminder"); if (data?.followup_url) { setPatientLink(data.followup_url); setLinkExpiresAt(data.expires_at || ""); } };
  const copyPatientLink = async () => { await navigator.clipboard.writeText(patientLink); setMessage("Patient link copied."); setMessageTone("success"); };

  if (!token) return <Navigate to="/login" replace />;
  return <AppShell clinicId={clinic_id} user={user} token={token} onLogout={onLogout}>
    <Grid templateColumns={{ base: "1fr", md: "1fr auto" }} gap={4} alignItems="end" mb={5}>
      <Box><Text fontSize="xs" color="blue.700" fontWeight="800" textTransform="uppercase" letterSpacing=".08em">Post-discharge care</Text><Text as="h1" fontSize={{ base: "2xl", md: "3xl" }} fontWeight="850" letterSpacing="-.035em">Follow-up worklist</Text><Text color="gray.600" fontSize="sm" mt={1}>Review exceptions, patient replies and evidence without losing clinical context.</Text></Box>
      <Box textAlign={{ md: "right" }}><Button colorScheme="blue" isLoading={busy === "Create plan"} onClick={() => action("plans", "Create plan")}>Create plan from latest visit</Button><Text fontSize="11px" color="gray.500" mt={1}>Uses the most recent patient encounter</Text></Box>
    </Grid>
    {message && <Box mb={4} px={4} py={3} borderRadius="lg" bg={messageTone === "error" ? "red.50" : "green.50"} color={messageTone === "error" ? "red.700" : "green.700"} fontSize="sm">{message}</Box>}

    <HStack spacing={2} overflowX="auto" pb={2} mb={4} align="stretch">
      {filters.map((item) => <Box as="button" key={item.key} minW={item.key === "all" ? "86px" : "145px"} textAlign="left" px={3} py={2.5} bg={filter === item.key ? "blue.700" : "white"} color={filter === item.key ? "white" : "gray.700"} border="1px solid" borderColor={filter === item.key ? "blue.700" : "gray.200"} borderRadius="lg" onClick={() => setFilter(item.key)}><HStack justify="space-between"><Text fontSize="xs" fontWeight="750">{item.label}</Text><Text fontSize="sm" fontWeight="850">{counts[item.key]}</Text></HStack></Box>)}
    </HStack>

    {loading ? <Box py={24} textAlign="center"><Spinner color="blue.600" /><Text color="gray.500" fontSize="sm" mt={3}>Loading follow-up work…</Text></Box> : obligations.length === 0 ? <Box bg="white" border="1px solid" borderColor="gray.200" borderRadius="xl" p={10} textAlign="center"><Text fontWeight="800">No follow-up work yet</Text><Text mt={2} fontSize="sm" color="gray.600">Create a plan from the latest patient visit to begin.</Text></Box> :
      <Grid templateColumns={{ base: "1fr", lg: "320px minmax(0,1fr)" }} gap={4} alignItems="start">
        <Box bg="white" border="1px solid" borderColor="gray.200" borderRadius="xl" overflow="hidden" position={{ lg: "sticky" }} top={{ lg: "88px" }}>
          <Box px={4} py={3} borderBottom="1px solid" borderColor="gray.200"><HStack justify="space-between"><Text fontWeight="800" fontSize="sm">{filters.find((item) => item.key === filter)?.label}</Text><Text fontSize="xs" color="gray.500">{visible.length} items</Text></HStack></Box>
          <VStack spacing={0} align="stretch" maxH={{ lg: "calc(100vh - 230px)" }} overflowY={{ lg: "auto" }}>
            {visible.map((item) => <Box as="button" key={item.id} textAlign="left" px={4} py={3.5} bg={selectedId === item.id ? "blue.50" : "white"} borderLeft="4px solid" borderLeftColor={selectedId === item.id ? "blue.600" : "transparent"} borderBottom="1px solid" borderBottomColor="gray.100" _hover={{ bg: selectedId === item.id ? "blue.50" : "gray.50" }} onClick={() => setSelectedId(item.id)}>
              <HStack justify="space-between" align="start"><Text fontWeight="800" fontSize="sm" noOfLines={1}>{item.patient_name}</Text><Badge colorScheme={statusTone(item.board_state)}>{statusLabel(item.board_state)}</Badge></HStack>
              <Text fontSize="sm" color="gray.700" mt={1} noOfLines={1}>{item.title}</Text>
              <HStack mt={2} color="gray.500" fontSize="11px" justify="space-between"><Text>{item.owner_name || "Unassigned"}</Text><Text fontWeight="700" color={item.board_state === "overdue" ? "red.600" : "gray.600"}>{formatDue(item.due_at)}</Text></HStack>
            </Box>)}
            {!visible.length && <Box px={5} py={10} textAlign="center"><Text fontSize="sm" color="gray.500">No work in this view.</Text></Box>}
          </VStack>
        </Box>

        {selected && <Box bg="white" border="1px solid" borderColor="gray.200" borderRadius="xl" overflow="hidden">
          <Box px={{ base: 4, md: 6 }} py={5} borderBottom="1px solid" borderColor="gray.200" bg={selected.board_state === "needs_review" ? "red.50" : "white"}>
            <HStack justify="space-between" align="start" gap={4}><Box><HStack spacing={2}><Badge colorScheme={selected.priority === "urgent" ? "red" : selected.priority === "important" ? "orange" : "gray"}>{selected.priority}</Badge><Text fontSize="xs" color="gray.500">{selected.kind.replaceAll("_", " ")}</Text></HStack><Text as="h2" fontSize="xl" fontWeight="850" mt={2}>{selected.patient_name}</Text><Text color="gray.700" mt={1}>{selected.title}</Text></Box><Badge colorScheme={statusTone(selected.board_state)} flexShrink={0}>{statusLabel(selected.board_state)}</Badge></HStack>
          </Box>
          <Grid templateColumns={{ base: "1fr", xl: "minmax(0,1fr) 310px" }} alignItems="start">
            <VStack align="stretch" spacing={5} p={{ base: 4, md: 6 }}>
              <Grid templateColumns={{ base: "1fr", md: "1fr 1fr" }} gap={4}><Box><Text fontSize="11px" fontWeight="800" color="gray.500">CARE PLAN</Text><Text fontSize="sm" mt={1}>{selected.plan_summary}</Text></Box><Box><Text fontSize="11px" fontWeight="800" color="gray.500">TASK INSTRUCTIONS</Text><Text fontSize="sm" mt={1}>{selected.instructions || "No additional instructions"}</Text></Box></Grid>
              <HStack spacing={8} p={3} bg="gray.50" borderRadius="lg"><Box><Text fontSize="11px" color="gray.500">Owner</Text><Text fontSize="sm" fontWeight="750">{selected.owner_name || "Unassigned"}</Text></Box><Box><Text fontSize="11px" color="gray.500">Deadline</Text><Text fontSize="sm" fontWeight="750">{formatDue(selected.due_at)}</Text></Box>{selected.fhir_reference && <Box minW={0}><Text fontSize="11px" color="gray.500">FHIR</Text><Text fontSize="xs" fontFamily="mono" noOfLines={1}>{selected.fhir_reference}</Text></Box>}</HStack>
              {selected.reminder_message && <Box><HStack justify="space-between"><Text fontSize="11px" fontWeight="800" color="gray.500">APPROVED PATIENT MESSAGE</Text><Badge colorScheme={selected.reminder_status === "draft" ? "purple" : "green"}>{selected.reminder_status}</Badge></HStack><Text mt={2} fontSize="sm" p={3} bg="gray.50" borderRadius="lg">{selected.reminder_message}</Text>{selected.reminder_approved_by_name && <Text fontSize="11px" color="gray.500" mt={1}>Approved by {selected.reminder_approved_by_name}</Text>}</Box>}
              <Divider />
              <Box><Text fontSize="sm" fontWeight="850" mb={3}>Activity and evidence</Text>
                {!selected.patient_updates?.length && !selected.deliveries?.length && <Text fontSize="sm" color="gray.500">No patient responses or delivery evidence yet.</Text>}
                <VStack align="stretch" spacing={2}>
                  {selected.patient_updates?.map((update) => <Box key={update.id} p={3} border="1px solid" borderColor={update.red_flag ? "red.200" : "gray.200"} borderRadius="lg" bg={update.red_flag ? "red.50" : "white"}><HStack justify="space-between"><HStack><Box w="8px" h="8px" bg={update.red_flag ? "red.500" : "blue.500"} borderRadius="full" /><Text fontSize="xs" fontWeight="800">Patient response</Text><Badge colorScheme={update.red_flag ? "red" : "blue"}>{update.classification}</Badge></HStack><Text fontSize="10px" color="gray.500">{new Date(update.inserted_at).toLocaleString()}</Text></HStack><Text fontSize="sm" mt={2}>“{update.message}”</Text></Box>)}
                  {selected.deliveries?.map((delivery) => <Box key={delivery.id} p={3} border="1px solid" borderColor="gray.200" borderRadius="lg"><HStack justify="space-between"><HStack><Box w="8px" h="8px" bg={delivery.status === "failed" ? "red.500" : "green.500"} borderRadius="full" /><Text fontSize="xs" fontWeight="800">Message delivery</Text><Badge colorScheme={delivery.status === "failed" ? "red" : "green"}>{delivery.status}</Badge></HStack><Text fontSize="10px" color="gray.500">{maskDestination(delivery.destination)}</Text></HStack><Text mt={2} fontSize="xs" color="gray.600">{delivery.external_id ? `Provider ID ${delivery.external_id}` : delivery.error || "No provider evidence"}</Text></Box>)}
                </VStack>
              </Box>
            </VStack>

            <Box order={{ base: -1, xl: 0 }} borderLeft={{ xl: "1px solid" }} borderBottom={{ base: "1px solid", xl: "0" }} borderColor="gray.200" bg="gray.50" p={4} minH={{ xl: "560px" }}>
              <Text fontSize="xs" fontWeight="800" color="gray.500">NEXT ACTION</Text><Text fontSize="sm" fontWeight="800" mt={1} mb={3}>{selected.board_state === "needs_review" ? "Review the patient exception" : selected.reminder_status === "draft" ? "Approve the reminder" : "Reach the patient"}</Text>
              <VStack align="stretch" spacing={3}>
                {selected.reminder_status === "draft" && <Button colorScheme="purple" isLoading={busy === "Approve reminder"} onClick={() => action(`obligations/${selected.id}/approve-reminder`, "Approve reminder")}>Approve reminder</Button>}
                {!["completed", "cancelled"].includes(selected.status) && <Button variant="outline" bg="white" isLoading={busy === "Create patient link"} onClick={issuePatientLink}>Create secure patient link</Button>}
                {patientLink && <Box border="1px solid" borderColor="green.200" bg="green.50" borderRadius="lg" p={3}><Text fontSize="xs" fontWeight="800" color="green.700">LINK READY</Text><Text fontSize="11px" mt={1} color="gray.600">Expires {linkExpiresAt ? new Date(linkExpiresAt).toLocaleString() : "in 72 hours"}</Text><Grid templateColumns="1fr 1fr" gap={2} mt={3}><Button size="sm" colorScheme="green" onClick={copyPatientLink}>Copy</Button><Button as="a" size="sm" variant="outline" bg="white" href={patientLink} target="_blank" rel="noreferrer">Open</Button></Grid></Box>}
                {selected.reminder_status === "approved" && <Box border="1px solid" borderColor="gray.200" borderRadius="lg" bg="white" p={3}><HStack justify="space-between"><Text fontSize="xs" fontWeight="800">Send SMS</Text><Badge colorScheme={syntheticPhone ? "yellow" : selected.consent_given && !selected.consent_revoked ? "green" : "red"}>{syntheticPhone ? "Synthetic number" : selected.consent_given && !selected.consent_revoked ? "Consent active" : "Consent missing"}</Badge></HStack><Text fontSize="11px" color="gray.500" mt={2}>Recipient from patient record</Text><Text fontSize="sm" fontWeight="800" mt={1}>{maskDestination(selected.patient_phone)}</Text>{syntheticPhone ? <Text fontSize="11px" color="orange.700" mt={2}>Demo numbers cannot receive SMS. Use the secure patient link.</Text> : (!selected.consent_given || selected.consent_revoked) ? <Text fontSize="11px" color="red.700" mt={2}>Record messaging consent in the patient profile before sending.</Text> : <Text fontSize="11px" color="gray.500" mt={2}>Only marked sent after the provider returns an ID.</Text>}<Button size="sm" mt={3} w="full" colorScheme="blue" isDisabled={!patientSmsReady} isLoading={busy === "Send reminder"} onClick={sendReminder}>Send to patient number</Button></Box>}
                {selected.board_state === "needs_review" && <Button colorScheme="green" isLoading={busy === "Complete clinician review"} onClick={() => action(`obligations/${selected.id}/complete`, "Complete clinician review", { evidence: { type: "clinician_review", note: "Patient update reviewed and follow-up action documented", reviewed_at: new Date().toISOString() } })}>Complete clinical review</Button>}
              </VStack>
            </Box>
          </Grid>
        </Box>}
      </Grid>}
  </AppShell>;
}
