const startBallSimulator = require("./simulator");
const { generateCommentary } = require("./services/cricketAI");
const aiRoutes = require("./routes/ai");
const express = require("express");
const cors = require("cors");
const http = require("http");
const { Server } = require("socket.io");
const { WebSocketServer, WebSocket } = require("ws");

const pool = require("./config/db");

require("dotenv").config();

const app = express();
const server = http.createServer(app);

app.use(cors());
app.use(express.json());

// Backend home route
app.get("/", (req, res) => {
    res.status(200).json({
        message: "Welcome to KrikBuzz Live Cricket API",
        status: "Backend Running Successfully"
    });
});

// Health API
app.get("/api/health", (req, res) => {
    res.status(200).json({
        status: "ok"
    });
});

// Authentication routes
const authRoutes = require("./routes/auth");
app.use("/api/auth", authRoutes);


// Match routes
const matchRoutes = require("./routes/matches");
app.use("/api/matches", matchRoutes);
app.use("/api/ai", aiRoutes);

// Socket.IO configuration (existing React frontend)
const io = new Server(server, {
    cors: {
        origin: "*",
        methods: ["GET", "POST"]
    }
});

// Standard WebSocket server
const wss = new WebSocketServer({
    noServer: true
});

// Handle WebSocket upgrade
server.on("upgrade", (request, socket, head) => {
    let pathname;

    try {
        pathname = new URL(
            request.url,
            `http://${request.headers.host}`
        );
    } catch {
        socket.destroy();
        return;
    }

    if (pathname.pathname !== "/ws") {
        socket.destroy();
        return;
    }

    wss.handleUpgrade(request, socket, head, (ws) => {
        wss.emit("connection", ws, request);
    });
});

// WebSocket connection and missed-ball replay
wss.on("connection", async (ws, request) => {
    const url = new URL(
        request.url,
        `http://${request.headers.host}`
    );

    const matchId = url.searchParams.get("matchId");
    const sinceValue = url.searchParams.get("since") || "0";

    const since = Number(sinceValue);

    if (
        !matchId ||
        !Number.isSafeInteger(since) ||
        since < 0
    ) {
        ws.close(1008, "Invalid matchId or since value");
        return;
    }

    ws.matchId = matchId;
    ws.replaying = true;
    ws.pendingBalls = [];

    console.log(
        `WebSocket fan connected: match=${matchId}, since=${since}`
    );

    try {
        const matchResult = await pool.query(
            "SELECT id FROM matches WHERE id = $1",
            [matchId]
        );

        if (matchResult.rows.length === 0) {
            ws.close(1008, "Match not found");
            return;
        }

        // Fetch all missed balls in sequence order
        const result = await pool.query(
            `SELECT *
             FROM balls
             WHERE match_id = $1 AND seq > $2
             ORDER BY seq ASC`,
            [matchId, since]
        );

        let lastSeq = since;

        // Send replay before sending queued live balls
        for (const ball of result.rows) {
            if (ws.readyState !== WebSocket.OPEN) return;

           const message = {
    type: "ball",
    ...ball,
    ai_commentary: generateCommentary(ball)
};
            ws.send(JSON.stringify(message));
            lastSeq = Math.max(lastSeq, Number(ball.seq));
        }

        // Send balls generated while replay was loading
        ws.pendingBalls.sort(
            (a, b) => Number(a.seq) - Number(b.seq)
        );

        for (const ball of ws.pendingBalls) {
            const seq = Number(ball.seq);

            if (seq <= lastSeq) continue;
            if (ws.readyState !== WebSocket.OPEN) return;

            ws.send(JSON.stringify({
                type: "ball",
                ...ball
            }));

            lastSeq = seq;
        }

        ws.pendingBalls = [];
        ws.replaying = false;

        console.log(
            `Replay completed: match=${matchId}, lastSeq=${lastSeq}`
        );

    } catch (error) {
        console.error("WebSocket replay error:", error.message);

        if (ws.readyState === WebSocket.OPEN) {
            ws.close(1011, "Unable to replay match data");
        }
    }

    ws.on("close", () => {
        console.log(`WebSocket fan disconnected: ${matchId}`);
    });

    ws.on("error", (error) => {
        console.error("WebSocket error:", error.message);
    });
});

// Broadcast every new ball to Socket.IO and standard WebSocket fans

function broadcastBall(ball) {
    const enrichedBall = {
        ...ball,
        ai_commentary: generateCommentary(ball)
    };

    const message = {
        type: "ball",
        ...enrichedBall
    };

    // Send live ball and generated commentary to React
    io.emit("ball", enrichedBall);

    // Send live ball and commentary to standard WebSocket fans
    for (const client of wss.clients) {
        if (
            client.readyState !== WebSocket.OPEN ||
            client.matchId !== String(ball.match_id)
        ) {
            continue;
        }

        if (client.replaying) {
            client.pendingBalls.push(enrichedBall);
        } else {
            client.send(JSON.stringify(message));
        }
    }
}


// Start server
const PORT = process.env.PORT || 5000;

server.listen(PORT, () => {
    console.log(`Krikbuzz Live running on port ${PORT}`);
    console.log("Standard WebSocket endpoint: /ws");

    // Start automatic cricket ball simulator
    startBallSimulator(io, broadcastBall);
});