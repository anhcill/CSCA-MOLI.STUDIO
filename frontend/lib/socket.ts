import { io, Socket } from 'socket.io-client';
import { clearStoredAuth } from './utils/axios';

const SOCKET_URL = process.env.NEXT_PUBLIC_SOCKET_URL || process.env.NEXT_PUBLIC_API_URL?.replace('/api', '') || 'http://localhost:5000';

let socket: Socket | null = null;
let reconnectAttempts = 0;
let studyStationLobbyRefs = 0;
const REVOKED_SESSION_MESSAGES = [
  'Token has been revoked',
  'Session has been revoked',
  'Authentication failed',
];

type MessageHandler = (message: unknown) => void;
type DeleteMessageHandler = (data: { messageId: number; senderId: number }) => void;
type UnreadCountHandler = (count: number) => void;
type NotificationHandler = (notification: unknown) => void;
type TypingHandler = (data: { userId: number; partnerId: number }) => void;
type ConnectionChangeHandler = (connected: boolean) => void;
export type StudyRoomPresencePayload = {
  roomCode: string;
  peerId: string;
  name: string;
  avatar?: string | null;
  isCameraOn: boolean;
  isMicOn: boolean;
  statusText: string;
  isHost?: boolean;
  cameraFrame?: string | null;
};
export type StudyRoomParticipantsEvent = {
  roomCode: string;
  memberCount: number;
  participants: Array<{
    peerId: string;
    userId?: number | null;
    name: string;
    avatar?: string | null;
    isCameraOn: boolean;
    isMicOn: boolean;
    statusText: string;
    isHost?: boolean;
    cameraFrame?: string | null;
    lastSeen: number;
  }>;
};
export type StudyRoomParticipantUpdatedEvent = {
  roomCode: string;
  memberCount: number;
  participant: StudyRoomParticipantsEvent['participants'][number];
};
type StudyStationChatHandler = (chat: any) => void;
type StudyStationRoomsUpdatedHandler = (event: { timestamp?: number; action?: string; roomCode?: string; memberCount?: number }) => void;
type StudyRoomMessageHandler = (message: any) => void;
type StudyRoomParticipantsHandler = (data: StudyRoomParticipantsEvent) => void;
type StudyRoomParticipantUpdatedHandler = (data: StudyRoomParticipantUpdatedEvent) => void;
type StudyRoomClosedHandler = (data: { roomCode: string }) => void;

const messageHandlers = new Set<MessageHandler>();
const deleteMessageHandlers = new Set<DeleteMessageHandler>();
const unreadCountHandlers = new Set<UnreadCountHandler>();
const notificationHandlers = new Set<NotificationHandler>();
const typingHandlers = new Set<TypingHandler>();
const stoppedTypingHandlers = new Set<TypingHandler>();
const connectionChangeHandlers = new Set<ConnectionChangeHandler>();
const studyStationChatHandlers = new Set<StudyStationChatHandler>();
const studyStationRoomsUpdatedHandlers = new Set<StudyStationRoomsUpdatedHandler>();
const studyRoomMessageHandlers = new Set<StudyRoomMessageHandler>();
const studyRoomParticipantsHandlers = new Set<StudyRoomParticipantsHandler>();
const studyRoomParticipantUpdatedHandlers = new Set<StudyRoomParticipantUpdatedHandler>();
const studyRoomClosedHandlers = new Set<StudyRoomClosedHandler>();

function getToken(): string | null {
  if (typeof window === 'undefined') return null;
  const fromSession = sessionStorage.getItem('token');
  if (fromSession) return fromSession;
  try {
    const persisted = JSON.parse(localStorage.getItem('auth-storage') || 'null')?.state;
    return typeof persisted?.token === 'string' && persisted.token ? persisted.token : null;
  } catch {
    return null;
  }
}

