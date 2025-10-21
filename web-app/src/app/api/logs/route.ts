import { NextRequest, NextResponse } from 'next/server';
import fs from 'fs/promises';
import path from 'path';

const LOGS_FILE = path.join(process.cwd(), 'logs.txt');

// Get today's date in DD-MM-YYYY format (CET timezone)
function getTodayDate() {
  const warsawDate = new Date().toLocaleString('en-US', {
    timeZone: 'Europe/Warsaw',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  });
  
  // Parse the date string (format: MM/DD/YYYY)
  const [month, day, year] = warsawDate.split(',')[0].split('/');
  
  // Return in DD-MM-YYYY format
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
  if (await needsCleaning()) {
    await cleanFile();
  }
  
  const logEntry = JSON.stringify({
    timestamp: Date.now(),
    ...data
  });
  
  await fs.appendFile(LOGS_FILE, logEntry + '\n');
}

// Get all logs for today
export async function GET(request: NextRequest) {
  try {
    try {
      await fs.access(LOGS_FILE);
    } catch {
      return NextResponse.json({ logs: [], count: 0 });
    }
    
    if (await needsCleaning()) {
      await cleanFile();
      return NextResponse.json({ logs: [], count: 0 });
    }
    
    const content = await fs.readFile(LOGS_FILE, 'utf8');
    const lines = content.split('\n').slice(1); // Skip first line (date)
    
    const logs = lines
      .filter(line => line.trim())
      .map(line => JSON.parse(line))
      .sort((a, b) => b.timestamp - a.timestamp);
    
    return NextResponse.json({
      logs,
      count: logs.length,
      date: getTodayDate()
    });
  } catch (error) {
    console.error('Error reading logs:', error);
    return NextResponse.json({ error: 'Failed to read logs' }, { status: 500 });
  }
}