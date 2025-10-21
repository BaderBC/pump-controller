'use client';

import { useEffect, useState, useRef } from 'react';

export default function Home() {
  const [furnaceTemp, setFurnaceTemp] = useState('Ładowanie...');
  const [boilerTemp, setBoilerTemp] = useState('Ładowanie...');
  const [pumpStatus, setPumpStatus] = useState('Sprawdzanie statusu pompy...');
  const [lastUpdate, setLastUpdate] = useState('Ostatnia Aktualizacja: Ładowanie...');
  const [versionInfo, setVersionInfo] = useState('Wersja: Ładowanie...');
  const [lastUpdateDate, setLastUpdateDate] = useState<Date | null>(null);
  const lastUpdateDateRef = useRef<Date | null>(null);

  useEffect(() => {
    function conjugation(number: number, singular: string, plural: string, plural_genitive: string) {
      number = Math.abs(number);
      if (number === 1) return singular;
      const rest10 = number % 10;
      const rest100 = number % 100;
      if (rest10 > 4 || rest10 < 2 || (rest100 < 15 && rest100 > 11)) return plural_genitive;
      return plural;
    }

    function conjugationMinutes(number: number) {
      return conjugation(number, 'minuta', 'minuty', 'minut');
    }

    function conjugationSeconds(number: number) {
      return conjugation(number, 'sekunda', 'sekundy', 'sekund');
    }

    function updateLastUpdateText() {
      if (!lastUpdateDateRef.current) return;
      const now = new Date();
      const diffInSeconds = Math.floor((now.getTime() - lastUpdateDateRef.current.getTime()) / 1000);
      const minutesAgo = Math.floor(diffInSeconds / 60);
      const secondsAgo = diffInSeconds % 60;
      setLastUpdate(`Ostatnia aktualizacja: ${minutesAgo} ${conjugationMinutes(minutesAgo)} i ${secondsAgo} ${conjugationSeconds(secondsAgo)} temu`);
    }

    const interval = setInterval(updateLastUpdateText, 1000);

    let protocol = window.location.toString().startsWith("https") ? "wss://" : "ws://";
    const ws = new WebSocket(protocol + window.location.host + '/api/ws');

    ws.onmessage = (event) => {
      const data = JSON.parse(event.data);
      
      if (data.furnaceTemperature !== undefined && data.boilerTemperature !== undefined) {
        setFurnaceTemp(data.furnaceTemperature.toFixed(1));
        setBoilerTemp(data.boilerTemperature.toFixed(1));
        const newDate = new Date(data.lastUpdateDate);
        setLastUpdateDate(newDate);
        lastUpdateDateRef.current = newDate;
      }

      if (data.isPumpOn !== undefined) {
        if (data.isPumpOn) {
          setPumpStatus("Pompa włączona");
        } else {
          setPumpStatus("Pompa wyłączona");
        }
      }

      if (data.deviceVersion) {
        const ipText = data.localIP ? ` | IP: ${data.localIP}` : '';
        setVersionInfo(`Wersja: v${data.deviceVersion}${ipText}`);
      }
    };

    ws.onopen = () => {
      console.log("Connected to WebSocket");
    };

    ws.onerror = (error) => {
      console.error("WebSocket error:", error);
    };

    return () => {
      clearInterval(interval);
      ws.close();
    };
  }, []); // Empty dependency array - only run once on mount

  return (
    <div style={{
      boxSizing: 'border-box',
      margin: 0,
      padding: 0,
      fontFamily: 'Arial, sans-serif',
      backgroundColor: '#f4f4f4',
      color: '#333',
      /* padding: '20px', */
      width: '100vw',
      height: '100vh',
      overflow: 'hidden'
    }}>
      <h1 style={{
        textAlign: 'center',
        color: '#444',
        marginBottom: '30px',
        fontSize: '2rem'
      }}>
        Temperatura na żywo
      </h1>
      
      <div style={{
        backgroundColor: '#fff',
        borderRadius: '8px',
        boxShadow: '0 4px 6px rgba(0, 0, 0, 0.1)',
        padding: '20px',
        maxWidth: '600px',
        margin: '0 auto'
      }}>
        <div style={{
          fontSize: '1.2rem',
          marginBottom: '20px',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          borderBottom: '1px solid #eee',
          paddingBottom: '10px'
        }}>
          <p>Temperatura pieca:&nbsp;&nbsp;</p>
          <span>{furnaceTemp} °C</span>
        </div>
        
        <div style={{
          fontSize: '1.2rem',
          marginBottom: '20px',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          borderBottom: '1px solid #eee',
          paddingBottom: '10px'
        }}>
          <p>Temperatura boilera:</p>
          <span>{boilerTemp} °C</span>
        </div>
        
        <div style={{
          textAlign: 'center',
          fontSize: '1.2rem',
          fontWeight: 'bold',
          color: pumpStatus.includes('włączona') ? '#fff' : '#fff',
          backgroundColor: pumpStatus.includes('włączona') ? '#28a745' : '#dc3545',
          marginTop: '20px',
          padding: '10px',
          border: '1px solid #ccc',
          borderRadius: '8px'
        }}>
          {pumpStatus}
        </div>
        
        <p style={{ textAlign: 'center', marginTop: '20px' }}>
          {lastUpdate}
        </p>
      </div>
      
      <footer style={{
        width: '100%',
        textAlign: 'center',
        marginTop: '20px',
        color: '#777',
        fontSize: '0.9rem',
        position: 'absolute',
        bottom: 0,
        marginBottom: '1em'
      }}>
        {versionInfo}
      </footer>
    </div>
  );
}