export function initSocket(): Socket {
  const token = getToken();
  if (!token) {
    console.warn('[Socket] No token found, skipping socket init');
    return null as unknown as Socket;
  }

  if (socket) {
    socket.auth = { token };
    if (!socket.connected) socket.connect();
    return socket;
  }

  socket = io(SOCKET_URL, {
    auth: { token },
    transports: ['websocket', 'polling'],
    reconnection: true,
    reconnectionDelay: 1000,
    reconnectionDelayMax: 5000,
    reconnectionAttempts: Infinity,
    timeout: 20000,
    autoConnect: true,
  });

  socket.on('connect', () => {
    console.log('[Socket] Connected:', socket?.id);
    reconnectAttempts = 0;
    if (studyStationLobbyRefs > 0) {
      socket?.emit('study_station:join_lobby');
    }
    connectionChangeHandlers.forEach((handler) => handler(true));
  });

  socket.on('disconnect', (reason) => {
    console.log('[Socket] Disconnected:', reason);
    connectionChangeHandlers.forEach((handler) => handler(false));
    if (reason === 'io server disconnect') {
      socket?.connect();
    }
  });

  socket.on('connect_error', (err) => {
    reconnectAttempts++;
    console.warn(`[Socket] Connection error (attempt ${reconnectAttempts}):`, err.message);
    if (REVOKED_SESSION_MESSAGES.some((message) => err.message.includes(message))) {
      clearStoredAuth();
      socket?.disconnect();
      socket = null;
      if (typeof window !== 'undefined' && window.location.pathname !== '/login') {
        window.location.href = '/login';
      }
    }
  });

  // ─── Message events ─────────────────────────────────────────────────────────
  socket.on('new_message', (message) => {
    messageHandlers.forEach(handler => handler(message));
  });

  socket.on('message_notification', (data) => {
    messageHandlers.forEach(handler => handler(data.message));
  });

  socket.on('message_deleted', (data: { messageId: number; senderId: number }) => {
    deleteMessageHandlers.forEach(handler => handler(data));
  });

  // ─── Unread count events ──────────────────────────────────────────────────
  socket.on('unread_count_update', (data: { count: number }) => {
    unreadCountHandlers.forEach(handler => handler(data.count));
  });

  // ─── Notification events ──────────────────────────────────────────────────
  socket.on('notification', (notification) => {
    notificationHandlers.forEach(handler => handler(notification));
  });

  // ─── Typing indicator events ───────────────────────────────────────────────
  socket.on('user_typing', (data: { userId: number; partnerId: number }) => {
    typingHandlers.forEach(handler => handler(data));
  });

  socket.on('user_stopped_typing', (data: { userId: number; partnerId: number }) => {
    stoppedTypingHandlers.forEach(handler => handler(data));
  });

  // ─── Study Station realtime events ─────────────────────────────────────────
  socket.on('study_station:chat_message', (chat) => {
    studyStationChatHandlers.forEach((handler) => handler(chat));
  });

  socket.on('study_station:rooms_updated', (event) => {
    studyStationRoomsUpdatedHandlers.forEach((handler) => handler(event));
  });

  socket.on('study_room:message', (message) => {
    studyRoomMessageHandlers.forEach((handler) => handler(message));
  });

  socket.on('study_room:participants', (data: StudyRoomParticipantsEvent) => {
    studyRoomParticipantsHandlers.forEach((handler) => handler(data));
  });

  socket.on('study_room:participant_updated', (data: StudyRoomParticipantUpdatedEvent) => {
    studyRoomParticipantUpdatedHandlers.forEach((handler) => handler(data));
  });

  socket.on('study_room:closed', (data: { roomCode: string }) => {
    studyRoomClosedHandlers.forEach((handler) => handler(data));
  });

  return socket;
}

export function disconnectSocket() {
  if (socket) {
    socket.disconnect();
    socket = null;
  }
}

export function getSocket(): Socket | null {
  return socket;
}

export function isConnected(): boolean {
  return socket?.connected ?? false;
}

// ─── Room management ──────────────────────────────────────────────────────────

export function joinConversation(partnerId: number) {
  if (socket?.connected) {
    socket.emit('join_conversation', partnerId);
  }
}

export function leaveConversation(partnerId: number) {
  if (socket?.connected) {
    socket.emit('leave_conversation', partnerId);
  }
}

// ─── Typing indicator ─────────────────────────────────────────────────────────

export function startTyping(partnerId: number) {
  if (socket?.connected) {
    socket.emit('typing_start', partnerId);
  }
}

