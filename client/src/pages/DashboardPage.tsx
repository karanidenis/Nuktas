import { Box, Button, HStack, Input, InputGroup, InputLeftElement, Spinner, Text, useToast, VStack } from "@chakra-ui/react";
import { useParams, Navigate, Link as RouterLink } from "react-router-dom";
import { useMemo, useRef, useState, useEffect } from "react";
import { useClinicSocket } from "../hooks/useClinicSocket";
import { useRecommendations } from "../hooks/useRecommendations";
import { AppShell } from "../components/AppShell";
import { StatsBar } from "../components/StatsBar";
import { QueueCard } from "../components/QueueCard";
import { CriticalAlertBanner } from "../components/CriticalAlertBanner";
import { PatientModal } from "../components/PatientModal";
import type { User, QueueEntry } from "../types";

interface Props { token: string | null; user: User | null; onLogout: () => void; }
const urgencyOptions = ["all", "critical", "high", "medium", "low"];
const statusOptions = [{ value: "active", label: "Active" }, { value: "waiting", label: "Waiting" }, { value: "checked_in", label: "Ready" }, { value: "in_progress", label: "In consultation" }, { value: "all", label: "All" }];

export function DashboardPage({ token, user, onLogout }: Props) {
  const { clinic_id } = useParams<{ clinic_id: string }>();
  const { queue, stats, criticalAlerts, connected, acknowledgeAlert } = useClinicSocket(clinic_id, token);
  const { recommendations: allRecommendations } = useRecommendations(clinic_id, token, "pending,awaiting_approval,approved,rejected,applied");
  const [search, setSearch] = useState(""); const [filterUrgency, setFilterUrgency] = useState("all"); const [filterStatus, setFilterStatus] = useState("active"); const [selectedEntry, setSelectedEntry] = useState<QueueEntry | null>(null); const [transitioningId, setTransitioningId] = useState<string | null>(null); const filterRef = useRef<HTMLInputElement>(null); const toast = useToast();

  useEffect(() => { const handler = (event: KeyboardEvent) => { const target = event.target as HTMLElement | null; if (target?.closest("input, textarea, select, [contenteditable='true']")) return; if (event.key === "/") { event.preventDefault(); filterRef.current?.focus(); } }; window.addEventListener("keydown", handler); return () => window.removeEventListener("keydown", handler); }, []);
  const filtered = useMemo(() => queue.filter((entry) => {
    if (filterStatus === "active" && ["completed", "no_show"].includes(entry.status)) return false;
    if (!["active", "all"].includes(filterStatus) && entry.status !== filterStatus) return false;
    if (filterUrgency !== "all" && entry.urgency_tier !== filterUrgency) return false;
    const q = search.toLowerCase().trim(); if (!q) return true;
    return [entry.patient?.name, entry.queue_number, entry.chief_complaint, entry.department?.name].some((value) => value?.toLowerCase().includes(q));
  }).sort((a, b) => {
    const urgency = { critical: 0, high: 1, medium: 2, low: 3 };
    const status = { waiting: 0, checked_in: 1, in_progress: 2, completed: 3, no_show: 4 };
    return urgency[a.urgency_tier] - urgency[b.urgency_tier]
      || status[a.status] - status[b.status]
      || new Date(a.inserted_at).getTime() - new Date(b.inserted_at).getTime();
  }), [queue, filterStatus, filterUrgency, search]);
  const recommendations = useMemo(() => allRecommendations.filter((item) => ["pending", "awaiting_approval"].includes(item.status)), [allRecommendations]);
  const selectedRecommendation = selectedEntry ? allRecommendations.find((item) => item.queue_entry_id === selectedEntry.id) : undefined;
  useEffect(() => { if (selectedEntry) { const current = queue.find((entry) => entry.id === selectedEntry.id); if (current && current.status !== selectedEntry.status) setSelectedEntry(current); } }, [queue, selectedEntry]);
  const transition = async (entry: QueueEntry, requestedStatus?: string) => {
    if (!clinic_id || !token) return;
    const status = requestedStatus || (entry.status === "waiting" ? "checked_in" : entry.status === "checked_in" ? "in_progress" : "completed");
    setTransitioningId(entry.id);
    try {
      const response = await fetch(`/api/v1/clinics/${clinic_id}/queue/${entry.id}/status`, { method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" }, body: JSON.stringify({ status }) });
      const data = await response.json(); if (!response.ok) throw new Error(data.error || "Unable to update patient flow");
      if (selectedEntry?.id === entry.id) setSelectedEntry(data.entry);
      toast({ status: "success", duration: 2200, title: status === "checked_in" ? `${entry.patient?.name || "Patient"} is ready for the clinician` : status === "in_progress" ? "Consultation started" : "Visit completed" });
    } catch (reason: unknown) { toast({ status: "error", title: "Patient flow was not updated", description: reason instanceof Error ? reason.message : "Try again" }); }
    finally { setTransitioningId(null); }
  };
  if (!token) return <Navigate to="/login" replace />;

  return <AppShell clinicId={clinic_id} user={user} token={token} onLogout={onLogout} connected={connected}>
    <HStack justify="space-between" align={{ base: "flex-start", md: "center" }} flexDirection={{ base: "column", md: "row" }} gap={4} mb={5}>
      <Box><Text as="h1" fontSize={{ base: "2xl", md: "3xl" }} fontWeight="800" letterSpacing="-.03em">Patient queue</Text><Text fontSize="sm" color="gray.600" mt={1}>Urgent patients appear first. Open a patient to review context and take the next action.</Text></Box>
      <HStack><Text display={{ base: "none", md: "block" }} fontSize="xs" color="gray.500">Press <Box as="kbd" px={1.5} py={0.5} bg="white" border="1px solid" borderColor="gray.300" borderRadius="md" fontFamily="mono">/</Box> to filter</Text><Button as={RouterLink} to={`/triage/intake/${clinic_id}`} colorScheme="blue" size="sm">Start patient intake</Button></HStack>
    </HStack>

    {recommendations.length > 0 && <HStack mb={5} p={4} bg="orange.50" border="1px solid" borderColor="orange.200" borderRadius="xl" justify="space-between" align={{ base: "flex-start", sm: "center" }} flexDirection={{ base: "column", sm: "row" }}><Box><Text fontWeight="800" color="orange.900">{recommendations.length} recommendation{recommendations.length === 1 ? "" : "s"} {recommendations.length === 1 ? "needs" : "need"} clinical review</Text><Text fontSize="sm" color="orange.800" mt={1}>No queue priority changes until a named clinician decides.</Text></Box><Button as={RouterLink} to={`/triage/review/${clinic_id}`} size="sm" colorScheme="orange">Open clinical review</Button></HStack>}
    <CriticalAlertBanner alerts={criticalAlerts} onAcknowledge={acknowledgeAlert} />
    {stats ? <StatsBar stats={stats} /> : <HStack justify="center" py={8}><Spinner size="sm" /><Text fontSize="sm" color="gray.500">Loading queue…</Text></HStack>}

    <Box bg="white" border="1px solid" borderColor="gray.200" borderRadius="xl" p={4} mb={4}>
      <VStack align="stretch" spacing={3}>
        <HStack justify="space-between" flexWrap="wrap" gap={3}><InputGroup maxW="430px" size="sm"><InputLeftElement color="gray.400">⌕</InputLeftElement><Input ref={filterRef} aria-label="Filter current patient queue" placeholder="Search patient, queue number or concern" value={search} onChange={(e) => setSearch(e.target.value)} /></InputGroup><Text fontSize="sm" color="gray.500"><Text as="span" fontWeight="800" color="gray.800">{filtered.length}</Text> patients</Text></HStack>
        <HStack spacing={2} overflowX="auto" pb={1}>{statusOptions.map((item) => <Button key={item.value} size="xs" flexShrink={0} variant={filterStatus === item.value ? "solid" : "outline"} colorScheme={filterStatus === item.value ? "blue" : undefined} onClick={() => setFilterStatus(item.value)}>{item.label}</Button>)}<Box w="1px" h="24px" bg="gray.200" flexShrink={0} />{urgencyOptions.map((item) => <Button key={item} size="xs" flexShrink={0} variant={filterUrgency === item ? "solid" : "ghost"} colorScheme={filterUrgency === item ? "blue" : undefined} onClick={() => setFilterUrgency(item)} textTransform="capitalize">{item === "all" ? "All priorities" : item}</Button>)}</HStack>
      </VStack>
    </Box>

    {!connected && queue.length === 0 ? <HStack justify="center" py={20}><Spinner /><Text color="gray.500">Connecting to queue…</Text></HStack> : filtered.length === 0 ? <Box textAlign="center" py={16} bg="white" border="1px dashed" borderColor="gray.300" borderRadius="xl"><Text fontWeight="800">No patients match this view</Text><Text fontSize="sm" color="gray.500" mt={1}>Try another search, status or priority.</Text></Box> : <VStack align="stretch" spacing={3}>{filtered.map((entry) => <QueueCard key={entry.id} entry={entry} onOpen={setSelectedEntry} onAdvance={transition} transitioning={transitioningId === entry.id} />)}</VStack>}

    <PatientModal entry={selectedEntry} recommendation={selectedRecommendation} token={token} onClose={() => setSelectedEntry(null)} onCheckIn={() => selectedEntry && transition(selectedEntry, "checked_in")} onUpdateStatus={(_id, status) => selectedEntry && transition(selectedEntry, status)} onAcknowledge={acknowledgeAlert} />
  </AppShell>;
}
