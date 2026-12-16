import { useEffect, useRef, useState } from "react";
import { getAuthToken, getOrgSlug } from "../services/api";

interface WSEvent {
  type: string;
  podId?: string;
  payload?: unknown;
}

export type WSStatus = "connecting" | "connected" | "disconnected";

export interface UseWebSocketOptions {
  /** `user` subscribes to events for the signed-in user (e.g. invites), independent of any org. */
  channel?: "user";
}

/**
 * Subscribe to real-time PIM events. The server multiplexes rooms by `podId` query param;
 * use roomId `"global"` for org-wide broadcasts (e.g. project context updates).
 */
export function useWebSocket(
  roomId: string | undefined,
  onEvent: (event: WSEvent) => void,
  options: UseWebSocketOptions = {},
): WSStatus {
  const { channel } = options;
  const wsRef = useRef<WebSocket | null>(null);
  const reconnectTimeout = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const onEventRef = useRef(onEvent);
  onEventRef.current = onEvent;
  const [status, setStatus] = useState<WSStatus>("disconnected");

  useEffect(() => {
    if (!roomId) {
      setStatus("disconnected");
      return;
    }

    const stableRoomId = roomId;
    let closed = false;

    function connect() {
      if (closed) return;

      setStatus("connecting");
      const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
      const params = new URLSearchParams(channel ? { channel } : { podId: stableRoomId });
      const token = getAuthToken();
      if (token) params.set("token", token);
      const orgSlug = channel ? null : getOrgSlug();
      if (orgSlug) params.set("org", orgSlug);
      const ws = new WebSocket(`${protocol}//${window.location.host}/ws?${params.toString()}`);
      wsRef.current = ws;

      ws.onopen = () => {
        if (!closed) setStatus("connected");
      };

      ws.onmessage = (event) => {
        try {
          const data = JSON.parse(event.data) as WSEvent;
          onEventRef.current(data);
        } catch {
          // ignore malformed messages
        }
      };

      ws.onclose = () => {
        if (!closed) {
          setStatus("disconnected");
          // Reconnect with backoff
          reconnectTimeout.current = setTimeout(connect, 2000);
        }
      };

      ws.onerror = () => {
        ws.close();
      };
    }

    connect();

    return () => {
      closed = true;
      setStatus("disconnected");
      clearTimeout(reconnectTimeout.current);
      wsRef.current?.close();
    };
  }, [roomId, channel]);

  return status;
}