export function stopTyping(partnerId: number) {
  if (socket?.connected) {
    socket.emit('typing_stop', partnerId);
  }
}

// ─── Subscribe / Unsubscribe ─────────────────────────────────────────────────

export function onNewMessage(handler: MessageHandler) {
  messageHandlers.add(handler);
  return () => messageHandlers.delete(handler);
}

export function onMessageDeleted(handler: DeleteMessageHandler) {
  deleteMessageHandlers.add(handler);
  return () => deleteMessageHandlers.delete(handler);
}

export function onUnreadCountUpdate(handler: UnreadCountHandler) {
  unreadCountHandlers.add(handler);
  return () => unreadCountHandlers.delete(handler);
}

export function onNotification(handler: NotificationHandler) {
  notificationHandlers.add(handler);
  return () => notificationHandlers.delete(handler);
}

export function onTyping(handler: TypingHandler) {
  typingHandlers.add(handler);
  return () => typingHandlers.delete(handler);
}

export function onStoppedTyping(handler: TypingHandler) {
  stoppedTypingHandlers.add(handler);
  return () => stoppedTypingHandlers.delete(handler);
}

export function onSocketConnectionChange(handler: ConnectionChangeHandler) {
  connectionChangeHandlers.add(handler);
  return () => connectionChangeHandlers.delete(handler);
}

// ─── Study Station realtime helpers ───────────────────────────────────────────

export function joinStudyStationLobby() {
  studyStationLobbyRefs += 1;
  if (studyStationLobbyRefs === 1 && socket?.connected) {
    socket.emit('study_station:join_lobby');
  }
}

export function leaveStudyStationLobby() {
  studyStationLobbyRefs = Math.max(0, studyStationLobbyRefs - 1);
  if (studyStationLobbyRefs === 0 && socket?.connected) {
    socket.emit('study_station:leave_lobby');
  }
}

export function joinStudyRoomSocket(
  payload: StudyRoomPresencePayload,
  ack?: (res: { ok?: boolean; roomCode?: string; memberCount?: number; participants?: StudyRoomParticipantsEvent['participants'] }) => void
) {
  if (socket?.connected) {
    socket.emit('study_room:join', payload, ack);
    return true;
  }
  return false;
}

export function syncStudyRoomPresenceSocket(
  payload: StudyRoomPresencePayload,
  ack?: (res: { ok?: boolean; roomCode?: string; memberCount?: number; participants?: StudyRoomParticipantsEvent['participants'] }) => void
) {
  if (socket?.connected) {
    socket.emit('study_room:presence', payload, ack);
    return true;
  }
  return false;
}

export function leaveStudyRoomSocket(roomCode: string, peerId: string) {
  if (socket?.connected) {
    socket.emit('study_room:leave', { roomCode, peerId });
    return true;
  }
  return false;
}

export function onStudyStationChatMessage(handler: StudyStationChatHandler) {
  studyStationChatHandlers.add(handler);
  return () => studyStationChatHandlers.delete(handler);
}

export function onStudyStationRoomsUpdated(handler: StudyStationRoomsUpdatedHandler) {
  studyStationRoomsUpdatedHandlers.add(handler);
  return () => studyStationRoomsUpdatedHandlers.delete(handler);
}

export function onStudyRoomMessage(handler: StudyRoomMessageHandler) {
  studyRoomMessageHandlers.add(handler);
  return () => studyRoomMessageHandlers.delete(handler);
}

export function onStudyRoomParticipants(handler: StudyRoomParticipantsHandler) {
  studyRoomParticipantsHandlers.add(handler);
  return () => studyRoomParticipantsHandlers.delete(handler);
}

export function onStudyRoomParticipantUpdated(handler: StudyRoomParticipantUpdatedHandler) {
  studyRoomParticipantUpdatedHandlers.add(handler);
  return () => studyRoomParticipantUpdatedHandlers.delete(handler);
}

export function onStudyRoomClosed(handler: StudyRoomClosedHandler) {
  studyRoomClosedHandlers.add(handler);
  return () => studyRoomClosedHandlers.delete(handler);
}

// ─── Re-export types ──────────────────────────────────────────────────────────
export type { Socket };
