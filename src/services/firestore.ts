import { 
  collection, 
  doc, 
  setDoc, 
  getDoc,
  getDocs, 
  updateDoc, 
  deleteDoc, 
  query, 
  where, 
  onSnapshot,
  Timestamp,
  addDoc
} from "firebase/firestore";
import { db } from "../firebase";
import { PollaGroup, AppSettings, Participant, UserProfile, PollaAdminInfo, LinkRequest } from "../types";
import { normalizeParticipantName } from "../utils/helpers";

// Colecciones en Firestore
const POLLAS_COLLECTION = "pollas";
const USERS_COLLECTION = "users";
const LINK_REQUESTS_SUBCOLLECTION = "linkRequests";

/**
 * Elimina recursivamente propiedades con valor `undefined` antes de enviar a Firestore
 * (Firestore rechaza `undefined` dentro de objetos o arreglos).
 */
export const stripUndefined = <T>(value: T): T => {
  if (value === null || value === undefined) return value;
  if (value instanceof Timestamp) return value;
  if (Array.isArray(value)) {
    return value.map(item => stripUndefined(item)) as unknown as T;
  }
  if (typeof value === "object") {
    const cleaned: Record<string, unknown> = {};
    Object.entries(value as Record<string, unknown>).forEach(([k, v]) => {
      if (v !== undefined) {
        cleaned[k] = stripUndefined(v);
      }
    });
    return cleaned as T;
  }
  return value;
};

/**
 * Determina si un usuario (por UID o correo verificado) tiene permisos de administrador sobre una polla
 */
export const isUserAdminOfPolla = (
  polla: PollaGroup | undefined | null,
  uid: string | undefined | null,
  email?: string | null
): boolean => {
  if (!polla) return false;
  if (uid) {
    if (polla.adminId === uid) return true;
    if (Array.isArray(polla.adminIds) && polla.adminIds.includes(uid)) return true;
  }
  const cleanEmail = (email || "").trim().toLowerCase();
  if (cleanEmail && Array.isArray(polla.adminEmails) && polla.adminEmails.includes(cleanEmail)) {
    return true;
  }
  return false;
};

/**
 * Extrae todos los UIDs de usuarios vinculados a los participantes de una polla
 */
export const extractParticipantUserIds = (participants: Participant[]): string[] => {
  const uids = new Set<string>();
  (participants || []).forEach(p => {
    if (p.userId) uids.add(p.userId);
    (p.members || []).forEach(m => {
      if (m.userId) uids.add(m.userId);
    });
  });
  return Array.from(uids);
};

/**
 * Mapea un documento de Firestore a PollaGroup de forma consistente
 */
const mapDocToPolla = (id: string, data: Record<string, any>): PollaGroup => {
  const adminId = data.adminId || data.userId;
  const rawAdminIds: string[] = Array.isArray(data.adminIds) ? data.adminIds : [];
  const mergedAdminIds = Array.from(new Set([
    ...(adminId ? [adminId] : []),
    ...rawAdminIds
  ]));
  const adminEmails: string[] = Array.isArray(data.adminEmails)
    ? data.adminEmails.map((e: string) => (e || "").trim().toLowerCase()).filter(Boolean)
    : [];

  return {
    id,
    adminId,
    adminIds: mergedAdminIds,
    adminEmails,
    admins: Array.isArray(data.admins) ? (data.admins as PollaAdminInfo[]) : [],
    participantUserIds: Array.isArray(data.participantUserIds) ? data.participantUserIds : [],
    settings: data.settings as AppSettings,
    participants: (data.participants || []) as Participant[],
    createdAt: data.createdAt?.toMillis ? data.createdAt.toMillis() : Date.now(),
  };
};

/**
 * Servicio para gestionar las Pollas en Firestore
 */
