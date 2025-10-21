import fs from 'fs/promises';
import path from 'path';

export const LOGS_DIR = path.join(process.cwd(), 'data');
export const LOGS_FILE = path.join(LOGS_DIR, 'logs.txt');

// Get today's date in DD-MM-YYYY format (CET timezone)
function getTodayDate() {
  const now = new Date();
  const cetDate = new Date(now.toLocaleString("en-US", {timeZone: "Europe/Warsaw"}));
  const day = String(cetDate.getDate()).padStart(2, '0');
  const month = String(cetDate.getMonth() + 1).padStart(2, '0');
  const year = cetDate.getFullYear();
  return `${day}-${month}-${year}`;
}

// Check if file needs cleaning (different day)
async function needsCleaning() {
  try {
    await fs.access(LOGS_FILE);
  } catch {
    return false;
  }
  
  try {
    const fd = await fs.open(LOGS_FILE, 'r');
    const buffer = Buffer.alloc(20); // First line should be max 20 chars (DD-MM-YYYY)
    await fd.read(buffer, 0, 20, 0);
    await fd.close();
    
    const firstLine = buffer.toString('utf8').split('\n')[0];
    const today = getTodayDate();
    return firstLine !== today;
  } catch {
    return true;
  }
}

// Clean file and write today's date
async function cleanFile() {
  const today = getTodayDate();
  await fs.writeFile(LOGS_FILE, today + '\n');
}

// Add new log entry
export async function addLog(data: any) {
  await fs.mkdir(LOGS_DIR, { recursive: true });
  if (await needsCleaning()) {
    await cleanFile();
  }
  
  const logEntry = JSON.stringify({
    timestamp: Date.now(),
    ...data
  });
  
  await fs.appendFile(LOGS_FILE, logEntry + '\n');
}
