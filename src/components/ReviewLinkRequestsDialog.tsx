import React, { useState } from "react";
import {
  Dialog,
  DialogTitle,
  DialogContent,
  DialogActions,
  Button,
  Stack,
  Typography,
  Box,
  Avatar,
  Paper,
  Chip,
  IconButton,
  Switch,
  FormControlLabel,
  CircularProgress,
  Alert
} from "@mui/material";
import {
  Close as CloseIcon,
  PersonAdd as PersonAddIcon,
  CheckCircle as ApproveIcon,
  Cancel as RejectIcon,
  AlternateEmail as EmailIcon,
  ConfirmationNumber as TurnIcon
} from "@mui/icons-material";
import { LinkRequest } from "@/types";

interface ReviewLinkRequestsDialogProps {
  open: boolean;
  onClose: () => void;
  requests: LinkRequest[];
  onApprove: (request: LinkRequest, linkAllMatching: boolean) => Promise<void>;
  onReject: (request: LinkRequest) => Promise<void>;
}

export const ReviewLinkRequestsDialog: React.FC<ReviewLinkRequestsDialogProps> = ({
  open,
  onClose,
  requests,
  onApprove,
  onReject
}) => {
  const [processingId, setProcessingId] = useState<string | null>(null);
  const [linkAllMap, setLinkAllMap] = useState<Record<string, boolean>>({});
  const [errorMessage, setErrorMessage] = useState("");

  const getLinkAll = (reqId: string) => linkAllMap[reqId] ?? true;

  const handleApproveClick = async (req: LinkRequest) => {
    setProcessingId(req.id);
    setErrorMessage("");
    try {
      await onApprove(req, getLinkAll(req.id));
    } catch (err) {
      console.error("Error aprobando vinculación:", err);
      setErrorMessage("No se pudo aprobar la solicitud. Intenta nuevamente.");
    } finally {
      setProcessingId(null);
    }
  };

  const handleRejectClick = async (req: LinkRequest) => {
    setProcessingId(req.id);
    setErrorMessage("");
    try {
      await onReject(req);
    } catch (err) {
      console.error("Error rechazando vinculación:", err);
      setErrorMessage("No se pudo rechazar la solicitud. Intenta nuevamente.");
    } finally {
      setProcessingId(null);
    }
  };

  return (
    <Dialog
      open={open}
      onClose={processingId ? undefined : onClose}
      fullWidth
      maxWidth="xs"
      PaperProps={{
        sx: {
          borderRadius: 2.5,
          bgcolor: "background.paper",
          p: 1
        }
      }}
    >
      <DialogTitle sx={{ fontWeight: 900, pb: 1, display: "flex", justifyContent: "space-between", alignItems: "center" }}>
        <Box sx={{ display: "flex", alignItems: "center", gap: 1 }}>
          <PersonAddIcon sx={{ color: "secondary.main" }} />
          <Typography variant="h6" sx={{ fontWeight: 900, fontSize: "1.05rem" }}>
            Solicitudes de Vinculación
          </Typography>
        </Box>
        <IconButton size="small" onClick={onClose} disabled={Boolean(processingId)} sx={{ width: 40, height: 40 }}>
          <CloseIcon fontSize="small" />
        </IconButton>
      </DialogTitle>

      <DialogContent sx={{ pt: 1 }}>
        <Typography variant="body2" color="text.secondary" sx={{ mb: 2, fontSize: "0.84rem", lineHeight: 1.4 }}>
          Confirma que estas cuentas de Google corresponden realmente a los integrantes de tu polla antes de vincularlas.
        </Typography>

        {errorMessage && (
          <Alert severity="error" sx={{ mb: 2, borderRadius: 2, fontSize: "0.8rem", fontWeight: 600 }}>
            {errorMessage}
          </Alert>
        )}

        {requests.length === 0 ? (
          <Box sx={{ py: 4, textAlign: "center" }}>
            <Typography variant="body2" color="text.secondary" sx={{ fontWeight: 600 }}>
              No hay solicitudes pendientes por revisar.
            </Typography>
          </Box>
        ) : (
          <Stack spacing={2}>
            {requests.map((req) => {
              const isBusy = processingId === req.id;
              const hasMultipleTurns = (req.relatedTurns?.length || 0) > 1;
              const linkAll = getLinkAll(req.id);

              return (
                <Paper
                  key={req.id}
                  variant="outlined"
                  sx={{
                    p: 2,
                    borderRadius: 2,
                    borderColor: "divider",
                    bgcolor: "surface.muted"
                  }}
                >
                  <Stack spacing={1.5}>
                    {/* Datos del solicitante */}
                    <Stack direction="row" spacing={1.25} alignItems="center">
                      <Avatar
                        src={req.userPhotoUrl}
                        sx={{
                          width: 42,
                          height: 42,
                          bgcolor: "secondary.main",
                          color: "#FFFFFF",
                          fontWeight: 800,
                          fontSize: "1rem"
                        }}
                      >
                        {(req.userName || req.userEmail || "?").charAt(0).toUpperCase()}
                      </Avatar>
                      <Box sx={{ minWidth: 0, flex: 1 }}>
                        <Typography variant="subtitle2" sx={{ fontWeight: 800, color: "text.primary", lineHeight: 1.2 }} noWrap>
                          {req.userName}
                        </Typography>
                        <Stack direction="row" spacing={0.5} alignItems="center" sx={{ mt: 0.25 }}>
                          <EmailIcon sx={{ fontSize: 13, color: "text.secondary" }} />
                          <Typography variant="caption" color="text.secondary" noWrap sx={{ fontSize: "0.75rem" }}>
                            {req.userEmail}
                          </Typography>
                        </Stack>
                      </Box>
                    </Stack>

                    {/* Turno solicitado */}
                    <Box
                      sx={{
                        p: 1.25,
                        bgcolor: "background.paper",
                        borderRadius: 1.5,
                        border: 1,
                        borderColor: "divider"
                      }}
                    >
                      <Typography variant="caption" color="text.secondary" sx={{ fontWeight: 800, fontSize: "0.65rem", letterSpacing: "0.04em", display: "block" }}>
                        QUIERE VINCULARSE COMO:
                      </Typography>
                      <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap" sx={{ mt: 0.5 }}>
                        <Typography variant="body2" sx={{ fontWeight: 800, color: "text.primary" }}>
                          {req.targetName}
                        </Typography>
                        <Chip
                          icon={<TurnIcon sx={{ fontSize: "13px !important" }} />}
                          label={`Turno #${req.turnNumber}`}
                          size="small"
                          sx={{
                            height: 22,
                            fontSize: "0.7rem",
                            fontWeight: 800,
                            bgcolor: "surface.paid",
                            color: "secondary.main",
                            borderRadius: 1,
                            "& .MuiChip-icon": { color: "secondary.main" }
                          }}
                        />
                      </Stack>

                      {hasMultipleTurns && (
                        <Box sx={{ mt: 1, pt: 1, borderTop: 1, borderColor: "divider" }}>
                          <FormControlLabel
                            control={
                              <Switch
                                size="small"
                                color="secondary"
                                checked={linkAll}
                                disabled={isBusy}
                                onChange={(e) =>
                                  setLinkAllMap((prev) => ({ ...prev, [req.id]: e.target.checked }))
                                }
                              />
                            }
                            label={
                              <Typography variant="caption" sx={{ fontWeight: 700, color: "text.secondary", fontSize: "0.74rem" }}>
                                Vincular también todos sus números (#{req.relatedTurns!.join(", #")})
                              </Typography>
                            }
                          />
                        </Box>
                      )}
                    </Box>

                    {/* Acciones */}
                    <Stack direction="row" spacing={1.25}>
                      <Button
                        fullWidth
                        variant="outlined"
                        color="error"
                        disabled={Boolean(processingId)}
                        startIcon={isBusy ? undefined : <RejectIcon fontSize="small" />}
                        onClick={() => handleRejectClick(req)}
                        sx={{
                          minHeight: 48,
                          borderRadius: 2,
                          fontWeight: 800,
                          fontSize: "0.82rem",
                          bgcolor: "background.paper"
                        }}
                      >
                        Rechazar
                      </Button>
                      <Button
                        fullWidth
                        variant="contained"
                        color="secondary"
                        disabled={Boolean(processingId)}
                        startIcon={isBusy ? <CircularProgress size={16} color="inherit" /> : <ApproveIcon fontSize="small" />}
                        onClick={() => handleApproveClick(req)}
                        sx={{
                          minHeight: 48,
                          borderRadius: 2,
                          fontWeight: 800,
                          fontSize: "0.82rem"
                        }}
                      >
                        {isBusy ? "Guardando..." : "Confirmar"}
                      </Button>
                    </Stack>
                  </Stack>
                </Paper>
              );
            })}
          </Stack>
        )}
      </DialogContent>

      <DialogActions sx={{ p: 2, pt: 0.5 }}>
        <Button
          onClick={onClose}
          color="inherit"
          disabled={Boolean(processingId)}
          sx={{ fontWeight: 700, minHeight: 44 }}
        >
          Cerrar
        </Button>
      </DialogActions>
    </Dialog>
  );
};
