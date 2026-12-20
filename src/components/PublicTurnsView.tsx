import React, { useEffect, useState } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { doc, onSnapshot } from 'firebase/firestore';
import { db, auth, onAuthStateChanged, loginWithGoogle, User } from '@/firebase';
import { PollaGroup, UserProfile, LinkRequest } from '@/types';
import { calculatePaymentDate, formatDateReadable, getParticipantName, formatCurrency, normalizeParticipantName } from '@/utils/helpers';
import { 
  Box, 
  Container, 
  Typography, 
  CircularProgress, 
  Chip, 
  Paper, 
  Stack, 
  IconButton,
  Button,
  Dialog,
  DialogTitle,
  DialogContent,
  DialogActions,
  RadioGroup,
  Radio,
  FormControlLabel,
  Snackbar,
  Alert
} from '@mui/material';
import { 
  Groups as GroupIcon,
  AttachMoney as MoneyIcon,
  DarkMode as DarkModeIcon,
  LightMode as LightModeIcon,
  SettingsBrightness as AutoModeIcon,
  Celebration as CelebrationIcon,
  Link as LinkIcon,
  ArrowForward as ArrowForwardIcon,
  HourglassEmpty as PendingIcon,
  Cancel as CancelIcon
} from '@mui/icons-material';
import { useThemeMode } from '@/theme/ThemeContext';
import { AppFooter } from './AppFooter';
import { PollaService, UserService, isUserAdminOfPolla } from '@/services/firestore';

const SLOT_SEPARATOR = "::";

