import React, { useState, useEffect } from "react";
import {
  Typography,
  Container,
  Box,
  IconButton,
  Fab,
  Stack,
  Button,
  Paper,
  TextField,
  Dialog,
  DialogTitle,
  DialogContent,
  DialogActions,
  MenuItem,
  Select,
  FormControl,
  InputLabel,
  InputAdornment,
  Grid,
  LinearProgress,
  Chip,
  Avatar,
  Tooltip,
  Tabs,
  Tab,
  Snackbar,
  Alert
} from "@mui/material";
import {
  Add as AddIcon,
  Delete as DeleteIcon,
  Timer as TimerIcon,
  Groups as GroupsIcon,
  AttachMoney as MoneyIcon,
  Logout as LogoutIcon,
  DarkMode as DarkModeIcon,
  LightMode as LightModeIcon,
  SettingsBrightness as AutoModeIcon,
  CalendarMonth as CalendarIcon,
  AccountBalance as BankIcon,
  ContentCopy as ContentCopyIcon,
  Person as PersonIcon,
  Celebration as CelebrationIcon,
  CheckCircle as CheckCircleIcon,
  HourglassEmpty as PendingIcon,
  OpenInNew as OpenInNewIcon,
  CloudUpload as UploadIcon,
  PersonAdd as PersonAddIcon,
  AdminPanelSettings as AdminIcon
} from "@mui/icons-material";
import { AppSettings, Frequency, PollaGroup } from "@/types";
import { formatCurrency, getCollectedAmount, getParticipantName, calculateCurrentTurnFromDate } from "@/utils/helpers";
import { useThemeMode } from "@/theme/ThemeContext";
import { AppFooter } from "./AppFooter";
import { UserProfileDialog } from "./UserProfileDialog";
import { UploadReceiptDialog } from "./UploadReceiptDialog";
import { User } from "@/firebase";
import { PollaService } from "@/services/firestore";

interface ListViewProps {
  groups: PollaGroup[];
  participantGroups?: PollaGroup[];
  onSelect: (id: string) => void;
  onCreate: (s: AppSettings) => void;
  onDelete: (id: string) => void;
  onLogout: () => void;
  currentUser?: User | null;
}

const FREQUENCY_LABELS: Record<string, string> = {
  biweekly: "Quincenal",
  monthly: "Mensual"
};

