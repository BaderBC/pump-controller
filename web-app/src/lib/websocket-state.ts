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

export function getStatusInfo() {
  return statusInfo;
}

export function getLastUpdateDate() {
  return lastUpdateDate;
}

export function getSpreadStatusInfoFuncs() {
  return spreadStatusInfoFuncs;
}

export function addSpreadStatusInfoFunc(func: () => void) {
  spreadStatusInfoFuncs.push(func);
}

export function removeSpreadStatusInfoFunc(func: () => void) {
  spreadStatusInfoFuncs = spreadStatusInfoFuncs.filter(f => f !== func);
}
