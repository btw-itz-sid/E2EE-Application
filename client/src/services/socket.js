import { io } from 'socket.io-client';

let socketInstance = null;

export function connectSocket(token) {
  if (socketInstance) {
    socketInstance.disconnect();
  }
  socketInstance = io('/', {
    auth: { token },
    transports: ['websocket', 'polling'],
  });
  return socketInstance;
}

export function getSocket() {
  return socketInstance;
}

export function disconnectSocket() {
  if (socketInstance) {
    socketInstance.disconnect();
    socketInstance = null;
  }
}
