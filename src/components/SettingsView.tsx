import React from "react";
import {
  Typography,
  Container,
  Stack,
  Button,
  TextField,
  MenuItem,
  Select,
  FormControl,
  InputLabel,
  Grid,
  InputAdornment,
  Box,
  IconButton,
  Tooltip,
  Chip,
  Paper,
  ToggleButton,
  ToggleButtonGroup,
  Avatar,
  CircularProgress,
  Alert,
  Snackbar,
  Dialog,
  DialogTitle,
  DialogContent,
  DialogActions,
  Divider
} from "@mui/material";
import { 
  ArrowBack as ArrowBackIcon,
  Group as GroupIcon,
  EventRepeat as FrequencyIcon,
  CalendarMonth as CalendarIcon,
  Timer as TimerIcon,
  Numbers as NumberIcon,
  Lock as LockIcon,
  LockOpen as LockOpenIcon,
  Sync as SyncIcon,
  SaveAlt as SaveIcon,
  Info as InfoIcon,
  DarkMode as DarkModeIcon,
  LightMode as LightModeIcon,
  SettingsBrightness as AutoModeIcon,
  Palette as PaletteIcon,
  AdminPanelSettings as AdminIcon,
  PersonAdd as PersonAddIcon,
  DeleteOutline as RemoveIcon
} from "@mui/icons-material";
import { AppSettings, Frequency, PollaGroup, PollaAdminInfo } from "@/types";
import { calculateCurrentTurnFromDate, formatDateFull } from "@/utils/helpers";
import { auth, User } from "../firebase";
import { useThemeMode, ThemePreference } from "@/theme/ThemeContext";
import { AppFooter } from "./AppFooter";
import { PollaService, UserService } from "@/services/firestore";

const SUPER_ADMIN_ID = import.meta.env.VITE_SUPER_ADMIN_ID;

interface SettingsViewProps {
  group: PollaGroup;
  currentUser: User | null;
  settings: AppSettings;
  onUpdate: (s: AppSettings) => void;
  onGoBack: () => void;
}

const sectionCardSx = {
  borderRadius: 2.5, 
  border: 1, 
  borderColor: 'divider', 
  bgcolor: 'background.paper',
  boxShadow: 'none',
  overflow: 'hidden'
};

const sectionHeaderSx = {
  px: 2, 
  py: 1.25, 
  bgcolor: 'surface.muted', 
  borderBottom: 1, 
  borderColor: 'divider',
  display: 'flex',
  alignItems: 'center',
  gap: 1
};

const sectionBodySx = {
  p: 2
};

