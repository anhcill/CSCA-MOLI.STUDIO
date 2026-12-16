const STUDY_STATION_LOBBY_ROOM = "study-station:lobby";
const PRESENCE_TTL_MS = 45 * 1000; // 45s heartbeat TTL
const MAX_CAMERA_FRAME_LENGTH = 35000; // ~25KB decoded JPEG thumbnail

// Map<roomCode, Map<peerId, participant>>
const roomParticipantsMap = new Map();

// Periodically prune abandoned rooms from memory so idle rooms never leak RAM
const pruneTimer = setInterval(() => {
  const now = Date.now();
  for (const [code, roomMap] of roomParticipantsMap.entries()) {
    for (const [peerId, participant] of roomMap.entries()) {
      if (now - participant.lastSeen > PRESENCE_TTL_MS) {
        roomMap.delete(peerId);
      }
    }
    if (roomMap.size === 0) {
      roomParticipantsMap.delete(code);
    }
  }
}, 60 * 1000);
if (typeof pruneTimer.unref === "function") {
  pruneTimer.unref();
}

function normalizeRoomCode(roomCode) {
  return String(roomCode || "").trim().toUpperCase();
}

function getStudyRoomSocketName(roomCode) {
  return `study-room:${normalizeRoomCode(roomCode)}`;
}

function getActiveParticipants(roomCode) {
  const code = normalizeRoomCode(roomCode);
  const roomMap = roomParticipantsMap.get(code);
  if (!roomMap) return [];
  const now = Date.now();
  const active = [];
  for (const [peerId, participant] of roomMap.entries()) {
    if (now - participant.lastSeen > PRESENCE_TTL_MS) {
      roomMap.delete(peerId);
    } else {
      active.push(participant);
    }
  }
  if (roomMap.size === 0) {
    roomParticipantsMap.delete(code);
  }
  return active;
}

function sanitizeCameraFrame(isCameraOn, rawFrame) {
  if (
    isCameraOn &&
    typeof rawFrame === "string" &&
    rawFrame.startsWith("data:image/") &&
    rawFrame.length <= MAX_CAMERA_FRAME_LENGTH
  ) {
    return rawFrame;
  }
  return null;
}

function upsertParticipant(roomCode, data = {}) {
  const code = normalizeRoomCode(roomCode);
  if (!code) {
    return { roomCode: "", participants: [], memberCount: 0, countChanged: false };
  }

  const prevCount = getActiveParticipants(code).length;
  if (!roomParticipantsMap.has(code)) {
    roomParticipantsMap.set(code, new Map());
  }
  const roomMap = roomParticipantsMap.get(code);
  const peerId = String(data.peerId || "").trim().slice(0, 80);
  if (!peerId) {
    const active = getActiveParticipants(code);
    return { roomCode: code, participants: active, memberCount: active.length, countChanged: false };
  }

  const isCameraOn = Boolean(data.isCameraOn);
  const participant = {
    peerId,
    userId: data.userId ?? null,
    name: String(data.name || "Sĩ tử CSCA").trim().slice(0, 50) || "Sĩ tử CSCA",
    avatar: data.avatar || null,
    isCameraOn,
    isMicOn: Boolean(data.isMicOn),
    statusText: String(data.statusText || "Đang tập trung học").trim().slice(0, 100),
    isHost: Boolean(data.isHost),
    cameraFrame: sanitizeCameraFrame(isCameraOn, data.cameraFrame),
    lastSeen: Date.now(),
  };

  roomMap.set(peerId, participant);
  const participants = getActiveParticipants(code);
  return {
    roomCode: code,
    participant,
    participants,
    memberCount: participants.length,
    countChanged: participants.length !== prevCount,
  };
}

function removeParticipant(roomCode, peerId) {
  const code = normalizeRoomCode(roomCode);
  const cleanPeerId = String(peerId || "").trim().slice(0, 80);
  if (!code) {
    return { roomCode: "", participants: [], memberCount: 0, countChanged: false };
  }

  const prevCount = getActiveParticipants(code).length;
  const roomMap = roomParticipantsMap.get(code);
  if (roomMap && cleanPeerId) {
    roomMap.delete(cleanPeerId);
  }
  const participants = getActiveParticipants(code);
  return {
    roomCode: code,
    participants,
    memberCount: participants.length,
    countChanged: participants.length !== prevCount,
  };
}

function clearRoomParticipants(roomCode) {
  const code = normalizeRoomCode(roomCode);
  if (code) {
    roomParticipantsMap.delete(code);
  }
}

function broadcastRoomParticipants(io, roomCode, participants) {
  if (!io) return;
  const code = normalizeRoomCode(roomCode);
  if (!code) return;
  io.to(getStudyRoomSocketName(code)).emit("study_room:participants", {
    roomCode: code,
    memberCount: participants.length,
    participants,
  });
}

function broadcastParticipantUpdated(io, roomCode, participant, memberCount, excludeSocketId = null) {
  if (!io || !participant) return;
  const code = normalizeRoomCode(roomCode);
  if (!code) return;
  const target = excludeSocketId
    ? io.to(getStudyRoomSocketName(code)).except(excludeSocketId)
    : io.to(getStudyRoomSocketName(code));
  target.emit("study_room:participant_updated", {
    roomCode: code,
    memberCount,
    participant,
  });
}

function broadcastRoomsUpdated(io, payload = {}) {
  if (!io) return;
  io.to(STUDY_STATION_LOBBY_ROOM).emit("study_station:rooms_updated", {
    timestamp: Date.now(),
    ...payload,
  });
}

module.exports = {
  STUDY_STATION_LOBBY_ROOM,
  PRESENCE_TTL_MS,
  normalizeRoomCode,
  getStudyRoomSocketName,
  getActiveParticipants,
  upsertParticipant,
  removeParticipant,
  clearRoomParticipants,
  broadcastRoomParticipants,
  broadcastParticipantUpdated,
  broadcastRoomsUpdated,
};