export const PollaService = {
  
  /**
   * Crea una nueva Polla asociada a un usuario administrador
   */
  createPolla: async (
    userId: string, 
    groupName: string, 
    ownerInfo?: { email?: string | null; displayName?: string | null }
  ): Promise<string> => {
    const defaultSettings: AppSettings = {
      groupName: groupName,
      quotaAmount: 0,
      currentTurn: 1,
      frequency: 'monthly',
      startDate: new Date().toISOString(),
      graceDays1: 3,
      graceDays2: 5,
      isLocked: false,
    };

    const ownerEmail = (ownerInfo?.email || "").trim().toLowerCase();
    const admins: PollaAdminInfo[] = [
      {
        uid: userId,
        email: ownerEmail,
        displayName: ownerInfo?.displayName || "Administrador",
        addedAt: Date.now()
      }
    ];

    const newPollaData = {
      adminId: userId,
      adminIds: [userId],
      adminEmails: ownerEmail ? [ownerEmail] : [],
      admins,
      participantUserIds: [] as string[],
      settings: defaultSettings,
      participants: [] as Participant[],
      createdAt: Timestamp.now(), 
      updatedAt: Timestamp.now()
    };

    try {
      const docRef = await addDoc(collection(db, POLLAS_COLLECTION), stripUndefined(newPollaData));
      console.log("Polla creada con ID:", docRef.id);
      return docRef.id;
    } catch (error) {
      console.error("Error creando polla:", error);
      throw error;
    }
  },

  /**
   * Guarda o Sobreescribe una Polla completa (útil para guardar estado inicial o migraciones)
   */
  savePolla: async (userId: string, polla: PollaGroup): Promise<void> => {
    try {
      const pollaRef = doc(db, POLLAS_COLLECTION, polla.id);
      const participantUserIds = extractParticipantUserIds(polla.participants);
      const adminIds = Array.from(new Set([userId, ...(polla.adminIds || [])]));

      await setDoc(pollaRef, stripUndefined({
        adminId: userId,
        adminIds,
        admins: polla.admins || [],
        participantUserIds,
        settings: polla.settings,
        participants: polla.participants,
        updatedAt: Timestamp.now()
      }), { merge: true });
    } catch (error) {
      console.error("Error guardando polla:", error);
      throw error;
    }
  },

  /**
   * Actualiza solo los ajustes de una Polla
   */
  updateSettings: async (pollaId: string, settings: AppSettings): Promise<void> => {
    try {
      const pollaRef = doc(db, POLLAS_COLLECTION, pollaId);
      await updateDoc(pollaRef, stripUndefined({
        settings: settings,
        updatedAt: Timestamp.now()
      }));
    } catch (error) {
      console.error("Error actualizando ajustes:", error);
      throw error;
    }
  },

  /**
   * Actualiza la lista de participantes (y sincroniza participantUserIds)
   */
  updateParticipants: async (pollaId: string, participants: Participant[]): Promise<void> => {
    try {
      const pollaRef = doc(db, POLLAS_COLLECTION, pollaId);
      const participantUserIds = extractParticipantUserIds(participants);

      await updateDoc(pollaRef, stripUndefined({
        participants: participants,
        participantUserIds: participantUserIds,
        updatedAt: Timestamp.now()
      }));
    } catch (error) {
      console.error("Error actualizando participantes:", error);
      throw error;
    }
  },

  /**
   * Agrega un co-administrador a la Polla (funciona por UID si existe perfil o directamente por correo)
   */
  addAdmin: async (
    pollaId: string,
    newAdmin: { uid?: string; email: string; displayName?: string; addedAt?: number }
  ): Promise<void> => {
    try {
      const pollaRef = doc(db, POLLAS_COLLECTION, pollaId);
      const snap = await getDoc(pollaRef);
      if (!snap.exists()) throw new Error("Polla no encontrada");

      const data = snap.data();
      const ownerId: string | undefined = data.adminId || data.userId;
      const existingAdminIds: string[] = Array.isArray(data.adminIds) ? data.adminIds : [];
      const existingAdminEmails: string[] = Array.isArray(data.adminEmails) ? data.adminEmails : [];
      const existingAdmins: PollaAdminInfo[] = Array.isArray(data.admins) ? data.admins : [];

      const cleanEmail = (newAdmin.email || "").trim().toLowerCase();
      const realUid = newAdmin.uid && !newAdmin.uid.startsWith("email:") ? newAdmin.uid : "";

      const nextAdminIds = Array.from(new Set([
        ...(ownerId ? [ownerId] : []),
        ...existingAdminIds,
        ...(realUid ? [realUid] : [])
      ]));

      const nextAdminEmails = Array.from(new Set([
        ...existingAdminEmails.map(e => (e || "").trim().toLowerCase()).filter(Boolean),
        ...(cleanEmail ? [cleanEmail] : [])
      ]));

      const cleanNewAdmin: PollaAdminInfo = {
        uid: realUid || `email:${cleanEmail}`,
        email: cleanEmail,
        displayName: (newAdmin.displayName || "").trim() || (cleanEmail ? cleanEmail.split("@")[0] : "Administrador"),
        addedAt: newAdmin.addedAt || Date.now()
      };

      const filteredAdmins = existingAdmins.filter(a => {
        const sameUid = realUid && a.uid === realUid;
        const sameEmail = cleanEmail && (a.email || "").trim().toLowerCase() === cleanEmail;
        return !sameUid && !sameEmail;
      });
      const nextAdmins = [...filteredAdmins, cleanNewAdmin];

      await updateDoc(pollaRef, stripUndefined({
        adminIds: nextAdminIds,
        adminEmails: nextAdminEmails,
        admins: nextAdmins,
        updatedAt: Timestamp.now()
      }));
    } catch (error) {
      console.error("Error agregando administrador:", error);
      throw error;
    }
  },

  /**
   * Elimina un co-administrador de la Polla por UID o correo (nunca permite remover al creador principal)
   */
  removeAdmin: async (
    pollaId: string,
    target: { uid?: string; email?: string } | string
  ): Promise<void> => {
    try {
      const targetUid = typeof target === "string" ? target : (target.uid || "");
      const targetEmail = typeof target === "string" ? "" : (target.email || "").trim().toLowerCase();

      const pollaRef = doc(db, POLLAS_COLLECTION, pollaId);
      const snap = await getDoc(pollaRef);
      if (!snap.exists()) throw new Error("Polla no encontrada");

      const data = snap.data();
      const ownerId: string | undefined = data.adminId || data.userId;
      if (ownerId && targetUid && targetUid === ownerId) {
        throw new Error("No se puede eliminar al creador principal de la polla.");
      }

      const existingAdminIds: string[] = Array.isArray(data.adminIds) ? data.adminIds : [];
      const existingAdminEmails: string[] = Array.isArray(data.adminEmails) ? data.adminEmails : [];
      const existingAdmins: PollaAdminInfo[] = Array.isArray(data.admins) ? data.admins : [];

      const matchedEntry = existingAdmins.find(a =>
        (targetUid && a.uid === targetUid) ||
        (targetEmail && (a.email || "").trim().toLowerCase() === targetEmail)
      );
      const emailToRemove = targetEmail || (matchedEntry?.email || "").trim().toLowerCase();
      const uidToRemove = targetUid || (matchedEntry?.uid && !matchedEntry.uid.startsWith("email:") ? matchedEntry.uid : "");

      const nextAdminIds = Array.from(new Set([
        ...(ownerId ? [ownerId] : []),
        ...existingAdminIds.filter(uid => uid !== uidToRemove)
      ]));

      const nextAdminEmails = existingAdminEmails
        .map(e => (e || "").trim().toLowerCase())
        .filter(e => e && e !== emailToRemove);

      const nextAdmins = existingAdmins.filter(a => {
        const sameUid = uidToRemove && a.uid === uidToRemove;
        const sameEmail = emailToRemove && (a.email || "").trim().toLowerCase() === emailToRemove;
        return !sameUid && !sameEmail;
      });

      await updateDoc(pollaRef, stripUndefined({
        adminIds: nextAdminIds,
        adminEmails: nextAdminEmails,
        admins: nextAdmins,
        updatedAt: Timestamp.now()
      }));
    } catch (error) {
      console.error("Error eliminando administrador:", error);
      throw error;
    }
  },

  /**
   * Obtiene una Polla por su ID
   */
  getPollaById: async (pollaId: string): Promise<PollaGroup | null> => {
    try {
      const docRef = doc(db, POLLAS_COLLECTION, pollaId);
      const snap = await getDoc(docRef);
      if (!snap.exists()) return null;
      return mapDocToPolla(snap.id, snap.data());
    } catch (error) {
      console.error("Error obteniendo polla por ID:", error);
      throw error;
    }
  },

  /**
   * Suscribe a las Pollas que un usuario ADMINISTRA (creador adminId == userId, co-admin en adminIds, o por correo en adminEmails)
   */
  subscribeToUserPollas: (
    userId: string,
    callback: (pollas: PollaGroup[]) => void,
    userEmail?: string | null
  ) => {
    const ownerMap = new Map<string, PollaGroup>();
    const coAdminMap = new Map<string, PollaGroup>();
    const coAdminEmailMap = new Map<string, PollaGroup>();

    const emitMerged = () => {
      const merged = new Map<string, PollaGroup>();
      ownerMap.forEach((v, k) => merged.set(k, v));
      coAdminMap.forEach((v, k) => merged.set(k, v));
      coAdminEmailMap.forEach((v, k) => merged.set(k, v));
      const list = Array.from(merged.values()).sort((a, b) => b.createdAt - a.createdAt);
      callback(list);
    };

    const qOwner = query(collection(db, POLLAS_COLLECTION), where("adminId", "==", userId));
    const qCoAdmin = query(collection(db, POLLAS_COLLECTION), where("adminIds", "array-contains", userId));

    const unsubOwner = onSnapshot(qOwner, (snapshot) => {
      ownerMap.clear();
      snapshot.forEach((d) => {
        ownerMap.set(d.id, mapDocToPolla(d.id, d.data()));
      });
      emitMerged();
    }, (error) => {
      console.error("Error suscribiendo pollas propias:", error);
      emitMerged();
    });

    const unsubCoAdmin = onSnapshot(qCoAdmin, (snapshot) => {
      coAdminMap.clear();
      snapshot.forEach((d) => {
        coAdminMap.set(d.id, mapDocToPolla(d.id, d.data()));
      });
      emitMerged();
    }, (error) => {
      console.error("Error suscribiendo pollas co-admin:", error);
      emitMerged();
    });

    const cleanEmail = (userEmail || "").trim().toLowerCase();
    let unsubCoAdminEmail: (() => void) | null = null;
    if (cleanEmail) {
      const qCoAdminEmail = query(
        collection(db, POLLAS_COLLECTION),
        where("adminEmails", "array-contains", cleanEmail)
      );
      unsubCoAdminEmail = onSnapshot(qCoAdminEmail, (snapshot) => {
        coAdminEmailMap.clear();
        snapshot.forEach((d) => {
          coAdminEmailMap.set(d.id, mapDocToPolla(d.id, d.data()));
        });
        emitMerged();
      }, (error) => {
        console.error("Error suscribiendo pollas co-admin por correo:", error);
        emitMerged();
      });
    }

    return () => {
      unsubOwner();
      unsubCoAdmin();
      if (unsubCoAdminEmail) unsubCoAdminEmail();
    };
  },

  /**
   * Suscribe a las Pollas donde el usuario PARTICIPA (y no administra)
   */
  subscribeToParticipantPollas: (
    userId: string,
    callback: (pollas: PollaGroup[]) => void,
    userEmail?: string | null
  ) => {
    const q = query(collection(db, POLLAS_COLLECTION), where("participantUserIds", "array-contains", userId));
    
    return onSnapshot(q, (snapshot) => {
      const pollas: PollaGroup[] = [];
      snapshot.forEach((d) => {
        const polla = mapDocToPolla(d.id, d.data());
        // Evitar duplicar si también es admin o co-admin
        if (!isUserAdminOfPolla(polla, userId, userEmail)) {
          pollas.push(polla);
        }
      });
      pollas.sort((a, b) => b.createdAt - a.createdAt);
      callback(pollas);
    }, (error) => {
      console.error("Error suscribiendo pollas de participante:", error);
      callback([]);
    });
  },

  /**
   * Crea una solicitud de vinculación pendiente para que un administrador la confirme
   */
  requestLinkToParticipant: async (
    pollaId: string,
    participantId: string,
    user: { uid: string; email: string; name?: string; photoUrl?: string; phone?: string; bankDetails?: string },
    memberIndex?: number
  ): Promise<LinkRequest> => {
    try {
      const pollaRef = doc(db, POLLAS_COLLECTION, pollaId);
      const snap = await getDoc(pollaRef);
      if (!snap.exists()) throw new Error("Polla no encontrada");

      const data = snap.data();
      const participants: Participant[] = data.participants || [];
      const targetP = participants.find(p => p.id === participantId);
      if (!targetP) throw new Error("Participante no encontrado");

      const rawTargetName = (
        typeof memberIndex === 'number'
          ? targetP.members[memberIndex]?.name
          : targetP.members[0]?.name
      ) || "Participante";
      const normalizedTarget = normalizeParticipantName(rawTargetName);

      // Detectar turnos adicionales del mismo integrante (insensible a tildes/mayúsculas/espacios)
      const relatedTurns: number[] = [];
      if (normalizedTarget) {
        participants.forEach(p => {
          if (p.type === 'shared') {
            p.members.forEach(m => {
              if (normalizeParticipantName(m.name) === normalizedTarget && !relatedTurns.includes(p.turnNumber)) {
                relatedTurns.push(p.turnNumber);
              }
            });
          } else {
            const firstName = normalizeParticipantName(p.members?.[0]?.name);
            if (firstName === normalizedTarget && !relatedTurns.includes(p.turnNumber)) {
              relatedTurns.push(p.turnNumber);
            }
          }
        });
      }
      relatedTurns.sort((a, b) => a - b);

      const reqRef = doc(db, POLLAS_COLLECTION, pollaId, LINK_REQUESTS_SUBCOLLECTION, user.uid);
      const requestPayload: Omit<LinkRequest, 'id'> = stripUndefined({
        userId: user.uid,
        userEmail: (user.email || "").trim().toLowerCase(),
        userName: user.name?.trim() || user.email || "Usuario",
        ...(user.photoUrl ? { userPhotoUrl: user.photoUrl } : {}),
        ...(user.phone ? { userPhone: user.phone } : {}),
        ...(user.bankDetails ? { userBankDetails: user.bankDetails } : {}),
        participantId,
        ...(typeof memberIndex === 'number' ? { memberIndex } : {}),
        targetName: rawTargetName.trim(),
        turnNumber: targetP.turnNumber,
        relatedTurns,
        status: 'pending' as const,
        createdAt: Date.now()
      });

      await setDoc(reqRef, requestPayload);
      return { id: user.uid, ...requestPayload };
    } catch (error) {
      console.error("Error enviando solicitud de vinculación:", error);
      throw error;
    }
  },

  /**
   * Cancela una solicitud de vinculación propia
   */
  cancelLinkRequest: async (pollaId: string, userId: string): Promise<void> => {
    try {
      const reqRef = doc(db, POLLAS_COLLECTION, pollaId, LINK_REQUESTS_SUBCOLLECTION, userId);
      await deleteDoc(reqRef);
    } catch (error) {
      console.error("Error cancelando solicitud de vinculación:", error);
      throw error;
    }
  },

  /**
   * Escucha la solicitud de vinculación del usuario actual en una Polla
   */
  subscribeToMyLinkRequest: (
    pollaId: string,
    userId: string,
    callback: (request: LinkRequest | null) => void
  ) => {
    const reqRef = doc(db, POLLAS_COLLECTION, pollaId, LINK_REQUESTS_SUBCOLLECTION, userId);
    return onSnapshot(reqRef, (snap) => {
      if (snap.exists()) {
        callback({ id: snap.id, ...(snap.data() as Omit<LinkRequest, 'id'>) });
      } else {
        callback(null);
      }
    }, (error) => {
      console.error("Error escuchando mi solicitud de vinculación:", error);
      callback(null);
    });
  },

  /**
   * Escucha todas las solicitudes de vinculación pendientes (para Administradores)
   */
  subscribeToPendingLinkRequests: (
    pollaId: string,
    callback: (requests: LinkRequest[]) => void
  ) => {
    const q = query(
      collection(db, POLLAS_COLLECTION, pollaId, LINK_REQUESTS_SUBCOLLECTION),
      where("status", "==", "pending")
    );
    return onSnapshot(q, (snapshot) => {
      const list: LinkRequest[] = snapshot.docs.map(d => ({
        id: d.id,
        ...(d.data() as Omit<LinkRequest, 'id'>)
      }));
      list.sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
      callback(list);
    }, (error) => {
      console.error("Error escuchando solicitudes de vinculación:", error);
      callback([]);
    });
  },

  /**
   * Aprueba una solicitud de vinculación (Admin): vincula al usuario y actualiza la solicitud
   */
  approveLinkRequest: async (
    pollaId: string,
    request: LinkRequest,
    approverUid: string,
    linkAllMatching = true
  ): Promise<{ linkedTurns: number[] }> => {
    try {
      // Buscar datos actualizados del perfil si el usuario ya completó sus datos bancarios
      const latestProfile = await UserService.getUserProfile(request.userId);

      const result = await PollaService.linkUserToParticipant(
        pollaId,
        request.participantId,
        {
          uid: request.userId,
          email: request.userEmail,
          name: request.userName,
          phone: latestProfile?.phone || request.userPhone || "",
          bankDetails: latestProfile?.bankDetails || request.userBankDetails || ""
        },
        request.memberIndex,
        linkAllMatching
      );

      const reqRef = doc(db, POLLAS_COLLECTION, pollaId, LINK_REQUESTS_SUBCOLLECTION, request.userId);
      await updateDoc(reqRef, {
        status: 'approved',
        resolvedAt: Date.now(),
        resolvedBy: approverUid
      });

      return result;
    } catch (error) {
      console.error("Error aprobando solicitud de vinculación:", error);
      throw error;
    }
  },

  /**
   * Rechaza una solicitud de vinculación (Admin)
   */
  rejectLinkRequest: async (
    pollaId: string,
    requesterUid: string,
    approverUid: string
  ): Promise<void> => {
    try {
      const reqRef = doc(db, POLLAS_COLLECTION, pollaId, LINK_REQUESTS_SUBCOLLECTION, requesterUid);
      await updateDoc(reqRef, {
        status: 'rejected',
        resolvedAt: Date.now(),
        resolvedBy: approverUid
      });
    } catch (error) {
      console.error("Error rechazando solicitud de vinculación:", error);
      throw error;
    }
  },

  /**
   * Vincula un usuario autenticado a una casilla de participante en una Polla,
   * y automáticamente a todos los turnos del mismo integrante si linkAllMatching = true
   */
  linkUserToParticipant: async (
    pollaId: string, 
    participantId: string, 
    user: { uid: string; email: string; name?: string; phone?: string; bankDetails?: string },
    memberIndex?: number,
    linkAllMatching = true
  ): Promise<{ linkedTurns: number[] }> => {
    try {
      const pollaRef = doc(db, POLLAS_COLLECTION, pollaId);
      const snap = await getDoc(pollaRef);
      if (!snap.exists()) throw new Error("Polla no encontrada");

      const data = snap.data();
      const participants: Participant[] = data.participants || [];

      // 1. Encontrar el nombre objetivo para vincular todos sus números repetidos
      const targetP = participants.find(p => p.id === participantId);
      if (!targetP) throw new Error("Participante no encontrado");

      const targetName = normalizeParticipantName(
        typeof memberIndex === 'number'
          ? targetP.members[memberIndex]?.name
          : targetP.members[0]?.name
      );

      const linkedTurns: number[] = [];
      const cleanEmail = (user.email || "").trim().toLowerCase();

      // 2. Mapear y asignar a este turno y a todos los que tengan el mismo nombre (normalizado)
      const updatedParticipants = participants.map(p => {
        const isExactTarget = p.id === participantId;

        if (p.type === 'shared') {
          const updatedMembers = p.members.map((m, idx) => {
            const isMatch = (isExactTarget && idx === memberIndex) ||
              (linkAllMatching && targetName && normalizeParticipantName(m.name) === targetName);

            if (isMatch) {
              if (!linkedTurns.includes(p.turnNumber)) linkedTurns.push(p.turnNumber);
              const resolvedBank = m.bankDetails || user.bankDetails || "";
              return stripUndefined({
                ...m,
                userId: user.uid,
                userEmail: cleanEmail,
                phone: m.phone || user.phone || "",
                ...(resolvedBank ? { bankDetails: resolvedBank } : {})
              });
            }
            return m;
          });
          return { ...p, members: updatedMembers };
        } else {
          const firstMember = p.members?.[0] || { name: user.name || 'Participante', phone: '', paymentHistory: {} };
          const isMatch = isExactTarget ||
            (linkAllMatching && targetName && normalizeParticipantName(firstMember.name) === targetName);

          if (isMatch) {
            if (!linkedTurns.includes(p.turnNumber)) linkedTurns.push(p.turnNumber);
            const resolvedBank = firstMember.bankDetails || user.bankDetails || "";
            const updatedMember = stripUndefined({
              ...firstMember,
              userId: user.uid,
              userEmail: cleanEmail,
              phone: firstMember.phone || user.phone || "",
              ...(resolvedBank ? { bankDetails: resolvedBank } : {})
            });
            return {
              ...p,
              userId: user.uid,
              userEmail: cleanEmail,
              members: [updatedMember, ...p.members.slice(1)]
            };
          }
          return p;
        }
      });

      const participantUserIds = extractParticipantUserIds(updatedParticipants);

      await updateDoc(pollaRef, stripUndefined({
        participants: updatedParticipants,
        participantUserIds: participantUserIds,
        updatedAt: Timestamp.now()
      }));

      return { linkedTurns: linkedTurns.sort((a, b) => a - b) };
    } catch (error) {
      console.error("Error vinculando usuario a participante:", error);
      throw error;
    }
  },

  /**
   * Registra el envío de un comprobante de pago para un turno (soporta cubrir varios números del mismo usuario en 1 comprobante)
   */
  submitReceipt: async (
    pollaId: string,
    participantId: string,
    turnNumber: number,
    receiptUrl: string,
    amountReported: number,
    memberIndex?: number,
    extraSlots?: { participantId: string; memberIndex?: number }[]
  ): Promise<void> => {
    try {
      const pollaRef = doc(db, POLLAS_COLLECTION, pollaId);
      const snap = await getDoc(pollaRef);
      if (!snap.exists()) throw new Error("Polla no encontrada");

      const data = snap.data();
      const participants: Participant[] = data.participants || [];
      const allSlots = [
        { participantId, memberIndex },
        ...(extraSlots || [])
      ];

      const newReceipt = {
        status: 'in_review' as const,
        receiptUrl,
        submittedAt: Date.now(),
        amountReported
      };

      const updatedParticipants = participants.map(p => {
        const matchingSlots = allSlots.filter(s => s.participantId === p.id);
        if (matchingSlots.length === 0) return p;

        if (p.type === 'shared') {
          const targetIndices = new Set(
            matchingSlots
              .map(s => s.memberIndex)
              .filter((idx): idx is number => typeof idx === 'number')
          );
          if (targetIndices.size === 0) {
            const pReceipts = { ...(p.paymentReceipts || {}) };
            pReceipts[turnNumber] = newReceipt;
            return { ...p, paymentReceipts: pReceipts };
          }
          const updatedMembers = p.members.map((m, idx) => {
            if (targetIndices.has(idx)) {
              const mReceipts = { ...(m.paymentReceipts || {}) };
              mReceipts[turnNumber] = newReceipt;
              return { ...m, paymentReceipts: mReceipts };
            }
            return m;
          });
          const pReceipts = { ...(p.paymentReceipts || {}) };
          pReceipts[turnNumber] = newReceipt;
          return { ...p, members: updatedMembers, paymentReceipts: pReceipts };
        } else {
          const pReceipts = { ...(p.paymentReceipts || {}) };
          pReceipts[turnNumber] = newReceipt;
          return { ...p, paymentReceipts: pReceipts };
        }
      });

      await updateDoc(pollaRef, stripUndefined({
        participants: updatedParticipants,
        updatedAt: Timestamp.now()
      }));
    } catch (error) {
      console.error("Error enviando comprobante:", error);
      throw error;
    }
  },

  /**
   * Aprueba un comprobante de pago y marca el turno como pagado
   * (si el comprobante cubre varios turnos del mismo usuario con el mismo receiptUrl, los aprueba todos juntos)
   */
  approveReceipt: async (
    pollaId: string,
    participantId: string,
    turnNumber: number,
    memberIndex?: number
  ): Promise<void> => {
    try {
      const pollaRef = doc(db, POLLAS_COLLECTION, pollaId);
      const snap = await getDoc(pollaRef);
      if (!snap.exists()) throw new Error("Polla no encontrada");

      const data = snap.data();
      const participants: Participant[] = data.participants || [];

      // Identificar el receiptUrl objetivo para aprobar juntos todos los números cubiertos por el mismo comprobante
      const originP = participants.find(p => p.id === participantId);
      const sharedReceiptUrl = originP
        ? (originP.type === 'shared' && typeof memberIndex === 'number'
            ? originP.members[memberIndex]?.paymentReceipts?.[turnNumber]?.receiptUrl
            : originP.paymentReceipts?.[turnNumber]?.receiptUrl)
        : undefined;

      const confirmedAt = Date.now();

      const updatedParticipants = participants.map(p => {
        if (p.type === 'shared') {
          let changed = false;
          const updatedMembers = p.members.map((m, idx) => {
            const isExact = p.id === participantId && idx === memberIndex;
            const mReceipt = m.paymentReceipts?.[turnNumber];
            const isSameReceipt = Boolean(sharedReceiptUrl && mReceipt?.receiptUrl === sharedReceiptUrl && mReceipt.status === 'in_review');

            if (isExact || isSameReceipt) {
              changed = true;
              const mHistory = { ...(m.paymentHistory || {}) };
              mHistory[turnNumber] = true;
              const mReceipts = { ...(m.paymentReceipts || {}) };
              if (mReceipts[turnNumber]) {
                mReceipts[turnNumber] = {
                  ...mReceipts[turnNumber],
                  status: 'confirmed',
                  confirmedAt
                };
              }
              return { ...m, paymentHistory: mHistory, paymentReceipts: mReceipts };
            }
            return m;
          });

          if (!changed) return p;

          const allPaid = updatedMembers.every(m => m.paymentHistory?.[turnNumber]);
          const pHistory = { ...(p.paymentHistory || {}) };
          pHistory[turnNumber] = allPaid;

          const pReceipts = { ...(p.paymentReceipts || {}) };
          if (pReceipts[turnNumber] && (!sharedReceiptUrl || pReceipts[turnNumber].receiptUrl === sharedReceiptUrl)) {
            pReceipts[turnNumber] = {
              ...pReceipts[turnNumber],
              status: 'confirmed',
              confirmedAt
            };
          }

          return { ...p, members: updatedMembers, paymentHistory: pHistory, paymentReceipts: pReceipts };
        } else {
          const isExact = p.id === participantId;
          const pReceipt = p.paymentReceipts?.[turnNumber];
          const isSameReceipt = Boolean(sharedReceiptUrl && pReceipt?.receiptUrl === sharedReceiptUrl && pReceipt.status === 'in_review');

          if (!isExact && !isSameReceipt) return p;

          const pHistory = { ...(p.paymentHistory || {}) };
          pHistory[turnNumber] = true;

          const pReceipts = { ...(p.paymentReceipts || {}) };
          if (pReceipts[turnNumber]) {
            pReceipts[turnNumber] = {
              ...pReceipts[turnNumber],
              status: 'confirmed',
              confirmedAt
            };
          }

          return { ...p, paymentHistory: pHistory, paymentReceipts: pReceipts };
        }
      });

      await updateDoc(pollaRef, stripUndefined({
        participants: updatedParticipants,
        updatedAt: Timestamp.now()
      }));
    } catch (error) {
      console.error("Error aprobando comprobante:", error);
      throw error;
    }
  },

  /**
   * Rechaza un comprobante de pago indicando el motivo
   * (si el comprobante cubre varios turnos del mismo usuario con el mismo receiptUrl, los rechaza todos juntos)
   */
  rejectReceipt: async (
    pollaId: string,
    participantId: string,
    turnNumber: number,
    reason: string,
    memberIndex?: number
  ): Promise<void> => {
    try {
      const pollaRef = doc(db, POLLAS_COLLECTION, pollaId);
      const snap = await getDoc(pollaRef);
      if (!snap.exists()) throw new Error("Polla no encontrada");

      const data = snap.data();
      const participants: Participant[] = data.participants || [];

      const originP = participants.find(p => p.id === participantId);
      const sharedReceiptUrl = originP
        ? (originP.type === 'shared' && typeof memberIndex === 'number'
            ? originP.members[memberIndex]?.paymentReceipts?.[turnNumber]?.receiptUrl
            : originP.paymentReceipts?.[turnNumber]?.receiptUrl)
        : undefined;

      const updatedParticipants = participants.map(p => {
        if (p.type === 'shared') {
          let changed = false;
          const updatedMembers = p.members.map((m, idx) => {
            const isExact = p.id === participantId && idx === memberIndex;
            const mReceipt = m.paymentReceipts?.[turnNumber];
            const isSameReceipt = Boolean(sharedReceiptUrl && mReceipt?.receiptUrl === sharedReceiptUrl && mReceipt.status === 'in_review');

            if (isExact || isSameReceipt) {
              changed = true;
              const mReceipts = { ...(m.paymentReceipts || {}) };
              if (mReceipts[turnNumber]) {
                mReceipts[turnNumber] = {
                  ...mReceipts[turnNumber],
                  status: 'rejected',
                  rejectionReason: reason
                };
              }
              return { ...m, paymentReceipts: mReceipts };
            }
            return m;
          });

          if (!changed) return p;

          const pReceipts = { ...(p.paymentReceipts || {}) };
          if (pReceipts[turnNumber] && (!sharedReceiptUrl || pReceipts[turnNumber].receiptUrl === sharedReceiptUrl)) {
            pReceipts[turnNumber] = {
              ...pReceipts[turnNumber],
              status: 'rejected',
              rejectionReason: reason
            };
          }

          return { ...p, members: updatedMembers, paymentReceipts: pReceipts };
        } else {
          const isExact = p.id === participantId;
          const pReceipt = p.paymentReceipts?.[turnNumber];
          const isSameReceipt = Boolean(sharedReceiptUrl && pReceipt?.receiptUrl === sharedReceiptUrl && pReceipt.status === 'in_review');

          if (!isExact && !isSameReceipt) return p;

          const pReceipts = { ...(p.paymentReceipts || {}) };
          if (pReceipts[turnNumber]) {
            pReceipts[turnNumber] = {
              ...pReceipts[turnNumber],
              status: 'rejected',
              rejectionReason: reason
            };
          }

          return { ...p, paymentReceipts: pReceipts };
        }
      });

      await updateDoc(pollaRef, stripUndefined({
        participants: updatedParticipants,
        updatedAt: Timestamp.now()
      }));
    } catch (error) {
      console.error("Error rechazando comprobante:", error);
      throw error;
    }
  },

  /**
   * Elimina una Polla
   */
  deletePolla: async (pollaId: string): Promise<void> => {
    try {
      await deleteDoc(doc(db, POLLAS_COLLECTION, pollaId));
    } catch (error) {
      console.error("Error eliminando polla:", error);
      throw error;
    }
  }
};