const ListView: React.FC<ListViewProps> = ({ 
  groups = [], 
  participantGroups = [], 
  onSelect, 
  onCreate, 
  onDelete, 
  onLogout,
  currentUser
}) => {
  const [activeTab, setActiveTab] = useState<0 | 1>(0);
  const [open, setOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const [copyFeedback, setCopyFeedback] = useState("");
  const [pendingLinksByGroup, setPendingLinksByGroup] = useState<Record<string, number>>({});

  // Escuchar solicitudes de vinculación pendientes en las pollas que administra
  const groupIdsKey = groups.map(g => g.id).sort().join(",");
  useEffect(() => {
    if (!groups.length) {
      setPendingLinksByGroup({});
      return;
    }
    const unsubs = groups.map(g =>
      PollaService.subscribeToPendingLinkRequests(g.id, (reqs) => {
        setPendingLinksByGroup(prev => {
          if (prev[g.id] === reqs.length) return prev;
          return { ...prev, [g.id]: reqs.length };
        });
      })
    );
    return () => {
      unsubs.forEach(u => u());
    };
  }, [groupIdsKey]);
  const [uploadModal, setUploadModal] = useState<{
    open: boolean;
    pollaId: string;
    turnNumber: number;
    participantId: string;
    participantName: string;
    quotaAmount: number;
    recipientName: string;
    recipientBankDetails?: string;
    memberIndex?: number;
    extraSlots?: { participantId: string; memberIndex?: number }[];
  } | null>(null);
  const { themePreference, effectiveMode, toggleNextMode } = useThemeMode();
  
  const [form, setForm] = useState<AppSettings>({ 
    groupName: "", 
    quotaAmount: 20000, 
    currentTurn: 1, 
    frequency: 'biweekly', 
    startDate: new Date().toISOString().split('T')[0], 
    graceDays1: 0, 
    graceDays2: 0, 
    isLocked: false 
  });

  const handleCopyBank = (bankDetails: string, e: React.MouseEvent) => {
    e.stopPropagation();
    navigator.clipboard.writeText(bankDetails);
    setCopyFeedback("¡Datos bancarios copiados al portapapeles!");
  };

  return (
    <Container maxWidth="sm" sx={{ py: 3, pb: 12, px: 2, position: 'relative' }}>
      {/* ─── Barra Superior de Acciones (Perfil, Modo y Logout) ─── */}
      <Stack direction="row" justifyContent="flex-end" spacing={1} sx={{ mb: 1 }}>
        <Tooltip title="Mis datos de transferencia">
          <IconButton 
            onClick={() => setProfileOpen(true)}
            sx={{ 
              color: 'text.secondary',
              bgcolor: 'surface.muted',
              border: 1,
              borderColor: 'divider',
              width: 44,
              height: 44,
              borderRadius: 2,
              '&:hover': { color: 'secondary.main' }
            }}
          >
            <BankIcon fontSize="small" />
          </IconButton>
        </Tooltip>

        <Tooltip title={`Tema: ${themePreference === 'system' ? 'Automático' : themePreference === 'light' ? 'Día' : 'Noche'}`}>
          <IconButton 
            onClick={toggleNextMode} 
            sx={{ 
              color: effectiveMode === 'dark' ? '#FBBF24' : 'text.secondary',
              bgcolor: 'surface.muted',
              border: 1,
              borderColor: 'divider',
              width: 44,
              height: 44,
              borderRadius: 2
            }}
          >
            {themePreference === 'system' ? (
              <AutoModeIcon fontSize="small" sx={{ color: 'secondary.main' }} />
            ) : themePreference === 'dark' ? (
              <DarkModeIcon fontSize="small" />
            ) : (
              <LightModeIcon fontSize="small" />
            )}
          </IconButton>
        </Tooltip>

        <Tooltip title="Cerrar sesión">
          <IconButton 
            onClick={onLogout} 
            sx={{ 
              color: 'text.secondary',
              bgcolor: 'surface.muted',
              border: 1,
              borderColor: 'divider',
              width: 44,
              height: 44,
              borderRadius: 2,
              '&:hover': { color: 'error.main', bgcolor: 'surface.overdue' }
            }}
          >
            <LogoutIcon fontSize="small" />
          </IconButton>
        </Tooltip>
      </Stack>

      {/* ─── Hero Logo ─── */}
      <Stack alignItems="center" spacing={1} sx={{ mb: 2.5, mt: 0.5 }}>
        <Box 
          component="img" 
          src="/logo.png" 
          sx={{ 
            width: 72, 
            height: 72,
            objectFit: 'contain',
            transition: 'all 0.3s ease'
          }} 
        />
        <Typography 
          variant="h5" 
          sx={{ 
            fontWeight: 900, 
            letterSpacing: '-0.5px', 
            color: 'text.primary',
            lineHeight: 1
          }}
        >
          <Box component="span" sx={{ color: 'accent.main' }}>Admin</Box>
          <Box component="span" sx={{ color: 'secondary.main' }}>Polla</Box>
        </Typography>
        <Typography variant="caption" sx={{ color: 'text.secondary', fontWeight: 600, fontSize: '0.72rem', letterSpacing: '0.04em' }}>
          GESTIÓN COLABORATIVA DE TURNOS
        </Typography>
      </Stack>

      {/* ─── Segmented Tabs: Administro vs Participo ─── */}
      <Paper 
        sx={{ 
          p: 0.5, 
          mb: 2.5, 
          borderRadius: 2.5, 
          bgcolor: 'surface.muted', 
          border: 1, 
          borderColor: 'divider' 
        }} 
        elevation={0}
      >
        <Tabs
          value={activeTab}
          onChange={(_, val) => setActiveTab(val)}
          variant="fullWidth"
          indicatorColor="secondary"
          textColor="inherit"
          sx={{
            minHeight: 44,
            '& .MuiTabs-indicator': {
              display: 'none'
            }
          }}
        >
          <Tab 
            value={0}
            label={`👑 Administro (${groups.length})`}
            sx={{
              fontWeight: 800,
              fontSize: '0.85rem',
              minHeight: 40,
              borderRadius: 2,
              transition: 'all 0.2s ease',
              bgcolor: activeTab === 0 ? 'background.paper' : 'transparent',
              color: activeTab === 0 ? 'text.primary' : 'text.secondary',
              boxShadow: activeTab === 0 ? '0 1px 3px rgba(0,0,0,0.08)' : 'none'
            }}
          />
          <Tab 
            value={1}
            label={`👥 Participo (${participantGroups.length})`}
            sx={{
              fontWeight: 800,
              fontSize: '0.85rem',
              minHeight: 40,
              borderRadius: 2,
              transition: 'all 0.2s ease',
              bgcolor: activeTab === 1 ? 'background.paper' : 'transparent',
              color: activeTab === 1 ? 'text.primary' : 'text.secondary',
              boxShadow: activeTab === 1 ? '0 1px 3px rgba(0,0,0,0.08)' : 'none'
            }}
          />
        </Tabs>
      </Paper>

      {/* ══════════════════════════════════════════════════════
          TAB 0: POLLAS QUE ADMINISTRO
         ══════════════════════════════════════════════════════ */}
      {activeTab === 0 && (
        <Stack spacing={1.5}>
          {groups.length === 0 ? (
            <Paper 
              variant="outlined" 
              sx={{ 
                p: 5, 
                textAlign: 'center', 
                borderStyle: 'dashed', 
                borderWidth: 1.5,
                borderColor: 'divider',
                bgcolor: 'background.paper', 
                borderRadius: 2.5 
              }}
            >
              <Typography variant="body1" color="text.secondary" sx={{ fontWeight: 600, mb: 0.5 }}>
                No tienes pollas como administrador
              </Typography>
              <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mb: 2.5 }}>
                Crea tu primera polla para comenzar a gestionar los pagos y el calendario de turnos.
              </Typography>
              <Button 
                variant="contained" 
                color="secondary"
                startIcon={<AddIcon />}
                sx={{ px: 3, py: 1.25, minHeight: 48, fontWeight: 700, borderRadius: 2 }} 
                onClick={() => setOpen(true)}
              >
                Crear Nueva Polla
              </Button>
            </Paper>
          ) : (
            groups.map((group) => {
              const currentTurn = group.settings.currentTurn || 1;
              const stats = getCollectedAmount(group.participants, currentTurn, group.settings.quotaAmount);
              const recipient = group.participants.find(p => p.turnNumber === currentTurn);
              const isCompleted = stats.progress >= 100;
              const isOwner = !currentUser || group.adminId === currentUser.uid;
              const pendingLinksCount = pendingLinksByGroup[group.id] || 0;

              return (
                <Paper 
                  key={group.id} 
                  onClick={() => onSelect(group.id)} 
                  sx={{ 
                    p: 2,
                    cursor: 'pointer', 
                    transition: 'all 0.15s ease', 
                    borderRadius: 2.5,
                    border: 1,
                    borderColor: pendingLinksCount > 0 ? 'secondary.main' : isCompleted ? 'secondary.main' : 'divider',
                    bgcolor: 'background.paper',
                    boxShadow: 'none',
                    '&:hover': { 
                      borderColor: 'secondary.main',
                      bgcolor: 'surface.muted'
                    },
                    '&:active': { transform: 'scale(0.99)' }
                  }}
                >
                  {/* Cabecera de la Tarjeta */}
                  <Stack direction="row" justifyContent="space-between" alignItems="flex-start" sx={{ mb: 1.5 }}>
                    <Box sx={{ pr: 1.5, minWidth: 0, flex: 1 }}>
                      <Stack direction="row" spacing={0.75} alignItems="center" flexWrap="wrap">
                        <Typography variant="subtitle1" sx={{ fontWeight: 800, lineHeight: 1.2, color: 'text.primary', fontSize: '0.98rem' }}>
                          {group.settings.groupName}
                        </Typography>
                        {!isOwner && (
                          <Chip
                            icon={<AdminIcon sx={{ fontSize: '12px !important' }} />}
                            label="Co-admin"
                            size="small"
                            sx={{
                              height: 20,
                              fontSize: '0.62rem',
                              fontWeight: 800,
                              bgcolor: 'surface.paid',
                              color: 'secondary.main',
                              borderRadius: 1,
                              '& .MuiChip-icon': { color: 'secondary.main' }
                            }}
                          />
                        )}
                      </Stack>
                      <Typography variant="caption" color="text.secondary" sx={{ fontWeight: 600, display: 'flex', alignItems: 'center', gap: 0.5, mt: 0.25 }}>
                        <GroupsIcon sx={{ fontSize: 14 }} /> {group.participants.length} integrantes
                      </Typography>
                    </Box>
                    {isOwner && (
                      <IconButton 
                        size="small" 
                        onClick={(e) => { e.stopPropagation(); setDeleteId(group.id); }} 
                        sx={{ 
                          color: 'text.secondary', 
                          '&:hover': { color: 'error.main', bgcolor: 'surface.overdue' },
                          width: 44,
                          height: 44
                        }}
                      >
                        <DeleteIcon fontSize="small" />
                      </IconButton>
                    )}
                  </Stack>

                  {/* Aviso de Solicitudes de Vinculación Pendientes */}
                  {pendingLinksCount > 0 && (
                    <Box
                      sx={{
                        mb: 1.5,
                        px: 1.25,
                        py: 0.75,
                        borderRadius: 1.5,
                        bgcolor: 'surface.paid',
                        border: 1,
                        borderColor: 'secondary.main',
                        display: 'flex',
                        alignItems: 'center',
                        gap: 0.75
                      }}
                    >
                      <PersonAddIcon sx={{ fontSize: 16, color: 'secondary.main' }} />
                      <Typography variant="caption" sx={{ fontWeight: 800, color: 'secondary.main', fontSize: '0.74rem' }}>
                        {pendingLinksCount === 1
                          ? "1 solicitud de vinculación por confirmar"
                          : `${pendingLinksCount} solicitudes de vinculación por confirmar`}
                      </Typography>
                    </Box>
                  )}

                  {/* Info Financiera y Beneficiario */}
                  <Stack spacing={1.5}>
                    {/* Beneficiario de este turno */}
                    <Box sx={{ 
                      bgcolor: isCompleted ? 'surface.paid' : 'surface.muted', 
                      p: 1.25, 
                      borderRadius: 2, 
                      display: 'flex', 
                      alignItems: 'center', 
                      gap: 1.25,
                      border: 1,
                      borderColor: 'divider'
                    }}>
                      <Avatar sx={{ 
                        width: 30, 
                        height: 30, 
                        bgcolor: isCompleted ? 'success.main' : 'secondary.main', 
                        fontSize: 13, 
                        fontWeight: 800,
                        borderRadius: 1.5
                      }}>
                        {currentTurn}
                      </Avatar>
                      <Box sx={{ minWidth: 0, flex: 1 }}>
                        <Typography variant="caption" color="text.secondary" sx={{ fontSize: '0.62rem', fontWeight: 800, letterSpacing: '0.04em' }}>
                          TURNO #{currentTurn} • LE TOCA A:
                        </Typography>
                        <Typography variant="body2" sx={{ fontWeight: 700, color: 'text.primary', lineHeight: 1.1, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', fontSize: '0.85rem' }}>
                          {recipient ? getParticipantName(recipient) : "Sin asignar"}
                        </Typography>
                      </Box>
                    </Box>

                    {/* Progreso de Recaudación */}
                    <Box>
                      <Stack direction="row" justifyContent="space-between" alignItems="center" sx={{ mb: 0.5 }}>
                        <Typography variant="caption" sx={{ fontWeight: 700, color: isCompleted ? 'secondary.main' : 'text.secondary', fontSize: '0.72rem' }}>
                          {isCompleted ? "🎉 ¡Cuota completa!" : "Recaudación actual"}
                        </Typography>
                        <Typography variant="caption" sx={{ fontWeight: 800, color: 'text.primary', fontSize: '0.75rem' }}>
                          {formatCurrency(stats.collected)}{" "}
                          <Typography component="span" variant="caption" color="text.secondary">
                            / {formatCurrency(stats.total)}
                          </Typography>
                        </Typography>
                      </Stack>
                      <LinearProgress 
                        variant="determinate" 
                        value={Math.min(stats.progress, 100)} 
                        sx={{ 
                          height: 6, 
                          borderRadius: 3, 
                          bgcolor: 'surface.muted',
                          '& .MuiLinearProgress-bar': { 
                            bgcolor: isCompleted ? 'success.main' : 'secondary.main', 
                            borderRadius: 3 
                          } 
                        }} 
                      />
                    </Box>

                    {/* Chips Informativos */}
                    <Stack direction="row" spacing={1} flexWrap="wrap">
                      <Chip 
                        size="small" 
                        icon={<CalendarIcon sx={{ fontSize: '13px !important' }} />}
                        label={FREQUENCY_LABELS[group.settings.frequency] || group.settings.frequency} 
                        sx={{ 
                          height: 22, 
                          fontSize: '0.68rem', 
                          fontWeight: 700, 
                          bgcolor: 'surface.muted', 
                          color: 'text.secondary',
                          borderRadius: 1.5
                        }} 
                      />
                      <Chip 
                        size="small" 
                        icon={<MoneyIcon sx={{ fontSize: '13px !important' }} />}
                        label={`${formatCurrency(group.settings.quotaAmount)} c/u`} 
                        sx={{ 
                          height: 22, 
                          fontSize: '0.68rem', 
                          fontWeight: 700, 
                          bgcolor: 'surface.paid', 
                          color: 'secondary.main', 
                          borderRadius: 1.5,
                          '& .MuiChip-icon': { color: 'secondary.main' } 
                        }} 
                      />
                    </Stack>
                  </Stack>
                </Paper>
              );
            })
          )}
        </Stack>
      )}

      {/* ══════════════════════════════════════════════════════
          TAB 1: POLLAS DONDE PARTICIPO (MODO P2P)
         ══════════════════════════════════════════════════════ */}
      {activeTab === 1 && (
        <Stack spacing={1.5}>
          {participantGroups.length === 0 ? (
            <Paper 
              variant="outlined" 
              sx={{ 
                p: 5, 
                textAlign: 'center', 
                borderStyle: 'dashed', 
                borderWidth: 1.5,
                borderColor: 'divider',
                bgcolor: 'background.paper', 
                borderRadius: 2.5 
              }}
            >
              <PersonIcon sx={{ fontSize: 44, color: 'text.secondary', mb: 1, opacity: 0.6 }} />
              <Typography variant="body1" color="text.secondary" sx={{ fontWeight: 700, mb: 0.5 }}>
                Aún no participas en otras pollas
              </Typography>
              <Typography variant="body2" color="text.secondary" sx={{ fontSize: '0.82rem', mb: 2 }}>
                Cuando abras el enlace público de una polla compartida, podrás vincular tu cuenta a tu número de turno para seguir tus pagos desde aquí.
              </Typography>
            </Paper>
          ) : (
            participantGroups.map((group) => {
              const currentTurn = group.settings.currentTurn || 1;
              const recipient = group.participants.find(p => p.turnNumber === currentTurn);
              const recipientName = recipient ? getParticipantName(recipient) : "Sin asignar";
              const recipientBank = recipient?.members?.find(m => m.bankDetails)?.bankDetails || recipient?.members?.[0]?.bankDetails || "";

              // Buscar todos los turnos del usuario actual en esta polla (Soporte Multi-Turno)
              const myParticipants = group.participants.filter(p => 
                p.userId === currentUser?.uid || 
                p.members?.some(m => m.userId === currentUser?.uid)
              );

              const myTurnNumbers = myParticipants.map(p => p.turnNumber).sort((a, b) => a - b);
              const isMyTurnToReceive = myTurnNumbers.includes(currentTurn);

              const myParticipant = myParticipants[0];
              let isMyTurnPaid = false;
              let myMemberIndex: number | undefined = undefined;
              let myMemberName = "";
              let myReceipt: any = null;
              let myQuota = group.settings.quotaAmount;
              let myPrimaryParticipant = myParticipant;
              const myExtraSlots: { participantId: string; memberIndex?: number }[] = [];

              if (myParticipants.length > 0) {
                const mySlots: { p: typeof myParticipant; memberIndex?: number; name: string; isPaid: boolean; receipt: any; quota: number }[] = [];
                myParticipants.forEach(p => {
                  if (p.type === 'shared') {
                    p.members.forEach((m, idx) => {
                      if (m.userId === currentUser?.uid) {
                        mySlots.push({
                          p,
                          memberIndex: idx,
                          name: m.name,
                          isPaid: m.paymentHistory?.[currentTurn] || false,
                          receipt: m.paymentReceipts?.[currentTurn],
                          quota: Math.floor(group.settings.quotaAmount / (p.members.length || 2))
                        });
                      }
                    });
                  } else {
                    mySlots.push({
                      p,
                      memberIndex: undefined,
                      name: p.members[0]?.name || "Participante",
                      isPaid: p.paymentHistory?.[currentTurn] || false,
                      receipt: p.paymentReceipts?.[currentTurn],
                      quota: group.settings.quotaAmount
                    });
                  }
                });

                const unpaidSlots = mySlots.filter(s => !s.isPaid);
                const activeSlot = unpaidSlots[0] || mySlots[0];
                isMyTurnPaid = unpaidSlots.length === 0;
                myQuota = (unpaidSlots.length > 0 ? unpaidSlots : mySlots).reduce((acc, s) => acc + s.quota, 0);

                if (activeSlot) {
                  myPrimaryParticipant = activeSlot.p;
                  myMemberIndex = activeSlot.memberIndex;
                  myMemberName = activeSlot.name;
                  myReceipt = activeSlot.receipt;
                }
                unpaidSlots.slice(1).forEach(s => {
                  myExtraSlots.push({ participantId: s.p.id, memberIndex: s.memberIndex });
                });
              }

              return (
                <Paper 
                  key={group.id} 
                  onClick={() => onSelect(group.id)} 
                  sx={{ 
                    p: 2,
                    cursor: 'pointer', 
                    transition: 'all 0.15s ease', 
                    borderRadius: 2.5,
                    border: 1,
                    borderColor: isMyTurnPaid ? 'secondary.main' : 'divider',
                    bgcolor: 'background.paper',
                    boxShadow: 'none',
                    '&:hover': { 
                      borderColor: 'secondary.main',
                      bgcolor: 'surface.muted'
                    },
                    '&:active': { transform: 'scale(0.99)' }
                  }}
                >
                  {/* Cabecera */}
                  <Stack direction="row" justifyContent="space-between" alignItems="flex-start" sx={{ mb: 1.5 }}>
                    <Box>
                      <Typography variant="subtitle1" sx={{ fontWeight: 800, lineHeight: 1.2, color: 'text.primary', fontSize: '0.98rem' }}>
                        {group.settings.groupName}
                      </Typography>
                      <Typography variant="caption" color="text.secondary" sx={{ fontWeight: 600, display: 'block', mt: 0.25 }}>
                        Turno #{currentTurn} • Frecuencia {FREQUENCY_LABELS[group.settings.frequency] || group.settings.frequency}
                      </Typography>
                    </Box>

                    {/* Estado del Participante */}
                    {isMyTurnToReceive ? (
                      <Chip 
                        icon={<CelebrationIcon sx={{ fontSize: '14px !important' }} />}
                        label="¡Te toca recibir!" 
                        size="small" 
                        sx={{ 
                          bgcolor: 'surface.paid', 
                          color: 'secondary.main', 
                          fontWeight: 800, 
                          borderRadius: 1.5,
                          '& .MuiChip-icon': { color: 'secondary.main' }
                        }} 
                      />
                    ) : isMyTurnPaid ? (
                      <Chip 
                        icon={<CheckCircleIcon sx={{ fontSize: '14px !important' }} />}
                        label="Tu cuota: Pagada" 
                        size="small" 
                        sx={{ 
                          bgcolor: 'surface.paid', 
                          color: 'secondary.main', 
                          fontWeight: 800, 
                          borderRadius: 1.5,
                          '& .MuiChip-icon': { color: 'secondary.main' }
                        }} 
                      />
                    ) : (
                      <Chip 
                        icon={<PendingIcon sx={{ fontSize: '14px !important' }} />}
                        label="Tu cuota: Pendiente" 
                        size="small" 
                        sx={{ 
                          bgcolor: 'surface.pending', 
                          color: 'warning.main', 
                          fontWeight: 800, 
                          borderRadius: 1.5,
                          '& .MuiChip-icon': { color: 'warning.main' }
                        }} 
                      />
                    )}
                  </Stack>

                  {/* Beneficiario del Turno Actual */}
                  <Box sx={{ 
                    bgcolor: 'surface.muted', 
                    p: 1.5, 
                    borderRadius: 2, 
                    border: 1, 
                    borderColor: 'divider',
                    mb: 1.5
                  }}>
                    <Stack direction="row" justifyContent="space-between" alignItems="center">
                      <Box sx={{ minWidth: 0, flex: 1, pr: 1 }}>
                        <Typography variant="caption" color="text.secondary" sx={{ fontSize: '0.65rem', fontWeight: 800, letterSpacing: '0.04em', display: 'block' }}>
                          BENEFICIARIO DE ESTE TURNO:
                        </Typography>
                        <Typography variant="body2" sx={{ fontWeight: 800, color: 'text.primary', fontSize: '0.9rem' }}>
                          {recipientName}
                        </Typography>
                      </Box>

                      {recipientBank && (
                        <Button
                          size="small"
                          variant="outlined"
                          startIcon={<ContentCopyIcon sx={{ fontSize: '13px !important' }} />}
                          onClick={(e) => handleCopyBank(recipientBank, e)}
                          sx={{
                            minHeight: 36,
                            fontSize: '0.72rem',
                            fontWeight: 700,
                            borderRadius: 1.5,
                            borderColor: 'divider',
                            color: 'text.primary',
                            bgcolor: 'background.paper',
                            whiteSpace: 'nowrap'
                          }}
                        >
                          Copiar Cuenta
                        </Button>
                      )}
                    </Stack>
                  </Box>

                  {/* Acciones de Pago y Comprobante (P2P) */}
                  {!isMyTurnToReceive && myParticipant && (
                    <Box sx={{ mb: 1.5 }}>
                      {isMyTurnPaid ? (
                        <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', p: 1, bgcolor: 'surface.paid', borderRadius: 1.5 }}>
                          <Typography variant="caption" sx={{ fontWeight: 800, color: 'secondary.main', display: 'flex', alignItems: 'center', gap: 0.5 }}>
                            <CheckCircleIcon sx={{ fontSize: 15 }} /> Tu cuota está confirmada
                          </Typography>
                          {myReceipt?.receiptUrl && (
                            <Button
                              size="small"
                              variant="text"
                              onClick={(e) => {
                                e.stopPropagation();
                                window.open(myReceipt.receiptUrl, '_blank');
                              }}
                              sx={{ fontSize: '0.72rem', fontWeight: 700, color: 'secondary.main', p: 0.25 }}
                            >
                              Ver comprobante
                            </Button>
                          )}
                        </Box>
                      ) : myReceipt?.status === 'in_review' ? (
                        <Box sx={{ p: 1, bgcolor: 'surface.pending', borderRadius: 1.5, border: 1, borderColor: 'warning.main', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                          <Typography variant="caption" sx={{ fontWeight: 800, color: 'warning.main', display: 'flex', alignItems: 'center', gap: 0.5 }}>
                            <PendingIcon sx={{ fontSize: 14 }} /> Comprobante en revisión
                          </Typography>
                          <Button
                            size="small"
                            variant="text"
                            onClick={(e) => {
                              e.stopPropagation();
                              window.open(myReceipt.receiptUrl, '_blank');
                            }}
                            sx={{ fontSize: '0.72rem', fontWeight: 700, color: 'warning.main', p: 0.25 }}
                          >
                            Ver comprobante
                          </Button>
                        </Box>
                      ) : myReceipt?.status === 'rejected' ? (
                        <Box sx={{ p: 1.25, bgcolor: 'surface.overdue', borderRadius: 1.5, border: 1, borderColor: 'error.main' }}>
                          <Typography variant="caption" sx={{ fontWeight: 800, color: 'error.main', display: 'block', mb: 0.5 }}>
                            ❌ Comprobante rechazado: {myReceipt.rejectionReason || 'Verifica los datos'}
                          </Typography>
                          <Button
                            fullWidth
                            size="small"
                            variant="contained"
                            color="error"
                            startIcon={<UploadIcon sx={{ fontSize: '15px !important' }} />}
                            onClick={(e) => {
                              e.stopPropagation();
                              setUploadModal({
                                open: true,
                                pollaId: group.id,
                                turnNumber: currentTurn,
                                participantId: myPrimaryParticipant.id,
                                participantName: myMemberName,
                                quotaAmount: myQuota,
                                recipientName,
                                recipientBankDetails: recipientBank,
                                memberIndex: myMemberIndex,
                                extraSlots: myExtraSlots
                              });
                            }}
                            sx={{ fontWeight: 800, fontSize: '0.75rem', borderRadius: 1.5, minHeight: 36 }}
                          >
                            Subir nuevo comprobante
                          </Button>
                        </Box>
                      ) : (
                        <Button
                          fullWidth
                          size="small"
                          variant="contained"
                          color="secondary"
                          startIcon={<UploadIcon sx={{ fontSize: '16px !important' }} />}
                          onClick={(e) => {
                            e.stopPropagation();
                            setUploadModal({
                              open: true,
                              pollaId: group.id,
                              turnNumber: currentTurn,
                              participantId: myPrimaryParticipant.id,
                              participantName: myMemberName,
                              quotaAmount: myQuota,
                              recipientName,
                              recipientBankDetails: recipientBank,
                              memberIndex: myMemberIndex,
                              extraSlots: myExtraSlots
                            });
                          }}
                          sx={{
                            fontWeight: 800,
                            fontSize: '0.8rem',
                            borderRadius: 1.5,
                            minHeight: 40
                          }}
                        >
                          Pagar y Adjuntar Comprobante
                        </Button>
                      )}
                    </Box>
                  )}

                  {/* Resumen de tu participación */}
                  <Stack direction="row" justifyContent="space-between" alignItems="center">
                    <Stack direction="row" spacing={1}>
                      {myTurnNumbers.length > 0 && (
                        <Chip 
                          label={myTurnNumbers.length > 1 ? `Tus turnos: #${myTurnNumbers.join(', #')}` : `Tu turno: #${myTurnNumbers[0]}`} 
                          size="small" 
                          sx={{ 
                            height: 22, 
                            fontSize: '0.68rem', 
                            fontWeight: 700, 
                            bgcolor: 'surface.muted', 
                            borderRadius: 1.5 
                          }} 
                        />
                      )}
                      <Chip 
                        label={`Cuota: ${formatCurrency(myQuota)}`} 
                        size="small" 
                        sx={{ 
                          height: 22, 
                          fontSize: '0.68rem', 
                          fontWeight: 700, 
                          bgcolor: 'surface.muted', 
                          borderRadius: 1.5 
                        }} 
                      />
                    </Stack>

                    <Typography variant="caption" sx={{ fontWeight: 700, color: 'secondary.main', display: 'flex', alignItems: 'center', gap: 0.25 }}>
                      Ver detalle <OpenInNewIcon sx={{ fontSize: 13 }} />
                    </Typography>
                  </Stack>
                </Paper>
              );
            })
          )}
        </Stack>
      )}

      {/* Footer informativo */}
      <AppFooter sx={{ mt: 3, mb: 4 }} />

      {/* ─── Botón Flotante para Crear Polla (Solo en Tab Administro) ─── */}
      {activeTab === 0 && (
        <Fab 
          color="secondary"
          aria-label="crear"
          sx={{ 
            position: 'fixed', 
            bottom: 24, 
            right: 20, 
            bgcolor: 'secondary.main', 
            color: '#FFFFFF',
            borderRadius: 2.5, 
            width: 52,
            height: 52,
            boxShadow: '0 4px 14px rgba(5, 150, 105, 0.4)',
            '&:hover': { bgcolor: '#047857' }
          }} 
          onClick={() => setOpen(true)}
        >
          <AddIcon sx={{ fontSize: 26 }} />
        </Fab>
      )}

      {/* ─── Diálogo Crear Polla ─── */}
      <Dialog 
        open={open} 
        onClose={() => setOpen(false)} 
        fullWidth 
        maxWidth="xs" 
        PaperProps={{ sx: { borderRadius: 2.5, bgcolor: 'background.paper' } }}
      >
        <DialogTitle sx={{ pt: 2.5, fontWeight: 900 }}>Crear Nueva Polla</DialogTitle>
        <DialogContent>
          <Stack spacing={2} sx={{ mt: 1 }}>
            <TextField 
              label="Nombre del Grupo" 
              fullWidth 
              size="small"
              placeholder="Ej: Polla Amigos, Familia..."
              value={form.groupName} 
              onChange={e => setForm({...form, groupName: e.target.value})} 
              inputProps={{ style: { fontSize: '16px' } }}
            />
            
            <TextField 
              label="Monto de la Cuota" 
              type="text" 
              fullWidth 
              size="small"
              value={form.quotaAmount === 0 ? '' : new Intl.NumberFormat('es-CL').format(form.quotaAmount)} 
              onChange={(e) => {
                const rawValue = e.target.value.replace(/\./g, '');
                if (rawValue === '') {
                  setForm({ ...form, quotaAmount: 0 });
                } else if (/^\d*$/.test(rawValue)) {
                  setForm({ ...form, quotaAmount: Number(rawValue) });
                }
              }}
              inputProps={{ style: { fontSize: '16px' } }}
              InputProps={{ 
                startAdornment: <InputAdornment position="start"><Typography sx={{ color: 'text.secondary', fontWeight: 700 }}>$</Typography></InputAdornment> 
              }} 
            />

            <FormControl fullWidth size="small">
              <InputLabel>Frecuencia de Pago</InputLabel>
              <Select 
                label="Frecuencia de Pago" 
                value={form.frequency} 
                onChange={e => setForm({...form, frequency: e.target.value as Frequency})}
                sx={{ fontSize: '16px' }}
              >
                <MenuItem value="biweekly">Quincenal (Día 15 y Fin de mes)</MenuItem>
                <MenuItem value="monthly">Mensual (Fin de mes)</MenuItem>
              </Select>
            </FormControl>

            {form.frequency === 'biweekly' ? (
              <Box sx={{ bgcolor: 'surface.muted', p: 1.5, borderRadius: 2, border: 1, borderColor: 'divider' }}>
                <Typography variant="caption" color="text.secondary" sx={{ display:'block', mb: 1, fontWeight: 700 }}>
                  DÍAS DE GRACIA (TOLERANCIA)
                </Typography>
                <Grid container spacing={1.5}>
                  <Grid item xs={6}>
                    <TextField 
                      label="Quincena (15)" 
                      helperText="Días tras el 15"
                      type="number" 
                      fullWidth 
                      size="small"
                      value={form.graceDays1 || ''} 
                      onChange={(e) => setForm({ ...form, graceDays1: Number(e.target.value) })}
                      inputProps={{ style: { fontSize: '16px' } }}
                      InputProps={{ endAdornment: <InputAdornment position="end"><TimerIcon fontSize="small" /></InputAdornment> }}
                    />
                  </Grid>
                  <Grid item xs={6}>
                    <TextField 
                      label="Fin de Mes" 
                      helperText="Días tras fin mes"
                      type="number" 
                      fullWidth 
                      size="small"
                      value={form.graceDays2 || ''} 
                      onChange={(e) => setForm({ ...form, graceDays2: Number(e.target.value) })}
                      inputProps={{ style: { fontSize: '16px' } }}
                      InputProps={{ endAdornment: <InputAdornment position="end"><TimerIcon fontSize="small" /></InputAdornment> }}
                    />
                  </Grid>
                </Grid>
              </Box>
            ) : (
              <TextField 
                label="Días de Gracia" 
                helperText="Días para pagar tras el vencimiento"
                type="number" 
                fullWidth 
                size="small"
                value={form.graceDays1 || ''} 
                onChange={(e) => setForm({ ...form, graceDays1: Number(e.target.value) })}
                inputProps={{ style: { fontSize: '16px' } }}
                InputProps={{
                  startAdornment: <InputAdornment position="start"><TimerIcon sx={{ color: 'text.secondary' }} /></InputAdornment>,
                }} 
              />
            )}

            <TextField 
              label="Fecha de Inicio" 
              type="date" 
              fullWidth 
              size="small"
              value={form.startDate} 
              onChange={e => setForm({...form, startDate: e.target.value})} 
              InputLabelProps={{ shrink: true }} 
              inputProps={{ style: { fontSize: '16px' } }}
            />
          </Stack>
        </DialogContent>
        <DialogActions sx={{ p: 2, pt: 0.5 }}>
          <Button onClick={() => setOpen(false)} color="inherit" sx={{ fontWeight: 700, minHeight: 44 }}>Cancelar</Button>
          <Button 
            variant="contained" 
            color="secondary"
            sx={{ fontWeight: 700, minHeight: 44, px: 2.5, borderRadius: 2 }}
            onClick={() => { 
              if (form.groupName.trim()) { 
                const realTurn = calculateCurrentTurnFromDate(form);
                const finalForm = { ...form, currentTurn: realTurn };
                onCreate(finalForm); 
                setOpen(false); 
              } 
            }}
          >
            Crear Grupo
          </Button>
        </DialogActions>
      </Dialog>
      
      {/* ─── Diálogo Confirmar Eliminación ─── */}
      <Dialog 
        open={!!deleteId} 
        onClose={() => setDeleteId(null)} 
        PaperProps={{ sx: { borderRadius: 2.5, bgcolor: 'background.paper' } }}
      >
        <DialogTitle sx={{ fontWeight: 900 }}>¿Eliminar este grupo?</DialogTitle>
        <DialogContent>
          <Typography variant="body2" color="text.secondary">
            Esta acción eliminará el grupo permanentemente junto con todo su historial.
          </Typography>
        </DialogContent>
        <DialogActions sx={{ p: 2 }}>
          <Button onClick={() => setDeleteId(null)} color="inherit" sx={{ fontWeight: 700, minHeight: 44 }}>Cancelar</Button>
          <Button 
            variant="contained" 
            color="error" 
            sx={{ fontWeight: 700, borderRadius: 2, minHeight: 44 }}
            onClick={() => { 
              if (deleteId) { 
                onDelete(deleteId); 
                setDeleteId(null); 
              } 
            }}
          >
            Eliminar Grupo
          </Button>
        </DialogActions>
      </Dialog>

      {/* ─── Modal de Perfil Bancario ─── */}
      <UserProfileDialog 
        open={profileOpen} 
        onClose={() => setProfileOpen(false)} 
        user={currentUser || null} 
      />

      {/* ─── Modal de Subida de Comprobante (P2P) ─── */}
      {uploadModal && (
        <UploadReceiptDialog
          open={uploadModal.open}
          onClose={() => setUploadModal(null)}
          pollaId={uploadModal.pollaId}
          turnNumber={uploadModal.turnNumber}
          participantId={uploadModal.participantId}
          participantName={uploadModal.participantName}
          quotaAmount={uploadModal.quotaAmount}
          recipientName={uploadModal.recipientName}
          recipientBankDetails={uploadModal.recipientBankDetails}
          memberIndex={uploadModal.memberIndex}
          extraSlots={uploadModal.extraSlots}
          onSuccess={() => {
            setCopyFeedback("¡Comprobante enviado exitosamente! Quedó en revisión.");
          }}
        />
      )}

      {/* Snackbar feedback copiado */}
      <Snackbar
        open={!!copyFeedback}
        autoHideDuration={2000}
        onClose={() => setCopyFeedback("")}
        anchorOrigin={{ vertical: "bottom", horizontal: "center" }}
      >
        <Alert severity="success" sx={{ borderRadius: 2, fontWeight: 700 }}>
          {copyFeedback}
        </Alert>
      </Snackbar>
    </Container>
  );
};

export default ListView;
