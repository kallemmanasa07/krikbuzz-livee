
const express = require("express");
const router = express.Router();
const pool = require("../config/db");
const jwt = require("jsonwebtoken");
const { generateCommentary } = require("../services/cricketAI");
// GET all matches
router.get("/", async (req, res) => {
    try {
        const result = await pool.query(
            "SELECT * FROM matches ORDER BY created_at DESC"
        );

        res.status(200).json(result.rows);
    } catch (error) {
        console.error("Error fetching matches:", error.message);
        res.status(500).json({ message: "Error fetching matches" });
    }
});

// GET match score
router.get("/:id/score", async (req, res) => {
    try {
        const { id } = req.params;

        const result = await pool.query(
            `SELECT
                m.id,
                m.team1,
                m.team2,
                m.innings,
                m.status,
                COALESCE(SUM(b.total_runs), 0)::int AS runs,
                COUNT(*) FILTER (
                    WHERE b.is_wicket = TRUE
                )::int AS wickets,
                COUNT(*) FILTER (
                    WHERE b.is_legal = TRUE
                )::int AS legal_balls
             FROM matches m
             LEFT JOIN balls b
                ON b.match_id = m.id
                AND b.innings = m.innings
             WHERE m.id = $1
             GROUP BY m.id`,
            [id]
        );

        if (result.rows.length === 0) {
            return res.status(404).json({
                message: "Match not found"
            });
        }

        const match = result.rows[0];
        const legalBalls = Number(match.legal_balls);

        match.runs = Number(match.runs);
        match.wickets = Number(match.wickets);
        match.legal_balls = legalBalls;
        match.innings = Number(match.innings);

        match.overs =
            `${Math.floor(legalBalls / 6)}.${legalBalls % 6}`;

        match.run_rate = legalBalls > 0
            ? Number((match.runs / (legalBalls / 6)).toFixed(2))
            : 0;

        res.status(200).json(match);

    } catch (error) {
        console.error("Error fetching score:", error.message);
        res.status(500).json({
            message: "Error fetching match score"
        });
    }
});

// GET ball-by-ball commentary
// Returns every ball after the supplied sequence number.
router.get("/:id/balls", async (req, res) => {
    try {
        const { id } = req.params;
        const sinceValue = req.query.since ?? "0";

        if (
            !/^\d+$/.test(String(sinceValue)) ||
            !Number.isSafeInteger(Number(sinceValue))
        ) {
            return res.status(400).json({
                message: "Invalid since value"
            });
        }

        const match = await pool.query(
            "SELECT id FROM matches WHERE id = $1",
            [id]
        );

        if (match.rows.length === 0) {
            return res.status(404).json({
                message: "Match not found"
            });
        }

        const result = await pool.query(
            `SELECT *
             FROM balls
             WHERE match_id = $1 AND seq > $2
             ORDER BY seq ASC`,
            [id, Number(sinceValue)]
        );

        res.status(200).json(
    result.rows.map(ball => ({
        ...ball,
        ai_commentary: generateCommentary(ball)
    }))
);

    } catch (error) {
        console.error("Error fetching balls:", error.message);
        res.status(500).json({
            message: "Error fetching ball commentary"
        });
    }
});

// POST a prediction
router.post("/:id/predictions", async (req, res) => {
    try {
        const { id } = req.params;
        const { innings, over, bucket } = req.body;

        if (
            !Number.isInteger(Number(innings)) ||
            Number(innings) < 1 ||
            !Number.isInteger(Number(over)) ||
            Number(over) < 1 ||
            !["0-5", "6-10", "11+"].includes(bucket)
        ) {
            return res.status(400).json({
                message: "Invalid prediction details"
            });
        }

        // Authentication
        const authHeader = req.headers.authorization;

        if (!authHeader || !authHeader.startsWith("Bearer ")) {
            return res.status(401).json({
                message: "Authentication required"
            });
        }

        let decoded;

        try {
            decoded = jwt.verify(
                authHeader.split(" ")[1],
                process.env.JWT_SECRET
            );
        } catch {
            return res.status(401).json({
                message: "Invalid or expired token"
            });
        }

        const userId = decoded.id;

        if (!userId) {
            return res.status(401).json({
                message: "Invalid user token"
            });
        }

        // Verify match
        const matchResult = await pool.query(
            `SELECT id, innings, status
             FROM matches
             WHERE id = $1`,
            [id]
        );

        if (matchResult.rows.length === 0) {
            return res.status(404).json({
                message: "Match not found"
            });
        }

        const match = matchResult.rows[0];

        if (
            match.status !== "live" ||
            Number(match.innings) !== Number(innings)
        ) {
            return res.status(400).json({
                message: "Match is not accepting predictions"
            });
        }

        // Check whether the over has started
        const ballResult = await pool.query(
            `SELECT id
             FROM balls
             WHERE match_id = $1
             AND innings = $2
             AND over_number = $3
             LIMIT 1`,
            [id, Number(innings), Number(over)]
        );

        if (ballResult.rows.length > 0) {
            return res.status(400).json({
                message: "Predictions are locked for this over"
            });
        }

        // Save prediction
        const result = await pool.query(
            `INSERT INTO predictions
                (match_id, user_id, innings, over_number, bucket)
             VALUES ($1, $2, $3, $4, $5)
             RETURNING *`,
            [
                id,
                userId,
                Number(innings),
                Number(over),
                bucket
            ]
        );

        res.status(201).json({
            message: "Prediction submitted successfully",
            prediction: result.rows[0]
        });

    } catch (error) {
        if (error.code === "23505") {
            return res.status(409).json({
                message: "You have already predicted for this over"
            });
        }

        console.error("Error submitting prediction:", error.message);
        res.status(500).json({
            message: "Error submitting prediction"
        });
    }
});
// GET leaderboard for a match
router.get("/:id/leaderboard", async (req, res) => {
    try {
        const { id } = req.params;

        // Check whether match exists
        const match = await pool.query(
            "SELECT id FROM matches WHERE id = $1",
            [id]
        );

        if (match.rows.length === 0) {
            return res.status(404).json({
                message: "Match not found"
            });
        }

        // Fetch leaderboard
        const result = await pool.query(
            `SELECT
                u.id AS user_id,
                u.name,
                COALESCE(SUM(p.points), 0)::int AS points,
                COUNT(p.id)::int AS predictions
             FROM predictions p
             JOIN users u ON u.id = p.user_id
             WHERE p.match_id = $1
             GROUP BY u.id, u.name
             ORDER BY points DESC, predictions DESC, u.name ASC`,
            [id]
        );

        res.status(200).json({
            match_id: id,
            leaderboard: result.rows
        });

    } catch (error) {
        console.error("Leaderboard error:", error.message);

        res.status(500).json({
            message: "Error fetching leaderboard"
        });
    }
});
module.exports = router;