/**
 * Servicio para Perfiles de Usuario (Datos Bancarios, Teléfono, FCM)
 */
export const UserService = {
  /**
   * Asegura que el perfil básico del usuario exista en Firestore al iniciar sesión,
   * para que pueda ser encontrado por email al asignar turnos o agregar administradores.
   */
  ensureUserProfile: async (user: { uid: string; email?: string | null; displayName?: string | null }): Promise<void> => {
    try {
      const userRef = doc(db, USERS_COLLECTION, user.uid);
      const cleanEmail = (user.email || "").trim().toLowerCase();
      const snap = await getDoc(userRef);

      if (!snap.exists()) {
        await setDoc(userRef, {
          uid: user.uid,
          displayName: user.displayName || "Usuario",
          email: cleanEmail,
          updatedAt: Date.now()
        }, { merge: true });
      } else {
        const existing = snap.data() as Partial<UserProfile>;
        if (cleanEmail && existing.email !== cleanEmail) {
          await setDoc(userRef, {
            uid: user.uid,
            email: cleanEmail,
            updatedAt: Date.now()
          }, { merge: true });
        }
      }
    } catch (error) {
      console.error("Error asegurando perfil de usuario:", error);
    }
  },

  getUserProfile: async (uid: string): Promise<UserProfile | null> => {
    try {
      const userRef = doc(db, USERS_COLLECTION, uid);
      const snap = await getDoc(userRef);
      if (snap.exists()) {
        return snap.data() as UserProfile;
      }
      return null;
    } catch (error) {
      console.error("Error obteniendo perfil de usuario:", error);
      return null;
    }
  },

  saveUserProfile: async (profile: Partial<UserProfile> & { uid: string }): Promise<void> => {
    try {
      const userRef = doc(db, USERS_COLLECTION, profile.uid);
      const payload = stripUndefined({
        ...profile,
        ...(profile.email !== undefined ? { email: profile.email.trim().toLowerCase() } : {}),
        updatedAt: Date.now()
      });
      await setDoc(userRef, payload, { merge: true });
    } catch (error) {
      console.error("Error guardando perfil de usuario:", error);
      throw error;
    }
  },

  subscribeToUserProfile: (uid: string, callback: (profile: UserProfile | null) => void) => {
    const userRef = doc(db, USERS_COLLECTION, uid);
    return onSnapshot(userRef, (snap) => {
      if (snap.exists()) {
        callback(snap.data() as UserProfile);
      } else {
        callback(null);
      }
    });
  },

  /**
   * Busca un usuario por su correo electrónico (insensible a mayúsculas)
   */
  findUserByEmail: async (email: string): Promise<UserProfile | null> => {
    try {
      const trimmed = email.trim();
      const cleanEmail = trimmed.toLowerCase();
      const q = query(collection(db, USERS_COLLECTION), where("email", "==", cleanEmail));
      const snap = await getDocs(q);
      if (!snap.empty) {
        return snap.docs[0].data() as UserProfile;
      }
      // Fallback para correos guardados con mayúsculas previamente
      if (trimmed !== cleanEmail) {
        const qExact = query(collection(db, USERS_COLLECTION), where("email", "==", trimmed));
        const snapExact = await getDocs(qExact);
        if (!snapExact.empty) {
          return snapExact.docs[0].data() as UserProfile;
        }
      }
      return null;
    } catch (error) {
      console.error("Error buscando usuario por email:", error);
      return null;
    }
  },

  /**
   * Obtiene la lista de usuarios registrados para autocompletado del admin
   */
  getAllUsers: async (): Promise<UserProfile[]> => {
    try {
      const snap = await getDocs(collection(db, USERS_COLLECTION));
      return snap.docs.map(d => d.data() as UserProfile);
    } catch (error) {
      console.error("Error listando usuarios:", error);
      return [];
    }
  }
};
