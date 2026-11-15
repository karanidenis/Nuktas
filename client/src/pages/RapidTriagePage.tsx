import {
  Alert, AlertDescription, AlertIcon, AlertTitle, Badge, Box, Button, FormControl,
  FormLabel, Grid, HStack, Input, Select, SimpleGrid, Text, Textarea, VStack,
} from "@chakra-ui/react";
import { useEffect, useMemo, useState } from "react";
import { Link as RouterLink, Navigate, useParams } from "react-router-dom";
import { AppShell } from "../components/AppShell";
import type { Department, User } from "../types";

interface Props { token: string | null; user: User | null; onLogout: () => void; }
type Intake = {
  name: string; phone_number: string; language: "en" | "sw"; chief_complaint: string; department_id: string;
  age_years: string; height_cm: string; respiratory_rate: string; heart_rate: string;
  systolic_bp: string; diastolic_bp: string; temperature_c: string; spo2: string;
  avpu: string; mobility: string; trauma: boolean;
};

const initial: Intake = {
  name: "", phone_number: "", language: "en", chief_complaint: "", department_id: "",
  age_years: "", height_cm: "", respiratory_rate: "", heart_rate: "", systolic_bp: "",
  diastolic_bp: "", temperature_c: "", spo2: "", avpu: "alert", mobility: "walking", trauma: false,
};
const required = ["name", "phone_number", "chief_complaint", "age_years", "respiratory_rate", "heart_rate", "systolic_bp", "temperature_c", "spo2"] as const;

