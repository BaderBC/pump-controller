let lastUpdateDate = Date.now();
let statusInfo: any = {};
let spreadStatusInfoFuncs: (() => void)[] = [];

// Helper functions to update the shared state
export function updateStatusInfo(newData: any) {
  Object.assign(statusInfo, newData);
}

export function updateLastUpdateDate() {
  lastUpdateDate = Date.now();
}

export function UPGRADE(
  client: import('ws').WebSocket,
) {
  console.log('WebSocket client connected');

  const sendData = () => {
    if (statusInfo.furnaceTemperature !== null && statusInfo.boilerTemperature !== null) {
      client.send(
        JSON.stringify({
          lastUpdateDate,
          ...statusInfo,
        })
      );
    }
  };

  spreadStatusInfoFuncs.push(sendData);
  sendData(); // Send data when connected

  client.on('close', () => {
    console.log('WebSocket client disconnected');
    spreadStatusInfoFuncs = spreadStatusInfoFuncs.filter(f => f !== sendData);
  });
}

// Export functions to be used by the API route
export { statusInfo, lastUpdateDate, spreadStatusInfoFuncs };