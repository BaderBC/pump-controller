import { NextRequest, NextResponse } from 'next/server';
import { updateStatusInfo, updateLastUpdateDate, getSpreadStatusInfoFuncs } from '@/lib/websocket-state';
import { addLog } from '@/lib/logs';

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    
    // Update the shared state
    updateStatusInfo(body);
    updateLastUpdateDate();

    if (typeof body.furnaceTemperature === 'number' && typeof body.boilerTemperature === 'number') {
      console.log('\n\nreq.body:', body);

      // Send info to all connected WebSocket clients
      getSpreadStatusInfoFuncs().forEach(f => f());

      // Log the data
      await addLog(body);

      return NextResponse.json({ message: 'Data received successfully' });
    } else {
      return NextResponse.json({ error: 'Invalid data' }, { status: 400 });
    }
  } catch (error) {
    console.error('Error in POST /api:', error);
    return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 });
  }
}