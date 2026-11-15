import { Badge, Box, Button, Code, Grid, HStack, Text, VStack } from "@chakra-ui/react";
import { useEffect, useState } from "react";

const remoteUrl = import.meta.env.VITE_REMOTE_MCP_URL || "https://mcp.nuktas.robopotato.co/mcp";

export function IntegrationGuide() {
  const [health, setHealth] = useState<{ ok?: boolean; mcp?: { connected?: boolean; tools?: number }; error?: string } | null>(null);
  const [copied, setCopied] = useState("");
  useEffect(() => { fetch(`${import.meta.env.VITE_API_URL || ""}/health`).then((response) => response.json()).then(setHealth).catch((error) => setHealth({ error: error.message })); }, []);
  const copy = async (label: string, value: string) => { await navigator.clipboard.writeText(value); setCopied(label); window.setTimeout(() => setCopied(""), 1600); };
  const curl = [
    'curl -H "Authorization: Bearer $MCP_REMOTE_TOKEN" \\',
    '  -H "Content-Type: application/json" \\',
    `  ${remoteUrl}`,
  ].join("\n");
  const config = `{
  "mcpServers": {
    "nuktas-triage": {
      "url": "${remoteUrl}",
      "headers": { "Authorization": "Bearer \${NUKTAS_MCP_TOKEN}" }
    }
  }
}`;
  return <VStack align="stretch" spacing={5}>
    <Grid templateColumns={{ base: "1fr", lg: "1.1fr .9fr" }} gap={5}>
      <Box bg="white" border="1px solid" borderColor="gray.200" borderRadius="xl" p={5}>
        <HStack justify="space-between" align="flex-start"><Box><Text fontSize="xs" fontWeight="850" color="blue.700" letterSpacing=".08em">HOSPITAL INTEGRATION</Text><Text fontSize="xl" fontWeight="850" mt={1}>Use Nuktas without replacing your dashboard</Text><Text color="gray.600" fontSize="sm" mt={2}>The hosted Streamable HTTP MCP exposes clinic-scoped triage and continuity tools. Queue mutation remains clinician-gated.</Text></Box><Badge colorScheme="green" textTransform="none">12 governed tools</Badge></HStack>
        <Box mt={5} p={4} bg="gray.900" color="white" borderRadius="lg"><Text color="gray.400" fontSize="10px" fontWeight="800">REMOTE MCP ENDPOINT</Text><HStack mt={2} justify="space-between"><Code bg="transparent" color="blue.200" fontSize="sm" wordBreak="break-all">{remoteUrl}</Code><Button size="xs" variant="outline" colorScheme="blue" onClick={() => copy("url", remoteUrl)}>{copied === "url" ? "Copied" : "Copy"}</Button></HStack></Box>
        <Text mt={5} fontSize="sm" fontWeight="800">MCP host configuration</Text><Box mt={2} p={4} bg="gray.50" borderRadius="lg" overflowX="auto"><Code whiteSpace="pre" fontSize="xs">{config}</Code></Box><Button size="sm" mt={3} variant="outline" onClick={() => copy("config", config)}>{copied === "config" ? "Copied configuration" : "Copy configuration"}</Button>
      </Box>
      <Box bg="white" border="1px solid" borderColor="gray.200" borderRadius="xl" p={5}>
        <HStack justify="space-between"><Text fontWeight="850">Runtime evidence</Text><Badge colorScheme={health?.ok && health?.mcp?.connected ? "green" : "yellow"}>{health?.ok && health?.mcp?.connected ? "Connected" : health ? "Needs attention" : "Checking"}</Badge></HStack>
        <VStack mt={5} align="stretch" spacing={3}>{[
          ["Application API", health?.ok ? "Healthy" : "Checking…"],
          ["Owned MCP boundary", health?.mcp?.connected ? "Connected" : "Checking…"],
          ["Discovered tools", health?.mcp?.tools == null ? "—" : String(health.mcp.tools)],
          ["Transport", "Streamable HTTP"],
          ["Authentication", "Bearer token"],
          ["Data mode", "Synthetic judge tenant"],
        ].map(([label, value]) => <HStack key={label} justify="space-between" py={2} borderBottom="1px solid" borderColor="gray.100"><Text fontSize="sm" color="gray.600">{label}</Text><Text fontSize="sm" fontWeight="800">{value}</Text></HStack>)}</VStack>
        <Box mt={5} p={3} bg="orange.50" borderRadius="lg"><Text fontSize="xs" fontWeight="800" color="orange.900">SECURITY BOUNDARY</Text><Text fontSize="xs" color="orange.800" mt={1}>The judge token is never embedded in the client. Hospitals supply credentials in their MCP host or local sidecar.</Text></Box>
      </Box>
    </Grid>
    <Box bg="white" border="1px solid" borderColor="gray.200" borderRadius="xl" p={5}><HStack justify="space-between"><Box><Text fontWeight="850">CLI verification</Text><Text fontSize="sm" color="gray.600" mt={1}>Use the repository smoke client for authenticated tool discovery and synthetic queue reads.</Text></Box><Button size="sm" variant="outline" onClick={() => copy("curl", curl)}>{copied === "curl" ? "Copied" : "Copy curl"}</Button></HStack><Box mt={3} p={4} bg="gray.900" borderRadius="lg" overflowX="auto"><Code whiteSpace="pre" bg="transparent" color="green.200" fontSize="xs">{curl}</Code></Box><Text fontSize="xs" color="gray.500" mt={3}>Full smoke test: <Code>npm --prefix mcp-server run smoke:remote</Code>. Expected output lists the governed tools, queue count and continuity obligations.</Text></Box>
  </VStack>;
}
