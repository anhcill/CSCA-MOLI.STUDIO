const { Server } = require('socket.io');
const jwt = require('jsonwebtoken');
const db = require('../config/database');
const { ADMIN_ROOM } = require('./riskCenterRealtime');
const DeviceSessionService = require('../services/deviceSessionService');
const {
  STUDY_STATION_LOBBY_ROOM,
  normalizeRoomCode,
  getStudyRoomSocketName,
  upsertParticipant,
  removeParticipant,
  broadcastRoomParticipants,
  broadcastParticipantUpdated,
  broadcastRoomsUpdated,
} = require('../services/studyStationPresence');

const ADMIN_PRESENCE_ROOM = 'admin:presence';

function sanitizePresencePath(value) {
  if (typeof value !== 'string') return '/';
  const path = value.trim().slice(0, 500);
  return path.startsWith('/') ? path : '/';
}

function sanitizePresenceTitle(value) {
  return typeof value === 'string' ? value.trim().slice(0, 160) : '';
}

function notifyPresenceChanged(io) {
  io.to(ADMIN_PRESENCE_ROOM).emit('presence:changed', { timestamp: Date.now() });
}

function isAdminRole(role) {
  return role === 'admin' || role === 'super_admin' || (
    typeof role === 'string' && role.endsWith('_admin')
  );
}

/**
 * Initialize Socket.io server
 * @param {import('http').Server} httpServer - The HTTP server instance
 */
