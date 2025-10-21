import { getStatusInfo, getLastUpdateDate, addSpreadStatusInfoFunc, removeSpreadStatusInfoFunc } from '@/lib/websocket-state';

export async function GET() {
  const headers = new Headers();
  headers.set('Connection', 'Upgrade');
  headers.set('Upgrade', 'websocket');
  return new Response('Upgrade Required', { status: 426, headers });
}

export function UPGRADE(
  client: import('ws').WebSocket,
) {
  console.log('WebSocket client connected');

  const sendData = () => {
    const statusInfo = getStatusInfo();
    const lastUpdateDate = getLastUpdateDate();
    
    if (statusInfo.furnaceTemperature !== null && statusInfo.boilerTemperature !== null) {
      client.send(
        JSON.stringify({
          lastUpdateDate,
          ...statusInfo,
        })
      );
    }
  };

  addSpreadStatusInfoFunc(sendData);
  sendData(); // Send data when connected

  client.on('close', () => {
    console.log('WebSocket client disconnected');
    removeSpreadStatusInfoFunc(sendData);
  });
}