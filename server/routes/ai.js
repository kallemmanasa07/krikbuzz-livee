const express = require("express");
const router = express.Router();

const pool = require("../config/db");

const {
    answerMatchQuestion,
    generateCommentary
} = require("../services/cricketAI");

// Ask the match
router.post("/:matchId/ask", async (req, res) => {
    try {
        const { matchId } = req.params;
        const { question } = req.body;

        if (
            typeof question !== "string" ||
            question.trim().length < 2 ||
            question.trim().length > 200
        ) {
            return res.status(400).json({
                message: "Enter a question between 2 and 200 characters."
            });
        }

        const answer = await answerMatchQuestion(
            pool,
            matchId,
            question.trim()
        );

        res.json({
            question: question.trim(),
            answer,
            mode: "rule-based"
        });
    } catch (error) {
        console.error("AI question error:", error);

        res.status(500).json({
            message: "Unable to answer your question."
        });
    }
});

// AI commentary
router.get("/:matchId/commentary", async (req, res) => {
    try {
        const result = await pool.query(
            `SELECT *
             FROM balls
             WHERE match_id = $1
             ORDER BY seq DESC
             LIMIT 20`,
            [req.params.matchId]
        );

        res.json(
            result.rows.reverse().map((ball) => ({
                ...ball,
                ai_commentary: generateCommentary(ball)
            }))
        );
    } catch (error) {
        console.error("Commentary error:", error.message);

        res.status(500).json({
            message: "Unable to load commentary."
        });
    }
});

module.exports = router;