const SettingsView: React.FC<SettingsViewProps> = ({ group, currentUser, settings, onUpdate, onGoBack }) => {
  const [localSettings, setLocalSettings] = React.useState<AppSettings>(settings);
  const [isManualTurnEnabled, setIsManualTurnEnabled] = React.useState(false);
  const [hasChanges, setHasChanges] = React.useState(false);
  const { themePreference, effectiveMode, setThemePreference } = useThemeMode();

  // Estado para gestión de Administradores
  const [adminEmailInput, setAdminEmailInput] = React.useState("");
  const [isAddingAdmin, setIsAddingAdmin] = React.useState(false);
  const [adminInlineError, setAdminInlineError] = React.useState("");
  const [ownerFallbackInfo, setOwnerFallbackInfo] = React.useState<PollaAdminInfo | null>(null);
  const [adminToRemove, setAdminToRemove] = React.useState<PollaAdminInfo | null>(null);
  const [isRemovingAdmin, setIsRemovingAdmin] = React.useState(false);
  const [snackbar, setSnackbar] = React.useState<{ open: boolean; message: string; severity: 'success' | 'error' }>({
    open: false,
    message: "",
    severity: "success"
  });

  React.useEffect(() => {
    setHasChanges(JSON.stringify(settings) !== JSON.stringify(localSettings));
  }, [localSettings, settings]);

  // Resolver datos del creador si la polla fue creada antes del arreglo `admins`
  React.useEffect(() => {
    if (!group.adminId) return;
    const existsInMeta = (group.admins || []).some(a => a.uid === group.adminId);
    if (existsInMeta) {
      setOwnerFallbackInfo(null);
      return;
    }
    if (currentUser && group.adminId === currentUser.uid) {
      setOwnerFallbackInfo({
        uid: currentUser.uid,
        displayName: currentUser.displayName || "Administrador",
        email: (currentUser.email || "").toLowerCase()
      });
    } else {
      UserService.getUserProfile(group.adminId).then(profile => {
        if (profile) {
          setOwnerFallbackInfo({
            uid: profile.uid,
            displayName: profile.displayName || "Creador",
            email: profile.email || ""
          });
        } else {
          setOwnerFallbackInfo({
            uid: group.adminId!,
            displayName: "Creador de la polla",
            email: ""
          });
        }
      });
    }
  }, [group.adminId, group.admins, currentUser]);

  // Lista combinada de administradores actuales (propietario primero)
  const adminList = React.useMemo<PollaAdminInfo[]>(() => {
    const map = new Map<string, PollaAdminInfo>();
    const knownEmails = new Set<string>();

    if (ownerFallbackInfo) {
      map.set(ownerFallbackInfo.uid, ownerFallbackInfo);
      if (ownerFallbackInfo.email) knownEmails.add(ownerFallbackInfo.email.toLowerCase());
    }
    (group.admins || []).forEach(a => {
      map.set(a.uid, a);
      if (a.email) knownEmails.add(a.email.toLowerCase());
    });
    (group.adminIds || []).forEach(uid => {
      if (!map.has(uid)) {
        map.set(uid, {
          uid,
          displayName: uid === group.adminId ? "Creador de la polla" : "Administrador",
          email: ""
        });
      }
    });
    (group.adminEmails || []).forEach(email => {
      const clean = (email || "").trim().toLowerCase();
      if (clean && !knownEmails.has(clean)) {
        map.set(`email:${clean}`, {
          uid: `email:${clean}`,
          displayName: clean.split("@")[0] || clean,
          email: clean
        });
      }
    });
    const arr = Array.from(map.values());
    arr.sort((a, b) => {
      if (a.uid === group.adminId) return -1;
      if (b.uid === group.adminId) return 1;
      return (a.addedAt || 0) - (b.addedAt || 0);
    });
    return arr;
  }, [group.adminId, group.adminIds, group.adminEmails, group.admins, ownerFallbackInfo]);

  // Participantes ya vinculados con cuenta Google que aún no son admins (para agregar en 1 toque)
  const linkedNonAdminParticipants = React.useMemo(() => {
    const adminUidSet = new Set([
      ...(group.adminId ? [group.adminId] : []),
      ...(group.adminIds || [])
    ]);
    const adminEmailSet = new Set(
      (group.adminEmails || []).map(e => (e || "").trim().toLowerCase()).filter(Boolean)
    );
    const candidates = new Map<string, { uid: string; email: string; displayName: string }>();

    (group.participants || []).forEach(p => {
      const pEmail = (p.userEmail || "").trim().toLowerCase();
      if (p.userId && !adminUidSet.has(p.userId) && (!pEmail || !adminEmailSet.has(pEmail))) {
        candidates.set(p.userId, {
          uid: p.userId,
          email: pEmail,
          displayName: p.members?.[0]?.name || pEmail || "Integrante"
        });
      }
      (p.members || []).forEach(m => {
        const mEmail = (m.userEmail || "").trim().toLowerCase();
        if (m.userId && !adminUidSet.has(m.userId) && (!mEmail || !adminEmailSet.has(mEmail)) && !candidates.has(m.userId)) {
          candidates.set(m.userId, {
            uid: m.userId,
            email: mEmail,
            displayName: m.name || mEmail || "Integrante"
          });
        }
      });
    });

    return Array.from(candidates.values());
  }, [group.participants, group.adminId, group.adminIds, group.adminEmails]);

  const handleAddAdminByEmail = async () => {
    const cleanEmail = adminEmailInput.trim().toLowerCase();
    if (!cleanEmail) return;

    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(cleanEmail)) {
      setAdminInlineError("Ingresa un correo electrónico válido (ej: nombre@gmail.com).");
      return;
    }

    setIsAddingAdmin(true);
    setAdminInlineError("");

    try {
      const alreadyByEmail =
        (group.adminEmails || []).some(e => e.trim().toLowerCase() === cleanEmail) ||
        adminList.some(a => (a.email || "").trim().toLowerCase() === cleanEmail);

      if (alreadyByEmail) {
        setAdminInlineError("Este correo ya es administrador de esta polla.");
        return;
      }

      // Buscar perfil en Firestore si ya tiene; si aún no lo tiene, agregarlo directo por correo
      const profile = await UserService.findUserByEmail(cleanEmail);

      if (profile) {
        const alreadyByUid = group.adminId === profile.uid || (group.adminIds || []).includes(profile.uid);
        if (alreadyByUid) {
          setAdminInlineError("Este usuario ya es administrador de esta polla.");
          return;
        }
      }

      await PollaService.addAdmin(group.id, {
        uid: profile?.uid,
        email: profile?.email || cleanEmail,
        displayName: profile?.displayName || cleanEmail.split("@")[0],
        addedAt: Date.now()
      });

      setAdminEmailInput("");
      setSnackbar({
        open: true,
        message: profile?.displayName
          ? `${profile.displayName} ahora es administrador`
          : `${cleanEmail} agregado como administrador`,
        severity: "success"
      });
    } catch (err) {
      console.error("Error agregando admin:", err);
      setAdminInlineError("Ocurrió un error al agregar al administrador. Intenta nuevamente.");
    } finally {
      setIsAddingAdmin(false);
    }
  };

  const handleQuickAddAdmin = async (candidate: { uid: string; email: string; displayName: string }) => {
    setIsAddingAdmin(true);
    setAdminInlineError("");
    try {
      const profile = await UserService.getUserProfile(candidate.uid);
      await PollaService.addAdmin(group.id, {
        uid: candidate.uid,
        email: profile?.email || candidate.email,
        displayName: profile?.displayName || candidate.displayName,
        addedAt: Date.now()
      });
      setSnackbar({
        open: true,
        message: `${candidate.displayName} ahora es administrador`,
        severity: "success"
      });
    } catch (err) {
      console.error("Error agregando co-admin rápido:", err);
      setSnackbar({
        open: true,
        message: "No se pudo agregar al administrador.",
        severity: "error"
      });
    } finally {
      setIsAddingAdmin(false);
    }
  };

  const handleConfirmRemoveAdmin = async () => {
    if (!adminToRemove) return;
    setIsRemovingAdmin(true);
    try {
      await PollaService.removeAdmin(group.id, {
        uid: adminToRemove.uid,
        email: adminToRemove.email
      });
      setSnackbar({
        open: true,
        message: `Se quitaron permisos de admin a ${adminToRemove.displayName}`,
        severity: "success"
      });
      setAdminToRemove(null);
    } catch (err) {
      console.error("Error removiendo admin:", err);
      setSnackbar({
        open: true,
        message: "No se pudo quitar al administrador.",
        severity: "error"
      });
    } finally {
      setIsRemovingAdmin(false);
    }
  };

  const handleSave = () => {
    onUpdate(localSettings);
    setHasChanges(false);
  };

  const formattedStartDate = localSettings.startDate 
    ? formatDateFull(localSettings.startDate)
    : null;

  return (
    <Container maxWidth="sm" sx={{ py: 3, pb: 16, px: 2 }}>
      {/* ─── Header ─── */}
      <Stack direction="row" alignItems="center" spacing={1} sx={{ mb: 2.5 }}>
        <IconButton 
          onClick={onGoBack} 
          sx={{ 
            width: 38, 
            height: 38, 
            bgcolor: 'surface.muted', 
            borderRadius: 2,
            border: 1,
            borderColor: 'divider',
            color: 'text.primary',
            '&:hover': { bgcolor: 'background.paper' }
          }}
        >
          <ArrowBackIcon fontSize="small" />
        </IconButton>
        <Typography variant="h5" sx={{ fontWeight: 800 }}>Ajustes</Typography>
        <Box sx={{ flexGrow: 1 }} />
        <Button 
          variant="outlined" 
          startIcon={<GroupIcon />}
          onClick={onGoBack}
          sx={{ 
            borderRadius: 2, 
            fontWeight: 700,
            borderColor: 'divider',
            color: 'text.primary',
            height: 36,
            px: 1.75,
            fontSize: '0.82rem',
            bgcolor: 'background.paper',
            '&:hover': { borderColor: 'text.secondary' }
          }}
        >
          Mis Grupos
        </Button>
      </Stack>

      <Stack spacing={2}>
        {/* ─── Sección 1: Información General ─── */}
        <Paper sx={sectionCardSx} elevation={0}>
          <Box sx={sectionHeaderSx}>
            <GroupIcon sx={{ fontSize: 16, color: 'text.secondary' }} />
            <Typography variant="caption" sx={{ fontWeight: 800, letterSpacing: '0.04em', color: 'text.secondary' }}>
              INFORMACIÓN GENERAL
            </Typography>
          </Box>
          <Box sx={sectionBodySx}>
            <Stack spacing={2}>
              <TextField 
                label="Nombre del Grupo" 
                fullWidth 
                size="small"
                value={localSettings.groupName} 
                onChange={(e) => setLocalSettings({ ...localSettings, groupName: e.target.value })}
                InputProps={{
                  startAdornment: <InputAdornment position="start"><GroupIcon sx={{ color: 'text.secondary', fontSize: 18 }} /></InputAdornment>,
                }}
              />
              <TextField 
                label="Monto de la Cuota" 
                type="text" 
                fullWidth 
                size="small"
                value={localSettings.quotaAmount === 0 ? '' : new Intl.NumberFormat('es-CL').format(localSettings.quotaAmount)} 
                disabled={localSettings.currentTurn > 1}
                helperText={localSettings.currentTurn > 1 ? "⚠️ Polla iniciada. Monto bloqueado." : "Monto por participante en cada turno"}
                onChange={(e) => {
                  const rawValue = e.target.value.replace(/\./g, '');
                  if (rawValue === '') {
                    setLocalSettings({ ...localSettings, quotaAmount: 0 });
                  } else if (/^\d*$/.test(rawValue)) {
                    setLocalSettings({ ...localSettings, quotaAmount: Number(rawValue) });
                  }
                }}
                InputProps={{
                  startAdornment: <InputAdornment position="start"><Typography sx={{ color: 'text.secondary', fontWeight: 700 }}>$</Typography></InputAdornment>,
                }} 
              />
            </Stack>
          </Box>
        </Paper>

        {/* ─── Sección 2: Frecuencia y Calendario ─── */}
        <Paper sx={sectionCardSx} elevation={0}>
          <Box sx={sectionHeaderSx}>
            <FrequencyIcon sx={{ fontSize: 16, color: 'text.secondary' }} />
            <Typography variant="caption" sx={{ fontWeight: 800, letterSpacing: '0.04em', color: 'text.secondary' }}>
              FRECUENCIA Y FECHAS
            </Typography>
          </Box>
          <Box sx={sectionBodySx}>
            <Stack spacing={2}>
              <FormControl fullWidth size="small">
                <InputLabel>Frecuencia de Pago</InputLabel>
                <Select 
                  label="Frecuencia de Pago" 
                  value={localSettings.frequency} 
                  onChange={e => {
                    const newFreq = e.target.value as Frequency;
                    setLocalSettings({...localSettings, frequency: newFreq });
                  }}
                  startAdornment={<InputAdornment position="start" sx={{ ml: 0.5, mr: 1.5 }}><FrequencyIcon sx={{ color: 'text.secondary', fontSize: 18 }} /></InputAdornment>}
                >
                  <MenuItem value="biweekly">Quincenal (Día 15 y Fin de mes)</MenuItem>
                  <MenuItem value="monthly">Mensual (Fin de mes)</MenuItem>
                </Select>
              </FormControl>
              
              {/* Panel de Fecha de Inicio */}
              <Box sx={{ 
                bgcolor: 'surface.muted', 
                borderRadius: 2, 
                border: 1, 
                borderColor: 'divider',
                overflow: 'hidden'
              }}>
                <Box sx={{ 
                  px: 1.75, 
                  py: 1.25, 
                  display: 'flex', 
                  alignItems: 'center', 
                  gap: 1.25,
                  borderBottom: 1,
                  borderColor: 'divider'
                }}>
                  <CalendarIcon sx={{ fontSize: 18, color: 'secondary.main' }} />
                  <Box sx={{ flex: 1 }}>
                    <Typography variant="caption" sx={{ 
                      fontWeight: 700, 
                      fontSize: '0.68rem', 
                      letterSpacing: '0.04em',
                      color: 'text.secondary',
                      display: 'block'
                    }}>
                      FECHA DE INICIO
                    </Typography>
                    {formattedStartDate && (
                      <Typography variant="body2" sx={{ fontWeight: 800, color: 'text.primary', mt: 0.2 }}>
                        {formattedStartDate}
                      </Typography>
                    )}
                  </Box>
                  {localSettings.currentTurn > 1 && (
                    <Chip 
                      icon={<InfoIcon sx={{ fontSize: '13px !important' }} />}
                      label="En curso" 
                      size="small" 
                      sx={{ 
                        bgcolor: 'surface.pending', 
                        color: 'warning.main', 
                        fontWeight: 800, 
                        fontSize: '0.62rem',
                        height: 22,
                        borderRadius: 1,
                        '& .MuiChip-icon': { color: 'warning.main' }
                      }} 
                    />
                  )}
                </Box>
                <Box sx={{ p: 1.5 }}>
                  <TextField 
                    type="date" 
                    fullWidth 
                    size="small"
                    value={localSettings.startDate || ''} 
                    disabled={localSettings.currentTurn > 1}
                    onChange={e => setLocalSettings({...localSettings, startDate: e.target.value})} 
                    InputLabelProps={{ shrink: true }} 
                    helperText={localSettings.currentTurn > 1 ? "Bloqueado: La polla ya inició." : "Fecha base del primer turno."}
                    sx={{
                      '& .MuiOutlinedInput-root': {
                        bgcolor: 'background.paper',
                      }
                    }}
                  />
                </Box>
              </Box>
            </Stack>
          </Box>
        </Paper>

        {/* ─── Sección 3: Días de Gracia ─── */}
        <Paper sx={sectionCardSx} elevation={0}>
          <Box sx={sectionHeaderSx}>
            <TimerIcon sx={{ fontSize: 16, color: 'warning.main' }} />
            <Typography variant="caption" sx={{ fontWeight: 800, letterSpacing: '0.04em', color: 'text.secondary' }}>
              DÍAS DE GRACIA (TOLERANCIA)
            </Typography>
            <Box sx={{ flexGrow: 1 }} />
            <Chip 
              label="Tolerancia" 
              size="small"
              sx={{ 
                bgcolor: 'surface.pending', 
                color: 'warning.main', 
                fontWeight: 800, 
                fontSize: '0.62rem',
                height: 20,
                borderRadius: 1
              }} 
            />
          </Box>
          <Box sx={sectionBodySx}>
            <Typography variant="body2" sx={{ color: 'text.secondary', mb: 1.5, fontSize: '0.8rem' }}>
              Días extra tras el vencimiento antes de considerar el pago atrasado.
            </Typography>

            {localSettings.frequency === 'biweekly' ? (
              <Grid container spacing={1.5}>
                <Grid item xs={6}>
                  <TextField 
                    label="Quincena (15)" 
                    helperText="Días tras el 15"
                    type="number" 
                    fullWidth 
                    size="small"
                    value={localSettings.graceDays1 || ''} 
                    onChange={(e) => setLocalSettings({ ...localSettings, graceDays1: Number(e.target.value) })}
                    InputProps={{ 
                      endAdornment: <InputAdornment position="end"><Typography variant="caption" sx={{ color: 'text.secondary', fontWeight: 700 }}>días</Typography></InputAdornment>,
                      startAdornment: <InputAdornment position="start"><TimerIcon fontSize="small" sx={{ color: 'warning.main' }} /></InputAdornment>
                    }}
                  />
                </Grid>
                <Grid item xs={6}>
                  <TextField 
                    label="Fin de Mes" 
                    helperText="Días tras fin mes"
                    type="number" 
                    fullWidth 
                    size="small"
                    value={localSettings.graceDays2 || ''} 
                    onChange={(e) => setLocalSettings({ ...localSettings, graceDays2: Number(e.target.value) })}
                    InputProps={{ 
                      endAdornment: <InputAdornment position="end"><Typography variant="caption" sx={{ color: 'text.secondary', fontWeight: 700 }}>días</Typography></InputAdornment>,
                      startAdornment: <InputAdornment position="start"><TimerIcon fontSize="small" sx={{ color: 'warning.main' }} /></InputAdornment>
                    }}
                  />
                </Grid>
              </Grid>
            ) : (
              <TextField 
                label="Días de Gracia" 
                type="number" 
                fullWidth 
                size="small"
                value={localSettings.graceDays1 || ''} 
                onChange={(e) => setLocalSettings({ ...localSettings, graceDays1: Number(e.target.value) })}
                InputProps={{
                  startAdornment: <InputAdornment position="start"><TimerIcon sx={{ color: 'warning.main' }} /></InputAdornment>,
                  endAdornment: <InputAdornment position="end"><Typography variant="caption" sx={{ color: 'text.secondary', fontWeight: 700 }}>días</Typography></InputAdornment>,
                }} 
              />
            )}
          </Box>
        </Paper>

        {/* ─── Sección 4: Administradores del Grupo ─── */}
        <Paper sx={sectionCardSx} elevation={0}>
          <Box sx={sectionHeaderSx}>
            <AdminIcon sx={{ fontSize: 16, color: 'secondary.main' }} />
            <Typography variant="caption" sx={{ fontWeight: 800, letterSpacing: '0.04em', color: 'text.secondary' }}>
              ADMINISTRADORES DEL GRUPO
            </Typography>
            <Box sx={{ flexGrow: 1 }} />
            <Chip
              label={`${adminList.length} ${adminList.length === 1 ? 'admin' : 'admins'}`}
              size="small"
              sx={{
                bgcolor: 'surface.paid',
                color: 'secondary.main',
                fontWeight: 800,
                fontSize: '0.62rem',
                height: 20,
                borderRadius: 1
              }}
            />
          </Box>
          <Box sx={sectionBodySx}>
            <Typography variant="body2" color="text.secondary" sx={{ mb: 2, fontSize: '0.8rem', lineHeight: 1.4 }}>
              Agrega más administradores para que puedan confirmar pagos, revisar comprobantes, editar turnos y aprobar solicitudes de vinculación.
            </Typography>

            {/* Lista de administradores actuales */}
            <Stack spacing={1} sx={{ mb: 2 }}>
              {adminList.map((adm) => {
                const isOwnerRow = adm.uid === group.adminId;
                const isSelf = adm.uid === currentUser?.uid;
                return (
                  <Box
                    key={adm.uid}
                    sx={{
                      p: 1.25,
                      borderRadius: 2,
                      bgcolor: 'surface.muted',
                      border: 1,
                      borderColor: isOwnerRow ? 'secondary.main' : 'divider',
                      display: 'flex',
                      alignItems: 'center',
                      gap: 1.25
                    }}
                  >
                    <Avatar
                      sx={{
                        width: 36,
                        height: 36,
                        bgcolor: isOwnerRow ? 'secondary.main' : 'primary.main',
                        color: '#FFFFFF',
                        fontSize: '0.85rem',
                        fontWeight: 800
                      }}
                    >
                      {(adm.displayName || adm.email || "A").charAt(0).toUpperCase()}
                    </Avatar>
                    <Box sx={{ minWidth: 0, flex: 1 }}>
                      <Stack direction="row" spacing={0.75} alignItems="center" flexWrap="wrap">
                        <Typography variant="body2" sx={{ fontWeight: 800, color: 'text.primary', fontSize: '0.85rem' }} noWrap>
                          {adm.displayName} {isSelf ? "(Tú)" : ""}
                        </Typography>
                        <Chip
                          label={isOwnerRow ? "Creador" : "Co-admin"}
                          size="small"
                          sx={{
                            height: 18,
                            fontSize: '0.6rem',
                            fontWeight: 800,
                            bgcolor: isOwnerRow ? 'surface.paid' : 'background.paper',
                            color: isOwnerRow ? 'secondary.main' : 'text.secondary',
                            border: 1,
                            borderColor: isOwnerRow ? 'secondary.main' : 'divider',
                            borderRadius: 1
                          }}
                        />
                      </Stack>
                      {adm.email && (
                        <Typography variant="caption" color="text.secondary" noWrap sx={{ display: 'block', fontSize: '0.73rem' }}>
                          {adm.email}
                        </Typography>
                      )}
                    </Box>

                    {!isOwnerRow && (
                      <Tooltip title="Quitar permisos de administrador">
                        <IconButton
                          size="small"
                          color="error"
                          onClick={() => setAdminToRemove(adm)}
                          sx={{
                            width: 44,
                            height: 44,
                            borderRadius: 1.5,
                            '&:hover': { bgcolor: 'surface.overdue' }
                          }}
                        >
                          <RemoveIcon fontSize="small" />
                        </IconButton>
                      </Tooltip>
                    )}
                  </Box>
                );
              })}
            </Stack>

            <Divider sx={{ my: 2 }} />

            {/* Formulario para agregar nuevo admin por correo */}
            <Typography variant="caption" sx={{ fontWeight: 800, color: 'text.primary', display: 'block', mb: 1, fontSize: '0.76rem' }}>
              AGREGAR ADMINISTRADOR POR CORREO:
            </Typography>
            <Stack direction="row" spacing={1} alignItems="stretch">
              <TextField
                placeholder="correo@gmail.com"
                type="email"
                fullWidth
                size="small"
                value={adminEmailInput}
                onChange={(e) => {
                  setAdminEmailInput(e.target.value);
                  setAdminInlineError("");
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && adminEmailInput.trim() && !isAddingAdmin) {
                    e.preventDefault();
                    handleAddAdminByEmail();
                  }
                }}
                inputProps={{ style: { fontSize: '16px' } }}
              />
              <Button
                variant="contained"
                color="secondary"
                disabled={!adminEmailInput.trim() || isAddingAdmin}
                onClick={handleAddAdminByEmail}
                startIcon={isAddingAdmin ? <CircularProgress size={16} color="inherit" /> : <PersonAddIcon fontSize="small" />}
                sx={{
                  fontWeight: 800,
                  minHeight: 44,
                  px: 2,
                  borderRadius: 2,
                  whiteSpace: 'nowrap'
                }}
              >
                {isAddingAdmin ? "..." : "Agregar"}
              </Button>
            </Stack>

            {adminInlineError && (
              <Alert severity="warning" sx={{ mt: 1.5, borderRadius: 1.5, fontSize: '0.78rem', fontWeight: 600 }}>
                {adminInlineError}
              </Alert>
            )}

            {/* Acceso rápido: integrantes ya vinculados en esta polla */}
            {linkedNonAdminParticipants.length > 0 && (
              <Box sx={{ mt: 2 }}>
                <Typography variant="caption" color="text.secondary" sx={{ fontWeight: 700, display: 'block', mb: 0.75, fontSize: '0.72rem' }}>
                  O toca un integrante ya vinculado para hacerlo admin:
                </Typography>
                <Stack direction="row" spacing={0.75} flexWrap="wrap" useFlexGap>
                  {linkedNonAdminParticipants.map((cand) => (
                    <Chip
                      key={cand.uid}
                      icon={<PersonAddIcon sx={{ fontSize: '15px !important' }} />}
                      label={cand.displayName}
                      onClick={() => !isAddingAdmin && handleQuickAddAdmin(cand)}
                      disabled={isAddingAdmin}
                      variant="outlined"
                      sx={{
                        minHeight: 36,
                        fontWeight: 700,
                        fontSize: '0.78rem',
                        borderRadius: 1.5,
                        borderColor: 'divider',
                        bgcolor: 'surface.muted',
                        '&:hover': { borderColor: 'secondary.main', bgcolor: 'surface.paid' }
                      }}
                    />
                  ))}
                </Stack>
              </Box>
            )}
          </Box>
        </Paper>

        {/* ─── Sección 5: Modo Noche / Día / Automático (Sistema) ─── */}
        <Paper sx={sectionCardSx} elevation={0}>
          <Box sx={sectionHeaderSx}>
            <PaletteIcon sx={{ fontSize: 16, color: 'text.secondary' }} />
            <Typography variant="caption" sx={{ fontWeight: 800, letterSpacing: '0.04em', color: 'text.secondary' }}>
              APARIENCIA (TEMA)
            </Typography>
          </Box>
          <Box sx={sectionBodySx}>
            <Typography variant="body2" color="text.secondary" sx={{ mb: 1.5, fontSize: '0.8rem' }}>
              Elige cómo ver la aplicación. En "Automático" cambiará solo cuando tu teléfono o computador pase a modo noche.
            </Typography>
            
            <ToggleButtonGroup
              fullWidth
              size="small"
              value={themePreference}
              exclusive
              onChange={(_, val: ThemePreference | null) => {
                if (val) setThemePreference(val);
              }}
              sx={{
                bgcolor: 'surface.muted',
                p: 0.5,
                borderRadius: 2,
                '& .MuiToggleButton-root': {
                  borderRadius: 1.5,
                  border: 0,
                  fontWeight: 700,
                  fontSize: '0.78rem',
                  py: 1,
                  color: 'text.secondary',
                  '&.Mui-selected': {
                    bgcolor: 'background.paper',
                    color: 'text.primary',
                    boxShadow: '0 2px 6px rgba(0,0,0,0.06)'
                  }
                }
              }}
            >
              <ToggleButton value="light">
                <LightModeIcon sx={{ fontSize: 16, mr: 0.75, color: '#F59E0B' }} />
                Día
              </ToggleButton>
              <ToggleButton value="dark">
                <DarkModeIcon sx={{ fontSize: 16, mr: 0.75, color: '#6366F1' }} />
                Noche
              </ToggleButton>
              <ToggleButton value="system">
                <AutoModeIcon sx={{ fontSize: 16, mr: 0.75, color: 'secondary.main' }} />
                Automático
              </ToggleButton>
            </ToggleButtonGroup>

            <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 1, textAlign: 'center', fontSize: '0.72rem' }}>
              Activo ahora: <b>{effectiveMode === 'dark' ? 'Modo Oscuro' : 'Modo Claro'}</b> {themePreference === 'system' ? '(siguiendo tu sistema)' : '(fijado manualmente)'}
            </Typography>
          </Box>
        </Paper>

        {/* ─── Sección 5: Control de Turno (Super Admin) ─── */}
        {auth?.currentUser?.uid === SUPER_ADMIN_ID && (
          <Paper sx={{ ...sectionCardSx, borderColor: 'warning.main' }} elevation={0}>
            <Box sx={{ ...sectionHeaderSx, bgcolor: 'surface.pending' }}>
              <NumberIcon sx={{ fontSize: 16, color: 'warning.main' }} />
              <Typography variant="caption" sx={{ fontWeight: 800, letterSpacing: '0.04em', color: 'warning.main' }}>
                CONTROL DE TURNO (ADMIN)
              </Typography>
              <Box sx={{ flexGrow: 1 }} />
              <Chip 
                label="SuperAdmin" 
                size="small" 
                sx={{ 
                  bgcolor: 'warning.main', 
                  color: '#FFFFFF', 
                  fontWeight: 800, 
                  fontSize: '0.62rem',
                  height: 20,
                  borderRadius: 1
                }} 
              />
            </Box>
            <Box sx={sectionBodySx}>
              <TextField 
                label="Turno Forzado" 
                type="number" 
                fullWidth 
                size="small"
                disabled={!isManualTurnEnabled}
                value={localSettings.currentTurn} 
                onChange={(e) => setLocalSettings({ ...localSettings, currentTurn: Number(e.target.value) })}
                helperText={!isManualTurnEnabled ? "Calculado automáticamente por fecha." : "⚠️ Edición manual habilitada."}
                InputProps={{
                  startAdornment: <InputAdornment position="start"><NumberIcon sx={{ color: isManualTurnEnabled ? 'warning.main' : 'text.disabled', fontSize: 18 }} /></InputAdornment>,
                  endAdornment: (
                    <InputAdornment position="end">
                      <Tooltip title="Recalcular según fecha real">
                        <IconButton onClick={() => setLocalSettings({ ...localSettings, currentTurn: calculateCurrentTurnFromDate(localSettings) })} edge="end" size="small" sx={{ mr: 0.5 }}>
                          <SyncIcon fontSize="small" />
                        </IconButton>
                      </Tooltip>
                      <Tooltip title={isManualTurnEnabled ? "Bloquear Turno" : "Desbloquear edición manual"}>
                        <IconButton onClick={() => setIsManualTurnEnabled(!isManualTurnEnabled)} edge="end" size="small">
                          {isManualTurnEnabled ? <LockOpenIcon color="warning" fontSize="small" /> : <LockIcon fontSize="small" />}
                        </IconButton>
                      </Tooltip>
                    </InputAdornment>
                  )
                }} 
              />
            </Box>
          </Paper>
        )}

        {/* ─── Botón Guardar Cambios ─── */}
        <Button 
          variant="contained" 
          color="secondary"
          fullWidth 
          size="large"
          startIcon={hasChanges ? <SaveIcon /> : undefined}
          onClick={handleSave} 
          disabled={!hasChanges}
          sx={{ 
            borderRadius: 2, 
            py: 1.25, 
            minHeight: 48,
            fontWeight: 800, 
            bgcolor: hasChanges ? 'secondary.main' : undefined,
            color: '#FFFFFF',
            fontSize: '0.95rem',
            transition: 'all 0.15s ease'
          }}
        >
          {hasChanges ? "Guardar Ajustes" : "Sin Cambios Pendientes"}
        </Button>

        <AppFooter sx={{ py: 2 }} />
      </Stack>

      {/* ─── Confirmación para quitar Co-Admin ─── */}
      <Dialog
        open={Boolean(adminToRemove)}
        onClose={() => !isRemovingAdmin && setAdminToRemove(null)}
        fullWidth
        maxWidth="xs"
        PaperProps={{ sx: { borderRadius: 2.5, p: 1, bgcolor: 'background.paper' } }}
      >
        <DialogTitle sx={{ fontWeight: 900, pb: 1 }}>¿Quitar administrador?</DialogTitle>
        <DialogContent>
          <Typography variant="body2" color="text.secondary">
            <b>{adminToRemove?.displayName}</b> dejará de poder gestionar pagos y turnos en esta polla. (Seguirá siendo participante si tiene un turno asignado).
          </Typography>
        </DialogContent>
        <DialogActions sx={{ p: 2, pt: 0.5 }}>
          <Button onClick={() => setAdminToRemove(null)} disabled={isRemovingAdmin} color="inherit" sx={{ fontWeight: 700, minHeight: 48 }}>
            Cancelar
          </Button>
          <Button
            variant="contained"
            color="error"
            onClick={handleConfirmRemoveAdmin}
            disabled={isRemovingAdmin}
            sx={{ fontWeight: 800, minHeight: 48, px: 2.5, borderRadius: 2 }}
          >
            {isRemovingAdmin ? "Quitando..." : "Quitar Admin"}
          </Button>
        </DialogActions>
      </Dialog>

      {/* ─── Snackbar de feedback ─── */}
      <Snackbar
        open={snackbar.open}
        autoHideDuration={3000}
        onClose={() => setSnackbar(prev => ({ ...prev, open: false }))}
        anchorOrigin={{ vertical: "bottom", horizontal: "center" }}
        sx={{ bottom: { xs: 80, sm: 80 } }}
      >
        <Alert severity={snackbar.severity} sx={{ borderRadius: 2, fontWeight: 700 }}>
          {snackbar.message}
        </Alert>
      </Snackbar>
    </Container>
  );
};

export default SettingsView;
