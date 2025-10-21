'use client';

import { useState } from 'react';
import { Area, AreaChart, CartesianGrid, XAxis, YAxis } from 'recharts';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { ChartConfig, ChartContainer, ChartTooltip, ChartTooltipContent } from '@/components/ui/chart';
import { useWebSocket } from '@/hooks/useWebSocket';

type TimeRange = '1h' | '6h' | '24h';

const chartConfig = {
  furnaceTemperature: {
    label: "Temperatura pieca",
    color: "#dc2626", // Red for furnace (fire)
  },
  boilerTemperature: {
    label: "Temperatura boilera", 
    color: "#2563eb", // Blue for boiler (water)
  },
} satisfies ChartConfig;

export function TemperatureChart() {
  const { logs, isConnected } = useWebSocket();
  const [timeRange, setTimeRange] = useState<TimeRange>('1h');

  const getFilteredData = () => {
    const now = Date.now();
    const timeRanges = {
      '1h': 60 * 60 * 1000,
      '6h': 6 * 60 * 60 * 1000,
      '24h': 24 * 60 * 60 * 1000,
    };

    const cutoff = now - timeRanges[timeRange];
    const filtered = logs.filter(log => log.timestamp >= cutoff);

    const rawData = filtered.map(log => ({
      time: new Date(log.timestamp).toLocaleTimeString('pl-PL', { 
        hour: '2-digit', 
        minute: '2-digit' 
      }),
      furnaceTemperature: log.furnaceTemperature,
      boilerTemperature: log.boilerTemperature,
      timestamp: log.timestamp,
    })).sort((a, b) => a.timestamp - b.timestamp);

    // Apply smoothing using moving average
    return smoothData(rawData);
  };

  const smoothData = (data: any[]) => {
    if (data.length <= 3) return data;

    const windowSize = Math.min(3, Math.max(1, Math.floor(data.length / 10))); // Adaptive window size
    
    return data.map((point, index) => {
      const start = Math.max(0, index - Math.floor(windowSize / 2));
      const end = Math.min(data.length, start + windowSize);
      const window = data.slice(start, end);
      
      const avgFurnace = window.reduce((sum, p) => sum + p.furnaceTemperature, 0) / window.length;
      const avgBoiler = window.reduce((sum, p) => sum + p.boilerTemperature, 0) / window.length;
      
      return {
        ...point,
        furnaceTemperature: Math.round(avgFurnace * 10) / 10, // Round to 1 decimal
        boilerTemperature: Math.round(avgBoiler * 10) / 10,
      };
    });
  };

  const chartData = getFilteredData();

  if (logs.length === 0) {
    return (
      <Card style={{ marginTop: '20px' }}>
        <CardContent style={{ padding: '20px', textAlign: 'center' }}>
          {isConnected ? 'Brak danych do wyświetlenia' : 'Ładowanie wykresu...'}
        </CardContent>
      </Card>
    );
  }

  if (chartData.length === 0) {
    return (
      <Card style={{ marginTop: '20px' }}>
        <CardContent style={{ padding: '20px', textAlign: 'center' }}>
          Brak danych do wyświetlenia
        </CardContent>
      </Card>
    );
  }

  return (
    <Card style={{ marginTop: '20px', maxWidth: '600px', margin: '20px auto 0 auto' }}>
      <CardHeader style={{ paddingBottom: '10px' }}>
        <CardTitle style={{ fontSize: '1.1rem', marginBottom: '10px' }}>
          Wykres temperatur
        </CardTitle>
        <div style={{ display: 'flex', gap: '8px' }}>
          {(['1h', '6h', '24h'] as TimeRange[]).map((range) => (
            <button
              key={range}
              onClick={() => setTimeRange(range)}
              style={{
                padding: '4px 8px',
                fontSize: '0.8rem',
                border: '1px solid #ddd',
                borderRadius: '8px',
                backgroundColor: timeRange === range ? '#007bff' : 'white',
                color: timeRange === range ? 'white' : 'black',
                cursor: 'pointer',
              }}
            >
              {range}
            </button>
          ))}
        </div>
      </CardHeader>
      <CardContent style={{ padding: '10px', overflow: 'hidden' }}>
        <ChartContainer config={chartConfig} style={{ height: '200px', width: '100%' }}>
          <AreaChart
            data={chartData}
            width={undefined}
            height={200}
            margin={{
              left: 5,
              right: 5,
              top: 5,
              bottom: 5,
            }}
          >
            <CartesianGrid strokeDasharray="3 3" stroke="#f0f0f0" />
            <XAxis 
              dataKey="time" 
              tick={{ fontSize: 12 }}
              interval="preserveStartEnd"
            />
            <YAxis 
              tick={{ fontSize: 12 }}
              domain={['dataMin - 2', 'dataMax + 2']}
            />
            <ChartTooltip content={<ChartTooltipContent />} />
            <defs>
              <linearGradient id="fillFurnace" x1="0" y1="0" x2="0" y2="1">
                <stop offset="5%" stopColor="#dc2626" stopOpacity={0.8} />
                <stop offset="95%" stopColor="#dc2626" stopOpacity={0.1} />
              </linearGradient>
              <linearGradient id="fillBoiler" x1="0" y1="0" x2="0" y2="1">
                <stop offset="5%" stopColor="#2563eb" stopOpacity={0.8} />
                <stop offset="95%" stopColor="#2563eb" stopOpacity={0.1} />
              </linearGradient>
            </defs>
            <Area
              dataKey="furnaceTemperature"
              type="monotone"
              fill="url(#fillFurnace)"
              fillOpacity={0.6}
              stroke="#dc2626"
              strokeWidth={2}
              isAnimationActive={false}
            />
            <Area
              dataKey="boilerTemperature"
              type="monotone"
              fill="url(#fillBoiler)"
              fillOpacity={0.6}
              stroke="#2563eb"
              strokeWidth={2}
              isAnimationActive={false}
            />
          </AreaChart>
        </ChartContainer>
      </CardContent>
    </Card>
  );
}
