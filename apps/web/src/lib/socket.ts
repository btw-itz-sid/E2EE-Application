import { io, type Socket } from 'socket.io-client';

let socket: Socket | null = null;

export function connectCipherSocket(): Socket {
  if (socket && socket.connected) return socket;
  if (socket) {
    socket.connect();
    return socket;
  }
  const url = process.env.NEXT_PUBLIC_SOCKET_URL || '/';
  socket = io(url, {
    withCredentials: true,
    transports: ['polling', 'websocket'],
    reconnection: true,
    reconnectionAttempts: Infinity,
    reconnectionDelay: 800,
    reconnectionDelayMax: 5000,
  });
  return socket;
}

export function getCipherSocket(): Socket | null {
  return socket;
}

export function disconnectCipherSocket(): void {
  if (socket) {
    socket.disconnect();
    socket = null;
  }
}