const PublicTurnsView = () => {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const [group, setGroup] = useState<PollaGroup | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const { themePreference, effectiveMode, toggleNextMode } = useThemeMode();

  // Estado de Autenticación & P2P Onboarding
  const [authUser, setAuthUser] = useState<User | null>(null);
  const [userProfile, setUserProfile] = useState<UserProfile | null>(null);
  const [myLinkRequest, setMyLinkRequest] = useState<LinkRequest | null>(null);
  const [showGuestModal, setShowGuestModal] = useState(false);
  const [linkDialogOpen, setLinkDialogOpen] = useState(false);
  const [selectedSlot, setSelectedSlot] = useState<{ participantId: string; memberIndex?: number } | null>(null);
  const [isLinking, setIsLinking] = useState(false);
  const [isCancelingRequest, setIsCancelingRequest] = useState(false);
  const [feedback, setFeedback] = useState<{ message: string; severity: 'success' | 'error' | 'info' }>({
    message: "",
    severity: "success"
  });

  // Escuchar estado de sesión y asegurar perfil de usuario en Firestore
  useEffect(() => {
    if (!auth) return;
    const unsubscribe = onAuthStateChanged(auth, async (user: User | null) => {
      setAuthUser(user);
      if (user) {
        setShowGuestModal(false);
        await UserService.ensureUserProfile(user);
        const profile = await UserService.getUserProfile(user.uid);
        setUserProfile(profile);
      } else {
        setUserProfile(null);
        setMyLinkRequest(null);
      }
    });
    return () => unsubscribe();
  }, []);

  // Suscripción en tiempo real a la polla pública
  useEffect(() => {
    if (!id) return;
    setLoading(true);
    const docRef = doc(db, "pollas", id);
    const unsubscribe = onSnapshot(
      docRef,
      (docSnap) => {
        if (docSnap.exists()) {
          const data = docSnap.data();
          const adminId = data.adminId || data.userId;
          const rawAdminIds: string[] = Array.isArray(data.adminIds) ? data.adminIds : [];
          const adminEmails: string[] = Array.isArray(data.adminEmails)
            ? data.adminEmails.map((e: string) => (e || "").trim().toLowerCase()).filter(Boolean)
            : [];
          const groupData: PollaGroup = {
            id: docSnap.id,
            createdAt: data.createdAt?.toMillis ? data.createdAt.toMillis() : Date.now(),
            adminId,
            adminIds: Array.from(new Set([...(adminId ? [adminId] : []), ...rawAdminIds])),
            adminEmails,
            admins: Array.isArray(data.admins) ? data.admins : [],
            participantUserIds: Array.isArray(data.participantUserIds) ? data.participantUserIds : [],
            settings: data.settings,
            participants: data.participants || []
          };
          setGroup(groupData);
          setError("");
        } else {
          setGroup(null);
          setError("No encontramos este grupo. Verifica el enlace compartido.");
        }
        setLoading(false);
      },
      (err) => {
        console.error("Error escuchando polla pública:", err);
        setError("Error cargando el grupo. Puede que sea privado o el enlace esté mal.");
        setLoading(false);
      }
    );

    return () => unsubscribe();
  }, [id]);

  // Suscripción en tiempo real a la solicitud de vinculación del usuario actual
  useEffect(() => {
    if (!id || !authUser) {
      setMyLinkRequest(null);
      return;
    }
    const unsubscribe = PollaService.subscribeToMyLinkRequest(id, authUser.uid, (req) => {
      setMyLinkRequest(req);
    });
    return () => unsubscribe();
  }, [id, authUser]);

  // Mostrar modal de invitación a espectadores no logueados tras cargar
  useEffect(() => {
    if (!loading && group && !authUser) {
      const storageKey = `guest_modal_dismissed_${group.id}`;
      const wasDismissed = sessionStorage.getItem(storageKey);
      if (!wasDismissed) {
        const timer = setTimeout(() => {
          setShowGuestModal(true);
        }, 800);
        return () => clearTimeout(timer);
      }
    }
  }, [loading, group, authUser]);

  const handleDismissGuestModal = () => {
    setShowGuestModal(false);
    if (group) {
      sessionStorage.setItem(`guest_modal_dismissed_${group.id}`, 'true');
    }
  };

  const handleLoginFromModal = async () => {
    try {
      await loginWithGoogle();
      setShowGuestModal(false);
    } catch (e) {
      console.error("Error iniciando sesión:", e);
    }
  };

  const isPollaAdmin = isUserAdminOfPolla(group, authUser?.uid, authUser?.email);

  // Determinar si el usuario logueado ya está vinculado en esta polla
  const isUserLinked = Boolean(
    authUser && group && (
      group.participantUserIds?.includes(authUser.uid) ||
      group.participants.some(p => 
        p.userId === authUser.uid || 
        p.members?.some(m => m.userId === authUser.uid)
      )
    )
  );

  // Solicitar vinculación (o vincular directamente si ya es admin de esta polla)
  const handleConfirmLink = async () => {
    if (!group || !authUser || !selectedSlot) return;

    setIsLinking(true);
    try {
      if (isPollaAdmin) {
        const result = await PollaService.linkUserToParticipant(
          group.id,
          selectedSlot.participantId,
          {
            uid: authUser.uid,
            email: authUser.email || "",
            name: authUser.displayName || "",
            phone: userProfile?.phone || "",
            bankDetails: userProfile?.bankDetails || ""
          },
          selectedSlot.memberIndex,
          true
        );

        if (result.linkedTurns.length > 1) {
          setFeedback({
            message: `¡Vinculado con éxito a todos tus turnos (#${result.linkedTurns.join(', #')})!`,
            severity: 'success'
          });
        } else {
          setFeedback({
            message: `¡Te has vinculado exitosamente al Turno #${result.linkedTurns[0] || ''}!`,
            severity: 'success'
          });
        }
      } else {
        const createdReq = await PollaService.requestLinkToParticipant(
          group.id,
          selectedSlot.participantId,
          {
            uid: authUser.uid,
            email: authUser.email || "",
            name: userProfile?.displayName || authUser.displayName || "",
            photoUrl: authUser.photoURL || undefined,
            phone: userProfile?.phone || "",
            bankDetails: userProfile?.bankDetails || ""
          },
          selectedSlot.memberIndex
        );

        setFeedback({
          message: `¡Solicitud enviada! El administrador deberá confirmar que eres ${createdReq.targetName}.`,
          severity: 'success'
        });
      }

      setLinkDialogOpen(false);
      setSelectedSlot(null);
    } catch (err) {
      console.error("Error vinculando cuenta:", err);
      setFeedback({
        message: "No pudimos enviar tu solicitud de vinculación. Intenta nuevamente.",
        severity: 'error'
      });
    } finally {
      setIsLinking(false);
    }
  };

  const handleCancelRequest = async () => {
    if (!group || !authUser) return;
    setIsCancelingRequest(true);
    try {
      await PollaService.cancelLinkRequest(group.id, authUser.uid);
      setFeedback({ message: "Solicitud de vinculación cancelada.", severity: 'info' });
    } catch (err) {
      console.error("Error cancelando solicitud:", err);
      setFeedback({ message: "No se pudo cancelar la solicitud.", severity: 'error' });
    } finally {
      setIsCancelingRequest(false);
    }
  };

  if (loading) {
    return (
      <Box sx={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', flexDirection: 'column', gap: 2, bgcolor: 'background.default' }}>
        <CircularProgress size={38} color="secondary" />
        <Typography variant="body2" color="text.secondary" sx={{ fontWeight: 600 }}>Cargando calendario...</Typography>
      </Box>
    );
  }

  if (error || !group) {
    return (
      <Container maxWidth="xs" sx={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', textAlign: 'center' }}>
        <Paper sx={{ p: 3.5, borderRadius: 2.5, border: 1, borderColor: 'divider', bgcolor: 'background.paper' }}>
          <Typography variant="h3" sx={{ mb: 1 }}>😕</Typography>
          <Typography variant="h6" sx={{ fontWeight: 800 }} gutterBottom>Enlace no disponible</Typography>
          <Typography color="text.secondary" variant="body2">{error}</Typography>
        </Paper>
      </Container>
    );
  }

  const { settings, participants } = group;
  const sortedParticipants = [...participants].sort((a, b) => a.turnNumber - b.turnNumber);

  // Agrupar integrantes únicos por nombre normalizado para que quien tiene varios números
  // aparezca una sola vez mostrando todos sus turnos (ej. "Pedro — Turnos #2, #8")
  const groupedLinkOptions = (() => {
    const byKey = new Map<string, {
      key: string;
      displayName: string;
      firstSlot: { participantId: string; memberIndex?: number };
      turns: { turnNumber: number; isShared: boolean }[];
      allLinkedToOther: boolean;
      anyLinkedToOther: boolean;
    }>();

    sortedParticipants.forEach((p) => {
      if (p.type === 'shared') {
        p.members.forEach((m, idx) => {
          const displayName = (m.name || `Miembro ${idx + 1}`).trim();
          const norm = normalizeParticipantName(displayName) || `${p.id}_${idx}`;
          const linkedToOther = Boolean(m.userId && m.userId !== authUser?.uid);
          const existing = byKey.get(norm);
          if (existing) {
            if (!existing.turns.some(t => t.turnNumber === p.turnNumber && t.isShared)) {
              existing.turns.push({ turnNumber: p.turnNumber, isShared: true });
            }
            const wasAllLinked = existing.allLinkedToOther;
            existing.allLinkedToOther = existing.allLinkedToOther && linkedToOther;
            existing.anyLinkedToOther = existing.anyLinkedToOther || linkedToOther;
            if (!linkedToOther && wasAllLinked) {
              existing.firstSlot = { participantId: p.id, memberIndex: idx };
            }
          } else {
            byKey.set(norm, {
              key: norm,
              displayName,
              firstSlot: { participantId: p.id, memberIndex: idx },
              turns: [{ turnNumber: p.turnNumber, isShared: true }],
              allLinkedToOther: linkedToOther,
              anyLinkedToOther: linkedToOther
            });
          }
        });
      } else {
        const displayName = (p.members?.[0]?.name || getParticipantName(p) || `Turno #${p.turnNumber}`).trim();
        const norm = normalizeParticipantName(displayName) || p.id;
        const linkedToOther = Boolean(p.userId && p.userId !== authUser?.uid);
        const existing = byKey.get(norm);
        if (existing) {
          if (!existing.turns.some(t => t.turnNumber === p.turnNumber && !t.isShared)) {
            existing.turns.push({ turnNumber: p.turnNumber, isShared: false });
          }
          const wasAllLinked = existing.allLinkedToOther;
          existing.allLinkedToOther = existing.allLinkedToOther && linkedToOther;
          existing.anyLinkedToOther = existing.anyLinkedToOther || linkedToOther;
          if (!linkedToOther && wasAllLinked) {
            existing.firstSlot = { participantId: p.id, memberIndex: undefined };
          }
        } else {
          byKey.set(norm, {
            key: norm,
            displayName,
            firstSlot: { participantId: p.id, memberIndex: undefined },
            turns: [{ turnNumber: p.turnNumber, isShared: false }],
            allLinkedToOther: linkedToOther,
            anyLinkedToOther: linkedToOther
          });
        }
      }
    });

    return Array.from(byKey.values());
  })();

  return (
    <Box sx={{ minHeight: '100vh', bgcolor: 'background.default', pb: 6 }}>
      {/* ─── Header Público ─── */}
      <Box sx={{ 
        bgcolor: 'background.paper', 
        py: 1.5, 
        px: 2.5, 
        borderBottom: 1, 
        borderColor: 'divider', 
        display: 'flex', 
        alignItems: 'center', 
        justifyContent: 'space-between'
      }}>
        <Stack direction="row" alignItems="center" spacing={1.25}>
          <Box component="img" src="/logo.png" sx={{ width: 30, height: 30 }} />
          <Typography variant="subtitle1" sx={{ fontWeight: 900, letterSpacing: '-0.5px' }}>
            <Box component="span" sx={{ color: 'accent.main' }}>Admin</Box>
            <Box component="span" sx={{ color: 'secondary.main' }}>Polla</Box>
          </Typography>
        </Stack>

        <Stack direction="row" spacing={1} alignItems="center">
          {authUser ? (
            <Button
              size="small"
              variant="outlined"
              onClick={() => navigate('/')}
              sx={{
                fontSize: '0.75rem',
                fontWeight: 700,
                minHeight: 40,
                borderRadius: 2,
                borderColor: 'divider',
                color: 'text.primary'
              }}
            >
              Mis Pollas
            </Button>
          ) : (
            <Button
              size="small"
              variant="contained"
              color="secondary"
              onClick={() => loginWithGoogle()}
              sx={{
                fontSize: '0.75rem',
                fontWeight: 700,
                minHeight: 40,
                borderRadius: 2,
                px: 1.5
              }}
            >
              Iniciar sesión
            </Button>
          )}

          <IconButton 
            size="small" 
            onClick={toggleNextMode}
            sx={{ 
              color: effectiveMode === 'dark' ? '#FBBF24' : 'text.secondary',
              bgcolor: 'surface.muted',
              border: 1,
              borderColor: 'divider',
              width: 40,
              height: 40,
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
        </Stack>
      </Box>

      <Container maxWidth="sm" sx={{ mt: 2.5, px: 2 }}>
        
        {/* ─── Banner de Vinculación / Estado P2P ─── */}
        {authUser && isUserLinked ? (
          <Paper 
            sx={{ 
              p: 2, 
              mb: 2.5, 
              borderRadius: 2.5, 
              bgcolor: 'surface.paid', 
              border: 1, 
              borderColor: 'secondary.main',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 1.5
            }}
            elevation={0}
          >
            <Box>
              <Typography variant="body2" sx={{ fontWeight: 800, color: 'secondary.main' }}>
                ✅ Tu cuenta está vinculada a esta polla
              </Typography>
              <Typography variant="caption" color="text.secondary">
                Puedes ver tus estados de pago y subir comprobantes desde tu panel.
              </Typography>
            </Box>
            <Button
              variant="contained"
              color="secondary"
              size="small"
              onClick={() => navigate('/')}
              endIcon={<ArrowForwardIcon fontSize="small" />}
              sx={{ fontWeight: 700, borderRadius: 2, minHeight: 44, whiteSpace: 'nowrap' }}
            >
              Ir al Panel
            </Button>
          </Paper>
        ) : authUser && myLinkRequest?.status === 'pending' ? (
          <Paper 
            sx={{ 
              p: 2, 
              mb: 2.5, 
              borderRadius: 2.5, 
              bgcolor: 'surface.pending', 
              border: 1, 
              borderColor: 'warning.main'
            }}
            elevation={0}
          >
            <Stack spacing={1.25}>
              <Stack direction="row" spacing={1} alignItems="center">
                <PendingIcon sx={{ color: 'warning.main', fontSize: 20 }} />
                <Typography variant="body2" sx={{ fontWeight: 800, color: 'text.primary' }}>
                  Solicitud de vinculación enviada
                </Typography>
              </Stack>
              <Typography variant="caption" color="text.secondary" sx={{ fontSize: '0.8rem', lineHeight: 1.4 }}>
                Solicitaste vincularte como <b>{myLinkRequest.targetName}</b> (Turno #{myLinkRequest.turnNumber}
                {myLinkRequest.relatedTurns && myLinkRequest.relatedTurns.length > 1
                  ? ` y #${myLinkRequest.relatedTurns.filter(t => t !== myLinkRequest.turnNumber).join(', #')}`
                  : ''}).
                El administrador revisará y confirmará tu cuenta pronto.
              </Typography>
              <Box>
                <Button
                  size="small"
                  variant="outlined"
                  color="inherit"
                  disabled={isCancelingRequest}
                  startIcon={<CancelIcon fontSize="small" />}
                  onClick={handleCancelRequest}
                  sx={{ fontWeight: 700, borderRadius: 1.5, minHeight: 40, borderColor: 'divider', bgcolor: 'background.paper' }}
                >
                  {isCancelingRequest ? "Cancelando..." : "Cancelar solicitud"}
                </Button>
              </Box>
            </Stack>
          </Paper>
        ) : authUser && myLinkRequest?.status === 'rejected' ? (
          <Paper 
            sx={{ 
              p: 2, 
              mb: 2.5, 
              borderRadius: 2.5, 
              bgcolor: 'surface.overdue', 
              border: 1, 
              borderColor: 'error.main'
            }}
            elevation={0}
          >
            <Stack spacing={1.25}>
              <Typography variant="body2" sx={{ fontWeight: 800, color: 'error.main' }}>
                ❌ Tu solicitud anterior no fue confirmada
              </Typography>
              <Typography variant="caption" color="text.secondary" sx={{ fontSize: '0.8rem' }}>
                El administrador rechazó la solicitud para <b>{myLinkRequest.targetName}</b>. Si elegiste otro turno por error, puedes volver a intentarlo.
              </Typography>
              <Box>
                <Button
                  variant="contained"
                  color="secondary"
                  size="small"
                  startIcon={<LinkIcon fontSize="small" />}
                  onClick={() => setLinkDialogOpen(true)}
                  sx={{ fontWeight: 700, borderRadius: 2, minHeight: 44 }}
                >
                  Solicitar otro Turno
                </Button>
              </Box>
            </Stack>
          </Paper>
        ) : authUser && !isUserLinked ? (
          <Paper 
            sx={{ 
              p: 2, 
              mb: 2.5, 
              borderRadius: 2.5, 
              bgcolor: 'surface.muted', 
              border: 1, 
              borderColor: 'divider',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 1.5,
              flexWrap: 'wrap'
            }}
            elevation={0}
          >
            <Box sx={{ flex: 1, minWidth: 180 }}>
              <Typography variant="body2" sx={{ fontWeight: 800, color: 'text.primary' }}>
                👋 ¿Eres participante de este grupo?
              </Typography>
              <Typography variant="caption" color="text.secondary">
                {isPollaAdmin
                  ? "Vincula tu cuenta a tu número de turno para seguir tus pagos."
                  : "Pide vincularte a tu turno; el administrador confirmará que eres tú."}
              </Typography>
            </Box>
            <Button
              variant="contained"
              color="secondary"
              size="small"
              startIcon={<LinkIcon fontSize="small" />}
              onClick={() => setLinkDialogOpen(true)}
              sx={{ fontWeight: 700, borderRadius: 2, minHeight: 44, whiteSpace: 'nowrap' }}
            >
              {isPollaAdmin ? "Vincular mi Turno" : "Solicitar Vinculación"}
            </Button>
          </Paper>
        ) : null}

        {/* ─── Hero Card del Grupo ─── */}
        <Paper 
          sx={{ 
            p: 2.5, 
            borderRadius: 2.5, 
            mb: 2.5, 
            border: 1, 
            borderColor: 'divider',
            bgcolor: 'background.paper',
            boxShadow: 'none'
          }}
        >
          <Stack spacing={1.5} alignItems="center" textAlign="center">
            <GroupIcon sx={{ fontSize: 36, color: 'secondary.main', bgcolor: 'surface.paid', p: 0.75, borderRadius: '50%' }} />
            <Box>
              <Typography variant="h5" sx={{ fontWeight: 800, color: 'text.primary' }}>
                {settings.groupName}
              </Typography>
              <Typography variant="caption" color="text.secondary" sx={{ fontWeight: 600, mt: 0.25, display: 'block' }}>
                Frecuencia: {settings.frequency === 'biweekly' ? 'Quincenal' : 'Mensual'}
              </Typography>
            </Box>

            <Stack direction="row" spacing={1} flexWrap="wrap" justifyContent="center">
              <Chip 
                label={`${participants.length} Participantes`} 
                size="small" 
                sx={{ bgcolor: 'surface.muted', fontWeight: 700, borderRadius: 1.5 }} 
              />
              <Chip 
                icon={<MoneyIcon sx={{ fontSize: '13px !important' }} />}
                label={`Meta: ${formatCurrency(settings.quotaAmount * participants.length)}`} 
                size="small"
                sx={{ bgcolor: 'surface.paid', color: 'secondary.main', fontWeight: 800, borderRadius: 1.5, '& .MuiChip-icon': { color: 'secondary.main' } }} 
              />
              <Chip 
                label={`Cuota: ${formatCurrency(settings.quotaAmount)} c/u`} 
                size="small" 
                variant="outlined"
                sx={{ fontWeight: 700, borderColor: 'divider', borderRadius: 1.5 }} 
              />
            </Stack>
          </Stack>
        </Paper>

        {/* ─── Calendario de Turnos ─── */}
        <Typography variant="h6" sx={{ mb: 1.5, px: 0.5, fontWeight: 800 }}>
          Calendario de Beneficiarios
        </Typography>

        <Paper 
          sx={{ 
            borderRadius: 2.5, 
            overflow: 'hidden', 
            border: 1, 
            borderColor: 'divider', 
            bgcolor: 'background.paper',
            boxShadow: 'none'
          }}
        >
          {sortedParticipants.map((p, idx) => {
            const paymentDate = calculatePaymentDate(settings, p.turnNumber);
            const isCurrent = p.turnNumber === settings.currentTurn;
            const isPast = p.turnNumber < settings.currentTurn;
            const hasDivider = idx < sortedParticipants.length - 1;
            const dayNumber = paymentDate.split('-')[2];
            const monthShort = formatDateReadable(paymentDate).split(' ')[1]?.toUpperCase() || "";

            return (
              <Box 
                key={p.id}
                sx={{
                  p: 1.5,
                  display: 'flex',
                  alignItems: 'center',
                  gap: 1.5,
                  bgcolor: isCurrent ? 'surface.paid' : 'transparent',
                  opacity: isPast ? 0.6 : 1,
                  borderBottom: hasDivider ? 1 : 0,
                  borderColor: 'divider',
                  borderLeft: isCurrent ? 3 : 0,
                  borderLeftColor: 'secondary.main'
                }}
              >
                {/* Caja de Fecha */}
                <Box 
                  sx={{ 
                    minWidth: 46, 
                    width: 46,
                    height: 46,
                    borderRadius: 1.5, 
                    border: 1, 
                    borderColor: isCurrent ? 'secondary.main' : 'divider',
                    bgcolor: isCurrent ? 'background.paper' : 'surface.muted',
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  <Typography 
                    variant="caption" 
                    sx={{ 
                      fontSize: '0.62rem', 
                      fontWeight: 900, 
                      lineHeight: 1, 
                      color: isCurrent ? 'secondary.main' : 'accent.main'
                    }}
                  >
                    {monthShort}
                  </Typography>
                  <Typography 
                    variant="h6" 
                    sx={{ 
                      fontWeight: 900, 
                      fontSize: '1.05rem', 
                      lineHeight: 1.1, 
                      color: isCurrent ? 'secondary.main' : 'text.primary',
                      mt: 0.2
                    }}
                  >
                    {dayNumber}
                  </Typography>
                </Box>

                {/* Info del Participante */}
                <Box sx={{ flex: 1, minWidth: 0 }}>
                  <Stack direction="row" spacing={0.75} alignItems="center" flexWrap="wrap">
                    <Typography 
                      variant="subtitle1" 
                      sx={{ 
                        fontWeight: 700, 
                        color: 'text.primary',
                        lineHeight: 1.2,
                        fontSize: '0.9rem'
                      }}
                    >
                      {getParticipantName(p)}
                    </Typography>
                    {isCurrent && (
                      <Chip 
                        label="LE TOCA AHORA" 
                        size="small" 
                        sx={{ 
                          height: 18, 
                          fontSize: '0.62rem', 
                          fontWeight: 800, 
                          bgcolor: 'secondary.main', 
                          color: '#FFFFFF',
                          borderRadius: 1
                        }} 
                      />
                    )}
                  </Stack>

                  <Stack direction="row" alignItems="center" spacing={0.75} sx={{ mt: 0.25 }}>
                    <Typography 
                      variant="caption" 
                      sx={{ 
                        fontWeight: 700, 
                        bgcolor: 'surface.muted', 
                        color: 'text.secondary', 
                        px: 0.75, 
                        py: 0.1, 
                        borderRadius: 1,
                        fontSize: '0.68rem'
                      }} 
                    >
                      Turno #{p.turnNumber}
                    </Typography>
                    {p.type === 'shared' && (
                      <Chip 
                        label="Compartido" 
                        size="small" 
                        variant="outlined" 
                        sx={{ height: 18, fontSize: '0.62rem', fontWeight: 600, borderColor: 'divider', borderRadius: 1 }} 
                      />
                    )}
                  </Stack>
                </Box>
              </Box>
            );
          })}
        </Paper>
        
        <AppFooter sx={{ mt: 3, mb: 2 }} />

      </Container>

      {/* ─── Modal de Bienvenida para Visitantes Invitados ─── */}
      <Dialog
        open={showGuestModal}
        onClose={handleDismissGuestModal}
        fullWidth
        maxWidth="xs"
        PaperProps={{
          sx: {
            borderRadius: 2.5,
            bgcolor: 'background.paper',
            p: 1
          }
        }}
      >
        <DialogTitle sx={{ fontWeight: 900, pb: 1, display: 'flex', alignItems: 'center', gap: 1 }}>
          <CelebrationIcon sx={{ color: 'secondary.main' }} />
          ¿Eres parte de esta polla?
        </DialogTitle>
        <DialogContent>
          <Typography variant="body2" color="text.secondary" sx={{ mb: 2, fontSize: '0.88rem' }}>
            Inicia sesión o crea tu cuenta gratis para solicitar vincularte a tu turno, ver datos de transferencia y registrar tus pagos fácilmente.
          </Typography>
          <Box sx={{ bgcolor: 'surface.muted', p: 1.5, borderRadius: 2, border: 1, borderColor: 'divider' }}>
            <Typography variant="caption" sx={{ fontWeight: 700, color: 'text.primary', display: 'block', mb: 0.5 }}>
              BENEFICIOS DE CREAR TU CUENTA:
            </Typography>
            <Typography variant="caption" color="text.secondary" sx={{ display: 'block' }}>
              • Revisa el estado de tus cuotas en tiempo real.
            </Typography>
            <Typography variant="caption" color="text.secondary" sx={{ display: 'block' }}>
              • Copia los datos bancarios del beneficiario en 1 toque.
            </Typography>
            <Typography variant="caption" color="text.secondary" sx={{ display: 'block' }}>
              • Sube tus comprobantes directo para que el admin los confirme.
            </Typography>
          </Box>
        </DialogContent>
        <DialogActions sx={{ p: 2, pt: 0.5, flexDirection: 'column', gap: 1 }}>
          <Button
            variant="contained"
            color="secondary"
            fullWidth
            onClick={handleLoginFromModal}
            sx={{ fontWeight: 800, minHeight: 48, borderRadius: 2 }}
          >
            Iniciar sesión con Google
          </Button>
          <Button
            color="inherit"
            fullWidth
            onClick={handleDismissGuestModal}
            sx={{ fontWeight: 700, minHeight: 44, color: 'text.secondary' }}
          >
            Solo quiero ver el calendario
          </Button>
        </DialogActions>
      </Dialog>

      {/* ─── Diálogo para Seleccionar Turno y Solicitar Vinculación ─── */}
      <Dialog
        open={linkDialogOpen}
        onClose={() => !isLinking && setLinkDialogOpen(false)}
        fullWidth
        maxWidth="xs"
        PaperProps={{
          sx: {
            borderRadius: 2.5,
            bgcolor: 'background.paper',
            p: 1
          }
        }}
      >
        <DialogTitle sx={{ fontWeight: 900, pb: 1, display: 'flex', alignItems: 'center', gap: 1 }}>
          <LinkIcon sx={{ color: 'secondary.main' }} />
          {isPollaAdmin ? "Vincular mi Turno" : "Solicitar Vinculación"}
        </DialogTitle>
        <DialogContent>
          <Typography variant="body2" color="text.secondary" sx={{ mb: 1.5, fontSize: '0.85rem' }}>
            {isPollaAdmin
              ? "Selecciona tu nombre en la lista. Si tienes más de un número, se vincularán todos automáticamente:"
              : "Selecciona tu nombre en la lista. Si tienes más de un número, se solicitarán todos juntos para que el administrador confirme."}
          </Typography>

          <RadioGroup
            value={selectedSlot ? `${selectedSlot.participantId}${SLOT_SEPARATOR}${selectedSlot.memberIndex ?? 'single'}` : ""}
            onChange={(e) => {
              const val = e.target.value;
              const [pid, mIdx] = val.split(SLOT_SEPARATOR);
              setSelectedSlot({
                participantId: pid,
                memberIndex: mIdx === 'single' ? undefined : Number(mIdx)
              });
            }}
          >
            <Stack spacing={1}>
              {groupedLinkOptions.map((opt) => {
                const slotValue = `${opt.firstSlot.participantId}${SLOT_SEPARATOR}${opt.firstSlot.memberIndex ?? 'single'}`;
                const isSelected = Boolean(
                  selectedSlot &&
                  selectedSlot.participantId === opt.firstSlot.participantId &&
                  selectedSlot.memberIndex === opt.firstSlot.memberIndex
                );
                const turnLabels = opt.turns.map(t => `#${t.turnNumber}${t.isShared ? ' (Comp.)' : ''}`).join(', ');
                const isMulti = opt.turns.length > 1;

                return (
                  <Paper
                    key={opt.key}
                    variant="outlined"
                    sx={{
                      p: 1.25,
                      borderRadius: 2,
                      borderColor: isSelected ? 'secondary.main' : 'divider',
                      bgcolor: isSelected ? 'surface.paid' : 'background.paper',
                      opacity: opt.allLinkedToOther ? 0.6 : 1
                    }}
                  >
                    <FormControlLabel
                      value={slotValue}
                      control={<Radio size="small" color="secondary" />}
                      sx={{ width: '100%', m: 0 }}
                      label={
                        <Box sx={{ width: '100%' }}>
                          <Stack direction="row" spacing={0.75} alignItems="center" flexWrap="wrap">
                            <Typography variant="body2" sx={{ fontWeight: 800, fontSize: '0.9rem', color: 'text.primary' }}>
                              {opt.displayName}
                            </Typography>
                            {isMulti && (
                              <Chip
                                label={`${opt.turns.length} números`}
                                size="small"
                                sx={{
                                  height: 18,
                                  fontSize: '0.62rem',
                                  fontWeight: 800,
                                  bgcolor: 'surface.paid',
                                  color: 'secondary.main',
                                  borderRadius: 1
                                }}
                              />
                            )}
                          </Stack>
                          <Typography variant="caption" color="text.secondary" sx={{ display: 'block', fontWeight: 600 }}>
                            {isMulti ? `Turnos ${turnLabels}` : `Turno ${turnLabels}`}
                          </Typography>
                          {opt.allLinkedToOther && (
                            <Typography variant="caption" color="text.secondary" sx={{ display: 'block', fontStyle: 'italic' }}>
                              (Ya vinculado a otra cuenta)
                            </Typography>
                          )}
                        </Box>
                      }
                      disabled={opt.allLinkedToOther}
                    />
                  </Paper>
                );
              })}
            </Stack>
          </RadioGroup>
        </DialogContent>
        <DialogActions sx={{ p: 2, pt: 0.5 }}>
          <Button onClick={() => setLinkDialogOpen(false)} disabled={isLinking} color="inherit" sx={{ fontWeight: 700, minHeight: 48 }}>
            Cancelar
          </Button>
          <Button
            variant="contained"
            color="secondary"
            disabled={!selectedSlot || isLinking}
            onClick={handleConfirmLink}
            sx={{ fontWeight: 800, minHeight: 48, px: 2.5, borderRadius: 2 }}
          >
            {isLinking
              ? "Enviando..."
              : isPollaAdmin
                ? "Confirmar Vinculación"
                : "Enviar Solicitud"}
          </Button>
        </DialogActions>
      </Dialog>

      {/* Snackbar feedback */}
      <Snackbar
        open={!!feedback.message}
        autoHideDuration={4000}
        onClose={() => setFeedback(prev => ({ ...prev, message: "" }))}
        anchorOrigin={{ vertical: "bottom", horizontal: "center" }}
      >
        <Alert severity={feedback.severity} sx={{ borderRadius: 2, fontWeight: 700 }}>
          {feedback.message}
        </Alert>
      </Snackbar>
    </Box>
  );
};

export default PublicTurnsView;
