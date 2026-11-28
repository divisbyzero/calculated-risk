// Messaging between the host window and the board window.
// Both windows are pages of the same site, so a BroadcastChannel connects
// them directly; no server is involved.
//
// Messages:
//   board -> host   { type: MSG.hello }   the board window just opened
//   board -> host   { type: MSG.ping }    every PING_INTERVAL ms
//   host  -> board  { type: MSG.state, state }   what the board shows

import { APP_ID } from './config.js';

const CHANNEL_NAME = APP_ID;

export const MSG = { hello: 'hello', ping: 'ping', state: 'state' };

// The board pings this often; the host treats it as gone after missing a
// few pings (BOARD_TIMEOUT), and refreshes its status chip every
// STATUS_INTERVAL.
export const PING_INTERVAL = 1500;
export const BOARD_TIMEOUT = 3 * PING_INTERVAL;
export const STATUS_INTERVAL = 2000;

export const syncSupported = typeof BroadcastChannel !== 'undefined';

export function openChannel(onMessage) {
  if (!syncSupported) return { send() {} };
  const channel = new BroadcastChannel(CHANNEL_NAME);
  channel.onmessage = (event) => onMessage(event.data);
  return { send: (msg) => channel.postMessage(msg) };
}
