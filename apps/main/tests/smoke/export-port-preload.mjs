import { ipcRenderer } from 'electron';

const sendSample = (port) => {
  const buffer = Uint8Array.of(12, 34, 56).buffer;
  port.postMessage({ kind: 'baseline', buffer });
  port.postMessage({ kind: 'frame', buffer }, [buffer]);
  port.postMessage({ kind: 'sender', remaining: buffer.byteLength });
};

ipcRenderer.once('probe:forward', (event) => sendSample(event.ports[0]));
ipcRenderer.once('probe:reverse', () => {
  const { port1, port2 } = new MessageChannel();
  ipcRenderer.postMessage('probe:reverse-port', null, [port1]);
  sendSample(port2);
});
ipcRenderer.once('probe:utility', (event) => sendSample(event.ports[0]));