function initSocket(httpServer) {
  const allowedOrigins = [
    process.env.FRONTEND_URL || 'http://localhost:3000',
    'https://csca-moli-studio.vercel.app',
    'https://molycsca.com',
    'https://www.molycsca.com',
    'https://molystudio.online',
    'https://www.molystudio.online',
    'https://moli.studio',
    'https://www.moli.studio',
  ];

  const io = new Server(httpServer, {
    cors: {
      origin: (origin, callback) => {
        if (!origin) return callback(null, true); // allow no-origin (mobile apps, etc.)
        const allowed = allowedOrigins.some(
          pattern => {
            if (pattern.includes('*')) {
              const regex = new RegExp('^' + pattern.replace(/\./g, '\\.').replace(/\*/g, '.*') + '$');
              return regex.test(origin);
            }
            return origin === pattern;
          }
        );
        if (allowed) return callback(null, true);
        callback(new Error(`CORS: origin ${origin} not allowed`));
      },
      methods: ['GET', 'POST'],
      credentials: true,
    },
    transports: ['websocket', 'polling'],
    pingTimeout: 60000,
    pingInterval: 25000,
  });

  // ─── Auth Middleware ────────────────────────────────────────────────────────
  io.use(async (socket, next) => {
    const token = socket.handshake.auth?.token || socket.handshake.query?.token;
    if (!token) {
      return next(new Error('Authentication required'));
    }

    try {
      const decoded = jwt.verify(token, process.env.JWT_SECRET);
      if (!decoded.id) {
        return next(new Error('Invalid token'));
      }

      // Check blacklist
      if (decoded.jti) {
        const { rows } = await db.query(
          'SELECT 1 FROM token_blacklist WHERE token_jti = $1 LIMIT 1',
          [decoded.jti]
        );
        if (rows.length > 0) {
          return next(new Error('Token has been revoked'));
        }

        const activeSession = await DeviceSessionService.assertActiveSession(decoded.jti, decoded.id);
        if (!activeSession) {
          return next(new Error('Session has been revoked'));
        }
      }

      const userStatusRes = await db.query(
        'SELECT is_active, device_limit_locked_at FROM users WHERE id = $1 LIMIT 1',
        [decoded.id]
      );
      const userStatus = userStatusRes.rows[0];
      if (!userStatus || userStatus.is_active === false) {
        return next(new Error('Account disabled'));
      }
      if (userStatus.device_limit_locked_at) {
        return next(new Error('DEVICE_LIMIT_LOCKED'));
      }

      socket.user = {
        id: decoded.id,
        email: decoded.email,
        role: decoded.role || 'student',
        is_vip: decoded.is_vip === true,
      };

      next();
    } catch (error) {
      if (error.name === 'TokenExpiredError') {
        return next(new Error('Token expired'));
      }
      return next(new Error('Authentication failed'));
    }
  });

  // ─── Connection Handler ────────────────────────────────────────────────────
  io.on('connection', (socket) => {
    const userId = socket.user.id;
    console.log(`[Socket] User ${userId} connected (${socket.id})`);
    const connectedAt = new Date().toISOString();
    socket.data.presence = {
      path: '/',
      title: '',
      visible: true,
      connectedAt,
      lastSeenAt: connectedAt,
    };

    // Join personal room for receiving private messages
    socket.join(`user:${userId}`);
    notifyPresenceChanged(io);

    socket.on('presence:update', (payload = {}) => {
      const safePayload = payload && typeof payload === 'object' ? payload : {};
      socket.data.presence = {
        ...socket.data.presence,
        path: sanitizePresencePath(safePayload.path),
        title: sanitizePresenceTitle(safePayload.title),
        visible: safePayload.visible !== false,
        lastSeenAt: new Date().toISOString(),
      };
      notifyPresenceChanged(io);
    });

    socket.on('presence:heartbeat', (payload = {}) => {
      const safePayload = payload && typeof payload === 'object' ? payload : {};
      socket.data.presence = {
        ...socket.data.presence,
        path: sanitizePresencePath(safePayload.path || socket.data.presence?.path),
        title: sanitizePresenceTitle(safePayload.title || socket.data.presence?.title),
        visible: safePayload.visible !== false,
        lastSeenAt: new Date().toISOString(),
      };
    });

    socket.on('join_admin_presence', () => {
      if (isAdminRole(socket.user.role)) {
        socket.join(ADMIN_PRESENCE_ROOM);
        socket.emit('admin_presence_joined');
      }
    });

    socket.on('leave_admin_presence', () => {
      socket.leave(ADMIN_PRESENCE_ROOM);
    });

    // ─── Admin Risk Center room ───────────────────────────────────────────
    socket.on('join_admin_risk_center', () => {
      if (['admin', 'super_admin'].includes(socket.user.role)) {
        socket.join(ADMIN_ROOM);
        socket.emit('admin_risk_center_joined');
      }
    });

    socket.on('leave_admin_risk_center', () => {
      socket.leave(ADMIN_ROOM);
    });

    socket.on('join_exam_monitor', async (examId) => {
      const parsedExamId = parseInt(examId, 10);
      if (!Number.isFinite(parsedExamId) || parsedExamId <= 0) return;

      try {
        const { rows } = await db.query(
          `SELECT 1
           FROM exam_rooms room
           JOIN exam_proctor_assignments epa ON epa.room_id = room.id
           WHERE room.exam_id = $1 AND epa.proctor_id = $2
           LIMIT 1`,
          [parsedExamId, userId],
        );
        const canJoin = socket.user.role === 'admin' || rows.length > 0;
        if (canJoin) {
          socket.join(`exam-monitor:${parsedExamId}`);
          socket.emit('exam_monitor_joined', { examId: parsedExamId });
        }
      } catch (error) {
        socket.emit('exam_monitor_error', { message: 'Unable to join exam monitor' });
      }
    });

    socket.on('leave_exam_monitor', (examId) => {
      const parsedExamId = parseInt(examId, 10);
      if (Number.isFinite(parsedExamId) && parsedExamId > 0) {
        socket.leave(`exam-monitor:${parsedExamId}`);
      }
    });

    // Join conversation rooms
    socket.on('join_conversation', async (partnerId) => {
      const roomName = getConversationRoom(userId, parseInt(partnerId));
      socket.join(roomName);
      console.log(`[Socket] User ${userId} joined room: ${roomName}`);
    });

    socket.on('leave_conversation', (partnerId) => {
      const roomName = getConversationRoom(userId, parseInt(partnerId));
      socket.leave(roomName);
    });

    // ─── Typing indicator ───────────────────────────────────────────────
    socket.on('typing_start', (partnerId) => {
      const roomName = getConversationRoom(userId, parseInt(partnerId));
      socket.to(roomName).emit('user_typing', { userId, partnerId });
    });

    socket.on('typing_stop', (partnerId) => {
      const roomName = getConversationRoom(userId, parseInt(partnerId));
      socket.to(roomName).emit('user_stopped_typing', { userId, partnerId });
    });

    // ─── Study Station realtime rooms & presence ─────────────────────────
    const leaveCurrentStudyRoom = (explicitRoomCode, explicitPeerId) => {
      const current = socket.data.studyRoom;
      const targetCode = normalizeRoomCode(explicitRoomCode || current?.roomCode);
      const targetPeerId = String(explicitPeerId || current?.peerId || `user-${userId}`).slice(0, 80);
      if (!targetCode) return;

      socket.leave(getStudyRoomSocketName(targetCode));
      if (current && current.roomCode === targetCode) {
        socket.data.studyRoom = null;
      }

      const result = removeParticipant(targetCode, targetPeerId);
      if (result.countChanged) {
        db.query('UPDATE study_rooms SET member_count = $1 WHERE UPPER(code) = $2', [
          result.memberCount,
          targetCode,
        ]).catch(() => {});
        broadcastRoomsUpdated(io, { roomCode: targetCode, memberCount: result.memberCount });
      }
      broadcastRoomParticipants(io, targetCode, result.participants);
    };

    socket.on('study_station:join_lobby', () => {
      socket.join(STUDY_STATION_LOBBY_ROOM);
    });

    socket.on('study_station:leave_lobby', () => {
      socket.leave(STUDY_STATION_LOBBY_ROOM);
    });

    socket.on('study_room:join', (payload = {}, ack) => {
      const roomCode = normalizeRoomCode(payload?.roomCode);
      if (!roomCode) {
        if (typeof ack === 'function') ack({ ok: false, message: 'Mã phòng không hợp lệ' });
        return;
      }

      const peerId = String(payload?.peerId || `user-${userId}`).trim().slice(0, 80);
      if (socket.data.studyRoom && socket.data.studyRoom.roomCode !== roomCode) {
        leaveCurrentStudyRoom(socket.data.studyRoom.roomCode, socket.data.studyRoom.peerId);
      }

      socket.join(getStudyRoomSocketName(roomCode));
      socket.data.studyRoom = { roomCode, peerId };

      const result = upsertParticipant(roomCode, {
        peerId,
        userId,
        name: payload?.name || socket.user?.email?.split('@')[0] || 'Sĩ tử CSCA',
        avatar: payload?.avatar || null,
        isCameraOn: Boolean(payload?.isCameraOn),
        isMicOn: Boolean(payload?.isMicOn),
        statusText: payload?.statusText || 'Đang tập trung học',
        isHost: Boolean(payload?.isHost),
        cameraFrame: payload?.cameraFrame || null,
      });

      if (result.countChanged) {
        db.query('UPDATE study_rooms SET member_count = $1 WHERE UPPER(code) = $2', [
          result.memberCount,
          roomCode,
        ]).catch(() => {});
        broadcastRoomsUpdated(io, { roomCode, memberCount: result.memberCount });
      }
      broadcastRoomParticipants(io, roomCode, result.participants);

      if (typeof ack === 'function') {
        ack({
          ok: true,
          roomCode,
          memberCount: result.memberCount,
          participants: result.participants,
        });
      }
    });

    socket.on('study_room:presence', (payload = {}, ack) => {
      const roomCode = normalizeRoomCode(payload?.roomCode || socket.data.studyRoom?.roomCode);
      if (!roomCode) {
        if (typeof ack === 'function') ack({ ok: false });
        return;
      }

      const peerId = String(payload?.peerId || socket.data.studyRoom?.peerId || `user-${userId}`).trim().slice(0, 80);
      const isCameraOn = Boolean(payload?.isCameraOn);
      const isMicOn = Boolean(payload?.isMicOn);
      const statusText = String(payload?.statusText || 'Đang tập trung học').trim().slice(0, 100);
      const prevMeta = socket.data.studyRoomMeta;
      const now = Date.now();
      const stateChanged =
        !prevMeta ||
        prevMeta.roomCode !== roomCode ||
        prevMeta.isCameraOn !== isCameraOn ||
        prevMeta.isMicOn !== isMicOn ||
        prevMeta.statusText !== statusText;

      // Throttle routine heartbeats per socket (min 2.5s) while allowing instant state toggles
      if (!stateChanged && prevMeta && now - prevMeta.lastSentAt < 2500) {
        if (typeof ack === 'function') ack({ ok: true, throttled: true });
        return;
      }

      if (!socket.data.studyRoom || socket.data.studyRoom.roomCode !== roomCode) {
        socket.join(getStudyRoomSocketName(roomCode));
        socket.data.studyRoom = { roomCode, peerId };
      }
      socket.data.studyRoomMeta = { roomCode, isCameraOn, isMicOn, statusText, lastSentAt: now };

      const result = upsertParticipant(roomCode, {
        peerId,
        userId,
        name: payload?.name || socket.user?.email?.split('@')[0] || 'Sĩ tử CSCA',
        avatar: payload?.avatar || null,
        isCameraOn,
        isMicOn,
        statusText,
        isHost: Boolean(payload?.isHost),
        cameraFrame: payload?.cameraFrame || null,
      });

      if (result.countChanged) {
        db.query('UPDATE study_rooms SET member_count = $1 WHERE UPPER(code) = $2', [
          result.memberCount,
          roomCode,
        ]).catch(() => {});
        broadcastRoomsUpdated(io, { roomCode, memberCount: result.memberCount });
        broadcastRoomParticipants(io, roomCode, result.participants);
      } else {
        // Delta broadcast: only send this single participant's update instead of all N camera frames
        broadcastParticipantUpdated(io, roomCode, result.participant, result.memberCount, socket.id);
      }

      if (typeof ack === 'function') {
        ack({
          ok: true,
          roomCode,
          memberCount: result.memberCount,
        });
      }
    });

    socket.on('study_room:leave', (payload = {}) => {
      leaveCurrentStudyRoom(payload?.roomCode, payload?.peerId);
    });

    // ─── Disconnect ───────────────────────────────────────────────────────
    socket.on('disconnect', (reason) => {
      console.log(`[Socket] User ${userId} disconnected: ${reason}`);
      if (socket.data.studyRoom) {
        leaveCurrentStudyRoom(socket.data.studyRoom.roomCode, socket.data.studyRoom.peerId);
      }
      notifyPresenceChanged(io);
    });

    // ─── Ping/Pong for keep-alive ─────────────────────────────────────────
    socket.on('ping_server', () => {
      socket.emit('pong_server', { timestamp: Date.now() });
    });
  });

  return io;
}

/**
 * Get unique room name for a conversation between two users
 * Ensures same room name regardless of who initiates
 */
function getConversationRoom(userA, userB) {
  const [a, b] = [Math.min(userA, userB), Math.max(userA, userB)];
  return `conv:${a}:${b}`;
}

/**
 * Emit a new message event to the appropriate conversation room
 * Call this from messageController after saving a message to DB
 */
function emitNewMessage(io, senderId, receiverId, message) {
  const roomName = getConversationRoom(senderId, receiverId);
  io.to(roomName).emit('new_message', message);

  // Also emit to receiver's personal room (for when they're not in the conversation)
  io.to(`user:${receiverId}`).emit('message_notification', {
    type: 'new_message',
    message,
    fromUserId: senderId,
  });
}

/**
 * Emit unread count update to a specific user
 */
function emitUnreadCount(io, userId, count) {
  io.to(`user:${userId}`).emit('unread_count_update', { count });
}

/**
 * Emit a notification event to a specific user
 */
function emitNotification(io, userId, notification) {
  io.to(`user:${userId}`).emit('notification', notification);
}

module.exports = {
  initSocket,
  emitNewMessage,
  emitUnreadCount,
  emitNotification,
  getConversationRoom,
};