export function RapidTriagePage({ token, user, onLogout }: Props) {
  const { clinic_id } = useParams<{ clinic_id: string }>();
  const [form, setForm] = useState<Intake>(initial); const [departments, setDepartments] = useState<Department[]>([]);
  const [busy, setBusy] = useState(false); const [error, setError] = useState("");
  const [result, setResult] = useState<{ queue_entry: { queue_number: string }; run_id: string; agent_started: boolean; agent_error?: string } | null>(null);
  const base = import.meta.env.VITE_API_URL || "";
  const headers = useMemo(() => ({ Authorization: `Bearer ${token}` }), [token]);

  useEffect(() => {
    if (!token || !clinic_id) return;
    fetch(`${base}/api/v1/clinics/${clinic_id}/departments`, { headers })
      .then(async (response) => { const data = await response.json(); if (!response.ok) throw new Error(data.error || "Unable to load departments"); return data; })
      .then((data) => setDepartments(data.departments || []))
      .catch((reason) => setError(reason.message));
  }, [base, clinic_id, headers, token]);

  const set = (field: keyof Intake, value: string | boolean) => setForm((current) => ({ ...current, [field]: value }));
  const complete = required.every((field) => String(form[field]).trim());
  const submit = async () => {
    if (!clinic_id || !complete) return;
    setBusy(true); setError(""); setResult(null);
    try {
      const response = await fetch(`${base}/api/v1/clinics/${clinic_id}/triage/intake`, {
        method: "POST", headers: { ...headers, "Content-Type": "application/json" },
        body: JSON.stringify({
          name: form.name, phone_number: form.phone_number, language: form.language,
          chief_complaint: form.chief_complaint, department_id: form.department_id || undefined,
          vitals: {
            age_years: form.age_years, height_cm: form.height_cm, respiratory_rate: form.respiratory_rate,
            heart_rate: form.heart_rate, systolic_bp: form.systolic_bp, diastolic_bp: form.diastolic_bp,
            temperature_c: form.temperature_c, spo2: form.spo2, avpu: form.avpu,
            mobility: form.mobility, trauma: form.trauma,
          },
        }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "The intake could not be recorded");
      setResult(data);
    } catch (reason: unknown) { setError(reason instanceof Error ? reason.message : "The intake could not be recorded"); }
    finally { setBusy(false); }
  };
  if (!token) return <Navigate to="/login" replace />;

  return <AppShell clinicId={clinic_id} user={user} token={token} onLogout={onLogout}>
    <HStack justify="space-between" align={{ base: "flex-start", md: "center" }} flexDirection={{ base: "column", md: "row" }} mb={5} gap={3}>
      <Box><HStack spacing={2}><Text as="h1" fontSize={{ base: "2xl", md: "3xl" }} fontWeight="850" letterSpacing="-.03em">Rapid triage intake</Text><Badge colorScheme="blue">Staff entered</Badge></HStack><Text color="gray.600" fontSize="sm" mt={1}>Record the patient once. Nuktas validates observations, runs SATS and sends only a recommendation to Clinical Review.</Text></Box>
      <Box px={3} py={2} bg="green.50" border="1px solid" borderColor="green.200" borderRadius="lg"><Text fontSize="xs" fontWeight="800" color="green.800">REAL WORKFLOW</Text><Text fontSize="xs" color="green.700">No pre-seeded patient or assessment</Text></Box>
    </HStack>

    <Alert status="warning" borderRadius="xl" mb={5} alignItems="flex-start"><AlertIcon mt={1} /><Box><AlertTitle fontSize="sm">Deterministic complaint safeguard is active</AlertTitle><AlertDescription fontSize="xs">High-risk complaint combinations are reconciled with structured SATS signs before scoring. The agent cannot change the queue without a named clinician.</AlertDescription></Box></Alert>
    {error && <Alert status="error" borderRadius="lg" mb={4}><AlertIcon /><AlertDescription>{error}</AlertDescription></Alert>}
    {result && <Alert status={result.agent_started ? "success" : "warning"} borderRadius="xl" mb={5} alignItems="flex-start"><AlertIcon mt={1} /><Box flex="1"><AlertTitle>Queue {result.queue_entry.queue_number} created</AlertTitle><AlertDescription fontSize="sm">Observations were stored through MCP. {result.agent_started ? "The governed assessment is running and will appear in Clinical Review." : `The record is safe, but the agent could not start: ${result.agent_error}`}</AlertDescription><HStack mt={3}><Button as={RouterLink} to={`/dashboard/${clinic_id}`} size="sm" variant="outline">Open queue</Button><Button as={RouterLink} to={`/triage/review/${clinic_id}`} size="sm" colorScheme="blue">Open clinical review</Button><Button size="sm" variant="ghost" onClick={() => { setForm(initial); setResult(null); }}>New intake</Button></HStack></Box></Alert>}

    <Grid templateColumns={{ base: "1fr", xl: "minmax(0, 1.3fr) minmax(300px, .7fr)" }} gap={5} alignItems="start">
      <VStack align="stretch" spacing={5}>
        <Box bg="white" border="1px solid" borderColor="gray.200" borderRadius="xl" p={{ base: 4, md: 5 }}>
          <Text fontSize="xs" fontWeight="850" color="gray.500" letterSpacing=".08em">1 · PATIENT AND CONCERN</Text>
          <SimpleGrid columns={{ base: 1, md: 2 }} spacing={4} mt={4}>
            <Field label="Patient name"><Input value={form.name} onChange={(event) => set("name", event.target.value)} placeholder="Full name" /></Field>
            <Field label="Patient phone"><Input value={form.phone_number} onChange={(event) => set("phone_number", event.target.value)} placeholder="+254…" type="tel" /></Field>
            <Field label="Preferred language"><Select value={form.language} onChange={(event) => set("language", event.target.value)}><option value="en">English</option><option value="sw">Kiswahili</option></Select></Field>
            <Field label="Initial destination"><Select value={form.department_id} onChange={(event) => set("department_id", event.target.value)}><option value="">Clinic default</option>{departments.map((item) => <option key={item.id} value={item.id}>{item.name} · {item.queue_count || 0} waiting</option>)}</Select></Field>
          </SimpleGrid>
          <FormControl mt={4} isRequired><FormLabel fontSize="sm">Chief complaint in the patient’s own words</FormLabel><Textarea value={form.chief_complaint} onChange={(event) => set("chief_complaint", event.target.value)} placeholder="What is happening, when did it start, and what is getting worse?" minH="100px" /></FormControl>
        </Box>

        <Box bg="white" border="1px solid" borderColor="gray.200" borderRadius="xl" p={{ base: 4, md: 5 }}>
          <HStack justify="space-between"><Text fontSize="xs" fontWeight="850" color="gray.500" letterSpacing=".08em">2 · CURRENT OBSERVATIONS</Text><Badge colorScheme="purple" textTransform="none">Plausibility checked by MCP</Badge></HStack>
          <SimpleGrid columns={{ base: 2, md: 4 }} spacing={4} mt={4}>
            <Field label="Age (years)"><Input type="number" value={form.age_years} onChange={(e) => set("age_years", e.target.value)} /></Field>
            <Field label="Height (cm)" optional><Input type="number" value={form.height_cm} onChange={(e) => set("height_cm", e.target.value)} /></Field>
            <Field label="Respiratory rate"><Input type="number" value={form.respiratory_rate} onChange={(e) => set("respiratory_rate", e.target.value)} /></Field>
            <Field label="Heart rate"><Input type="number" value={form.heart_rate} onChange={(e) => set("heart_rate", e.target.value)} /></Field>
            <Field label="Systolic BP"><Input type="number" value={form.systolic_bp} onChange={(e) => set("systolic_bp", e.target.value)} /></Field>
            <Field label="Diastolic BP" optional><Input type="number" value={form.diastolic_bp} onChange={(e) => set("diastolic_bp", e.target.value)} /></Field>
            <Field label="Temperature °C"><Input type="number" step="0.1" value={form.temperature_c} onChange={(e) => set("temperature_c", e.target.value)} /></Field>
            <Field label="SpO₂ %"><Input type="number" value={form.spo2} onChange={(e) => set("spo2", e.target.value)} /></Field>
            <Field label="AVPU"><Select value={form.avpu} onChange={(e) => set("avpu", e.target.value)}><option value="alert">Alert</option><option value="confused">Confused</option><option value="reacts_to_voice">Responds to voice</option><option value="reacts_to_pain">Responds to pain</option><option value="unresponsive">Unresponsive</option></Select></Field>
            <Field label="Mobility"><Select value={form.mobility} onChange={(e) => set("mobility", e.target.value)}><option value="walking">Walking</option><option value="with_help">Walking with help</option><option value="stretcher_immobile">Stretcher / immobile</option><option value="wheelchair">Wheelchair</option></Select></Field>
            <Field label="Recent trauma"><Select value={form.trauma ? "yes" : "no"} onChange={(e) => set("trauma", e.target.value === "yes")}><option value="no">No</option><option value="yes">Yes</option></Select></Field>
          </SimpleGrid>
        </Box>
      </VStack>

      <Box position={{ xl: "sticky" }} top={{ xl: "92px" }} bg="gray.900" color="white" borderRadius="xl" p={5}>
        <Text fontSize="xs" color="blue.200" fontWeight="850" letterSpacing=".08em">WHAT HAPPENS NEXT</Text>
        <VStack align="stretch" spacing={4} mt={4}>{[
          ["1", "Validate observations", "Implausible measurements are rejected before scoring."],
          ["2", "Reconcile red flags", "Complaint safeguards catch high-risk omissions in English and Swahili."],
          ["3", "Run deterministic SATS", "TEWS and clinical discriminators produce a sourced recommendation."],
          ["4", "Request clinician review", "The live queue remains unchanged until a named clinician decides."],
        ].map(([number, title, note]) => <HStack key={number} align="flex-start"><Box w="26px" h="26px" flexShrink={0} borderRadius="full" bg="blue.600" display="grid" placeItems="center" fontWeight="850" fontSize="xs">{number}</Box><Box><Text fontWeight="800" fontSize="sm">{title}</Text><Text color="gray.300" fontSize="xs" mt={1}>{note}</Text></Box></HStack>)}</VStack>
        <Button mt={6} size="lg" w="full" colorScheme="blue" isDisabled={!complete || Boolean(result)} isLoading={busy} loadingText="Recording intake" onClick={submit}>Record and assess patient</Button>
        <Text textAlign="center" color="gray.400" fontSize="11px" mt={3}>This creates a real queue record, MCP observation and audited agent run.</Text>
      </Box>
    </Grid>
  </AppShell>;
}

function Field({ label, optional, children }: { label: string; optional?: boolean; children: React.ReactNode }) {
  return <FormControl isRequired={!optional}><FormLabel fontSize="xs" color="gray.600" mb={1.5}>{label}{optional && <Text as="span" color="gray.400"> · optional</Text>}</FormLabel>{children}</FormControl>;
}
