import { useCallback, useEffect, useRef, useState } from 'react';
import type { CallSignal } from '../types';

export function useRealtimeWS(
  uid: string | null,
  onCallSignal?: (signal: CallSignal) => void
) {
  const wsRef = useRef<WebSocket | null>(null);
  const onCallSignalRef = useRef(onCallSignal);
  onCallSignalRef.current = onCallSignal;

  const [onlineUsers, setOnlineUsers] = useState<Set<string>>(new Set());
  const [typingByChat, setTypingByChat] = useState<Record<string, boolean>>({});
  const typingTimers = useRef<Record<string, ReturnType<typeof setTimeout>>>({});

  useEffect(() => {
    if (!uid) {
      setOnlineUsers(new Set());
      setTypingByChat({});
      return;
    }

    let cancelled = false;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;

    function connect() {
      if (cancelled) return;
      const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const socket = new WebSocket(`${proto}//${window.location.host}/ws`);
      wsRef.current = socket;

      socket.onopen = () => {
        socket.send(JSON.stringify({ type: 'auth', uid }));
      };

      socket.onmessage = (event) => {
        try {
          const msg = JSON.parse(event.data) as {
            type?: string;
            onlineUserIds?: string[];
            chatId?: string;
            senderId?: string;
            isTyping?: boolean;
          };

          if (msg.type === 'presence:list' && Array.isArray(msg.onlineUserIds)) {
            setOnlineUsers(new Set(msg.onlineUserIds));
          } else if (msg.type === 'typing' && msg.chatId && msg.senderId !== uid) {
            const chatId = msg.chatId;
            setTypingByChat((prev) => ({ ...prev, [chatId]: Boolean(msg.isTyping) }));
            if (typingTimers.current[chatId]) {
              clearTimeout(typingTimers.current[chatId]);
            }
            if (msg.isTyping) {
              typingTimers.current[chatId] = setTimeout(() => {
                setTypingByChat((prev) => ({ ...prev, [chatId]: false }));
              }, 3500);
            }
          } else if (msg.type && msg.type.startsWith('call:')) {
            onCallSignalRef.current?.(msg as unknown as CallSignal);
          }
        } catch {
          // Ignore invalid socket messages
        }
      };

      socket.onclose = () => {
        if (!cancelled) {
          reconnectTimer = setTimeout(connect, 2500);
        }
      };
    }

    connect();

    return () => {
      cancelled = true;
      if (reconnectTimer) clearTimeout(reconnectTimer);
      Object.values(typingTimers.current).forEach(clearTimeout);
      wsRef.current?.close();
      wsRef.current = null;
    };
  }, [uid]);

  const sendTyping = useCallback((chatId: string, recipientId: string, isTyping: boolean) => {
    const socket = wsRef.current;
    if (socket && socket.readyState === WebSocket.OPEN) {
      socket.send(JSON.stringify({ type: 'typing', chatId, recipientId, isTyping }));
    }
  }, []);

  const sendCallSignal = useCallback((signal: CallSignal) => {
    const socket = wsRef.current;
    if (socket && socket.readyState === WebSocket.OPEN) {
      socket.send(JSON.stringify(signal));
      return true;
    }
    return false;
  }, []);

  return { onlineUsers, typingByChat, sendTyping, sendCallSignal };
}
