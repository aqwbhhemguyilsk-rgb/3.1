
// Lightweight browser WebSocket adapter compatible with GramJS's `websocket` (`w3cwebsocket`) import.
const NativeWS =
  typeof globalThis !== 'undefined' && typeof globalThis.WebSocket !== 'undefined'
    ? globalThis.WebSocket
    : (class {} as unknown as typeof WebSocket);

export const w3cwebsocket = NativeWS;
export const client = NativeWS;
export const server = class {};
export default {
  w3cwebsocket: NativeWS,
  client: NativeWS,
  server,
};
