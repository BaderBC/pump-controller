import express from 'express';
import bodyParser from 'body-parser';
import path from 'path';
import { Server } from 'ws';

const app = express();
const port = 3000;

app.use(bodyParser.json());

let lastUpdateDate = Date.now();
let statusInfo: any = {};

// WebSocket server setup
const wss = new Server({ noServer: true });

wss.on('connection', (ws) => {
    const sendData = () => {
        if (statusInfo.furnaceTemperature !== null && statusInfo.boilerTemperature !== null) {
            ws.send(
                JSON.stringify({
                    lastUpdateDate,
                    ...statusInfo,
                })
            );
        }
    };

    const interval = setInterval(sendData, 1000);

    ws.on('close', () => {
        clearInterval(interval);
    });
});

// POST endpoint to receive data
app.post('/', (req, res) => {
    statusInfo = req.body;
    lastUpdateDate = Date.now();

    if (typeof statusInfo.furnaceTemperature === 'number' && typeof statusInfo.boilerTemperature === 'number') {
        console.log('\n\nreq.body:', req.body);

        res.status(200).send('Data received successfully');
    } else {
        res.status(400).send('Invalid data');
    }
});

// GET endpoint to serve HTML page with WebSocket
app.get('/', (req, res) => {
    res.sendFile(path.join(__dirname, '/index.html'));
});

// Upgrade the HTTP server to handle WebSocket connections
const server = app.listen(port, () => {
    console.log(`Server running on http://localhost:${port}`);
});

server.on('upgrade', (request, socket, head) => {
    wss.handleUpgrade(request, socket, head, (ws) => {
        wss.emit('connection', ws, request);
    });
});

