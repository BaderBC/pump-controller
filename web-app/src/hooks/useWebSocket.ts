import { useEffect, useState, useRef } from 'react';

interface LogEntry {
  timestamp: number;
  furnaceTemperature: number;
  boilerTemperature: number;
  isPumpOn: boolean;
  deviceVersion?: string;
  localIP?: string;
}

export function useWebSocket() {
  const [logs, setLogs] = useState<LogEntry[]>([]);
  const [isConnected, setIsConnected] = useState(false);
  const wsRef = useRef<WebSocket | null>(null);

  useEffect(() => {
    // Fetch initial logs
    const fetchInitialLogs = async () => {
      try {
        const response = await fetch('/api/logs');
        if (response.ok) {
          const data = await response.json();
          setLogs(data.logs || []);
        }
      } catch (error) {
        console.error('Error fetching initial logs:', error);
      }
    };

    fetchInitialLogs();

    // Set up WebSocket connection
    let protocol = window.location.toString().startsWith("https") ? "wss://" : "ws://";
    const ws = new WebSocket(protocol + window.location.host + '/api/ws');
    wsRef.current = ws;

    ws.onopen = () => {
      console.log("WebSocket connected for logs");
      setIsConnected(true);
    };

    ws.onmessage = (event) => {
      const data = JSON.parse(event.data);
      
      // Add new log entry to the beginning of the array
      if (data.furnaceTemperature !== undefined && data.boilerTemperature !== undefined) {
        setLogs(prevLogs => {
          const newLog = {
            timestamp: data.lastUpdateDate,
            furnaceTemperature: data.furnaceTemperature,
            boilerTemperature: data.boilerTemperature,
            isPumpOn: data.isPumpOn || false,
            deviceVersion: data.deviceVersion,
            localIP: data.localIP,
          };
          
          // Add to beginning and keep only last 24 hours of data
          const twentyFourHoursAgo = Date.now() - (24 * 60 * 60 * 1000);
          const filteredLogs = prevLogs.filter(log => log.timestamp >= twentyFourHoursAgo);
          
          return [newLog, ...filteredLogs];
        });
      }
    };

    ws.onclose = () => {
      console.log("WebSocket disconnected for logs");
      setIsConnected(false);
    };

    ws.onerror = (error) => {
      console.error("WebSocket error for logs:", error);
      setIsConnected(false);
    };

    return () => {
      if (wsRef.current) {
        wsRef.current.close();
      }
    };
  }, []);

  return { logs, isConnected };
}
