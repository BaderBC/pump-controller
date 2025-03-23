import express from 'express';
import bodyParser from 'body-parser';
import path from 'path';
import {Server} from 'ws';

const app = express();
const port = 3000;

app.use(bodyParser.json());

let furnaceTemperature: number | null = null;
let boilerTemperature: number | null = null;
let isPumpOn: boolean | null = null;
let lastUpdateDate: number | null = null;
let deviceVersion: string | null = null;

// WebSocket server setup
const wss = new Server({noServer: true});

wss.on('connection', (ws) => {
    const sendData = () => {
        if (furnaceTemperature !== null && boilerTemperature !== null) {
            ws.send(
                JSON.stringify({
                    furnaceTemperature,
                    boilerTemperature,
                    lastUpdateDate,
                    isPumpOn,
		    deviceVersion,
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
    furnaceTemperature = req.body.furnaceTemperature;
    boilerTemperature = req.body.boilerTemperature;
    isPumpOn = req.body.isPumpOn;
    deviceVersion = req.body.deviceVersion;
    lastUpdateDate = Date.now();

    if (typeof furnaceTemperature === 'number' && typeof boilerTemperature === 'number') {
        console.log(`Furnace Temperature: ${furnaceTemperature}C`);
        console.log(`Boiler Temperature: ${boilerTemperature}C`);
        console.log(`Pump status: ${isPumpOn ? "on" : "off"}`);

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

