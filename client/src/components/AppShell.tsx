import {
  Box, Button, HStack, Menu, MenuButton, MenuItem, MenuList, Modal, ModalBody,
  ModalContent, ModalHeader, ModalOverlay, SimpleGrid, Text, VStack,
} from "@chakra-ui/react";
import { Link as RouterLink, useLocation, useNavigate } from "react-router-dom";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { SearchPanel } from "./SearchPanel";
import type { User } from "../types";

interface Props { clinicId?: string; user: User | null; token?: string | null; onLogout: () => void; connected?: boolean; children: ReactNode; }
const nav = [
  { key: "q", label: "Patient queue", glyph: "Q", path: (id: string) => `/dashboard/${id}` },
  { key: "i", label: "Rapid intake", glyph: "I", path: (id: string) => `/triage/intake/${id}` },
  { key: "r", label: "Clinical review", glyph: "R", path: (id: string) => `/triage/review/${id}` },
  { key: "c", label: "Continuity", glyph: "C", path: (id: string) => `/continuity/${id}` },
  { key: "o", label: "Operations", glyph: "O", path: (id: string) => `/activity/${id}` },
];

function Key({ children }: { children: ReactNode }) {
  return <Box as="kbd" minW="24px" px={1.5} py={0.5} bg="gray.100" border="1px solid" borderColor="gray.300" borderBottomWidth="2px" borderRadius="md" color="gray.600" fontSize="10px" fontFamily="mono" fontWeight="800" textAlign="center">{children}</Box>;
}
function isTypingTarget(target: EventTarget | null) {
  const element = target as HTMLElement | null;
  return Boolean(element?.closest("input, textarea, select, [contenteditable='true']"));
}

export function AppShell({ clinicId, user, token, onLogout, connected, children }: Props) {
  const location = useLocation(); const navigate = useNavigate(); const id = clinicId || user?.clinic_id || "";
  const [searchOpen, setSearchOpen] = useState(false); const [shortcutsOpen, setShortcutsOpen] = useState(false); const [goMode, setGoMode] = useState(false);
  const goTimer = useRef<ReturnType<typeof setTimeout>>();
  const commandLabel = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform) ? "⌘K" : "Ctrl K";

  useEffect(() => {
    const handler = (event: KeyboardEvent) => {
      const key = event.key.toLowerCase();
      if ((event.metaKey || event.ctrlKey) && key === "k") { event.preventDefault(); setSearchOpen(true); setShortcutsOpen(false); return; }
      if (event.key === "Escape") { setSearchOpen(false); setShortcutsOpen(false); setGoMode(false); return; }
      if (isTypingTarget(event.target)) return;
      if (event.key === "?") { event.preventDefault(); setShortcutsOpen(true); return; }
      if (goMode) {
        const destination = nav.find((item) => item.key === key);
        setGoMode(false); clearTimeout(goTimer.current);
        if (destination && id) { event.preventDefault(); navigate(destination.path(id)); }
        return;
      }
      if (key === "g" && !event.metaKey && !event.ctrlKey && !event.altKey) {
        event.preventDefault(); setGoMode(true); clearTimeout(goTimer.current); goTimer.current = setTimeout(() => setGoMode(false), 1400);
      }
    };
    window.addEventListener("keydown", handler); return () => { window.removeEventListener("keydown", handler); clearTimeout(goTimer.current); };
  }, [goMode, id, navigate]);

  return <Box minH="100vh" bg="neo.bg">
    <Box as="header" h="68px" px={{ base: 4, md: 6 }} bg="white" borderBottom="1px solid" borderColor="gray.200" position="sticky" top={0} zIndex={100} display="flex" alignItems="center">
      <HStack w="full" justify="space-between">
        <HStack spacing={3}><Box w="38px" h="38px" borderRadius="xl" bg="neo.blue" color="white" display="grid" placeItems="center" fontWeight="800">N</Box><Box><Text fontWeight="800" lineHeight="1.1">Nuktas</Text><Text fontSize="xs" color="gray.500">Nairobi Central Clinic</Text></Box></HStack>
        <Button display={{ base: "none", md: "flex" }} variant="outline" size="sm" minW="230px" justifyContent="space-between" color="gray.500" fontWeight="600" onClick={() => setSearchOpen(true)}><Text>Search patient records</Text><Key>{commandLabel}</Key></Button>
        <HStack spacing={3}>{connected !== undefined && <HStack display={{ base: "none", sm: "flex" }} px={3} py={1.5} borderRadius="full" bg={connected ? "green.50" : "yellow.50"}><Box w="7px" h="7px" borderRadius="full" bg={connected ? "green.500" : "yellow.500"} /><Text fontSize="xs" fontWeight="700" color={connected ? "green.700" : "yellow.700"}>{connected ? "Live" : "Reconnecting"}</Text></HStack>}
          <Button display={{ base: "flex", md: "none" }} variant="ghost" size="sm" aria-label="Search patient records" onClick={() => setSearchOpen(true)}>⌕</Button>
          <Menu><MenuButton as={Button} variant="ghost" size="sm" px={2}><HStack><Box w="34px" h="34px" borderRadius="full" bg="blue.50" color="blue.700" display="grid" placeItems="center" fontWeight="800">{user?.name?.[0] || "U"}</Box><Box display={{ base: "none", md: "block" }} textAlign="left"><Text fontSize="sm" fontWeight="700" lineHeight="1.1">{user?.name}</Text><Text fontSize="10px" color="gray.500" textTransform="capitalize">{user?.role}</Text></Box></HStack></MenuButton><MenuList><MenuItem onClick={() => setShortcutsOpen(true)}>Keyboard shortcuts</MenuItem><MenuItem onClick={onLogout} color="red.600">Sign out</MenuItem></MenuList></Menu>
        </HStack>
      </HStack>
    </Box>
    <Box display="flex" alignItems="stretch">
      <Box as="nav" w="236px" bg="white" borderRight="1px solid" borderColor="gray.200" minH="calc(100vh - 68px)" p={4} position="sticky" top="68px" alignSelf="flex-start" display={{ base: "none", lg: "flex" }} flexDirection="column">
        <Text px={3} mb={2} fontSize="10px" fontWeight="800" color="gray.400" textTransform="uppercase" letterSpacing=".1em">Workspace</Text>
        <VStack align="stretch" spacing={1}>{nav.map((item) => { const path = item.path(id); const active = location.pathname === path; return <Button key={item.key} as={RouterLink} to={path} justifyContent="flex-start" variant="ghost" bg={active ? "blue.50" : "transparent"} color={active ? "blue.700" : "gray.600"} fontWeight={active ? "750" : "600"} leftIcon={<Box w="24px" h="24px" borderRadius="md" bg={active ? "blue.100" : "gray.100"} display="grid" placeItems="center" fontSize="10px" fontWeight="800">{item.glyph}</Box>} rightIcon={<Text ml="auto" fontSize="9px" color="gray.400" fontFamily="mono">G {item.key.toUpperCase()}</Text>}>{item.label}</Button>; })}</VStack>
        <Box mt={8} p={3} borderRadius="lg" bg="gray.50"><Text fontSize="xs" fontWeight="700" color="gray.700">Clinical decision support</Text><Text fontSize="11px" color="gray.500" mt={1} lineHeight="1.5">Recommendations require named clinician approval before the queue changes.</Text></Box>
        <Button mt="auto" variant="ghost" size="sm" justifyContent="space-between" color="gray.500" onClick={() => setShortcutsOpen(true)}><Text fontSize="xs">Keyboard shortcuts</Text><Key>?</Key></Button>
      </Box>
      <Box flex={1} minW={0}><HStack as="nav" display={{ base: "flex", lg: "none" }} px={4} py={2} bg="white" borderBottom="1px solid" borderColor="gray.200" overflowX="auto">{nav.map((item) => { const path = item.path(id); const active = location.pathname === path; return <Button key={item.key} as={RouterLink} to={path} size="sm" flexShrink={0} variant={active ? "solid" : "ghost"} colorScheme={active ? "blue" : undefined}>{item.label}</Button>; })}</HStack><Box as="main" px={{ base: 4, md: 6, xl: 8 }} py={6} maxW="1500px" mx="auto">{children}</Box></Box>
    </Box>

    {goMode && <Box position="fixed" left="50%" bottom={8} transform="translateX(-50%)" zIndex={300} bg="gray.900" color="white" px={4} py={3} borderRadius="xl" boxShadow="lg"><HStack spacing={3}><Text fontSize="sm" fontWeight="750">Go to</Text>{nav.map((item) => <HStack key={item.key} spacing={1}><Key>{item.key.toUpperCase()}</Key><Text fontSize="xs" color="gray.300">{item.label}</Text></HStack>)}</HStack></Box>}
    <SearchPanel isOpen={searchOpen} onClose={() => setSearchOpen(false)} clinicId={clinicId} token={token || null} />
    <Modal isOpen={shortcutsOpen} onClose={() => setShortcutsOpen(false)} size="lg"><ModalOverlay /><ModalContent><ModalHeader borderBottom="1px solid" borderColor="gray.200">Keyboard shortcuts</ModalHeader><ModalBody py={5}><VStack align="stretch" spacing={5}><Box><Text fontSize="xs" fontWeight="800" color="gray.500" mb={3}>GLOBAL</Text><SimpleGrid columns={2} spacing={3}><HStack><Key>{commandLabel}</Key><Text fontSize="sm">Search records</Text></HStack><HStack><Key>?</Key><Text fontSize="sm">Show shortcuts</Text></HStack>{nav.map((item) => <HStack key={item.key}><HStack spacing={1}><Key>G</Key><Key>{item.key.toUpperCase()}</Key></HStack><Text fontSize="sm">{item.label}</Text></HStack>)}</SimpleGrid></Box><Box><Text fontSize="xs" fontWeight="800" color="gray.500" mb={3}>WORKLISTS</Text><SimpleGrid columns={2} spacing={3}><HStack><Key>J</Key><Text fontSize="sm">Next item</Text></HStack><HStack><Key>K</Key><Text fontSize="sm">Previous item</Text></HStack><HStack><Key>/</Key><Text fontSize="sm">Focus page filter</Text></HStack><HStack><Key>1–6</Key><Text fontSize="sm">Change continuity view</Text></HStack></SimpleGrid></Box><Text fontSize="xs" color="gray.500">Clinical approvals and message sends intentionally have no single-key shortcut.</Text></VStack></ModalBody></ModalContent></Modal>
  </Box>;
}
