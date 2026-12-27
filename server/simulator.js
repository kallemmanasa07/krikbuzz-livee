
const pool = require("./config/db");

// Convert total over runs into prediction bucket
function getBucket(runs) {
    if (runs <= 5) return "0-5";
    if (runs <= 10) return "6-10";
    return "11+";
}

// Calculate prediction points after an over is completed
async function scorePredictions(matchId, innings, overNumber) {
    try {
        // Verify that six legal balls are completed
        const result = await pool.query(
            `SELECT
                COALESCE(SUM(total_runs), 0)::int AS total,
                COUNT(*) FILTER (
                    WHERE is_legal = TRUE
                )::int AS legal_balls
             FROM balls
             WHERE match_id = $1
             AND innings = $2
             AND over_number = $3`,
            [matchId, innings, overNumber]
        );

        const actualRuns = Number(result.rows[0].total);
        const legalBalls = Number(result.rows[0].legal_balls);

        if (legalBalls !== 6) return;

        const actualBucket = getBucket(actualRuns);

        const buckets = ["0-5", "6-10", "11+"];
        const actualIndex = buckets.indexOf(actualBucket);

        // Award 10 points for correct prediction,
        // 3 points for adjacent prediction,
        // 0 points otherwise.
        const scoring = await pool.query(
            `UPDATE predictions
             SET points = CASE
                 WHEN bucket = $4 THEN 10
                 WHEN ABS(
                     array_position(
                         ARRAY['0-5', '6-10', '11+']::varchar[],
                         bucket
                     ) - $5
                 ) = 1 THEN 3
                 ELSE 0
             END
             WHERE match_id = $1
             AND innings = $2
             AND over_number = $3
             RETURNING user_id, bucket, points`,
            [
                matchId,
                innings,
                overNumber,
                actualBucket,
                actualIndex + 1
            ]
        );

        console.log(
            `Prediction scoring completed: ${matchId}, ` +
            `Innings ${innings}, Over ${overNumber}, ` +
            `Runs ${actualRuns}, Bucket ${actualBucket}`
        );

        console.log(
            "Predictions scored:",
            scoring.rowCount
        );

    } catch (error) {
        console.error(
            "Prediction scoring error:",
            error.message
        );
    }
}

// Start automatic ball simulator
function startBallSimulator(io, broadcastBall) {
    console.log("Live cricket simulator started!");

    let isGenerating = false;

    async function generateBall() {
        if (isGenerating) return;

        isGenerating = true;

        try {
            const matches = await pool.query(
                `SELECT id, innings
                 FROM matches
                 WHERE status = 'live'`
            );

            for (const match of matches.rows) {
                const innings = Number(match.innings);

                const stats = await pool.query(
                    `SELECT
                        (SELECT COALESCE(MAX(seq), 0) + 1
                         FROM balls
                         WHERE match_id = $1) AS next_seq,

                        COUNT(*) FILTER (
                            WHERE is_legal = TRUE
                        ) AS legal_balls,

                        COUNT(*) FILTER (
                            WHERE is_wicket = TRUE
                        ) AS wickets

                     FROM balls
                     WHERE match_id = $1
                     AND innings = $2`,
                    [match.id, innings]
                );

                const seq = Number(stats.rows[0].next_seq);
                const legalBalls = Number(stats.rows[0].legal_balls);
                const wickets = Number(stats.rows[0].wickets);

                // Start second innings after first innings ends
                if (innings === 1 && wickets >= 10) {
                    await pool.query(
                        `UPDATE matches
                         SET innings = 2
                         WHERE id = $1`,
                        [match.id]
                    );

                    console.log("Second innings started!");
                    continue;
                }

                // Generate random delivery
                const outcomes = [
                    0, 1, 1, 1, 2, 2, 3, 4, 4, 6, 0
                ];

                const runs = outcomes[
                    Math.floor(Math.random() * outcomes.length)
                ];

                const isWicket =
                    wickets < 10 && Math.random() < 0.05;

                const overNumber =
                    Math.floor(legalBalls / 6) + 1;

                const ballNumber =
                    (legalBalls % 6) + 1;

                const commentary = isWicket
                    ? "OUT! The batter is dismissed!"
                    : runs === 4
                    ? "FOUR! Beautiful boundary!"
                    : runs === 6
                    ? "SIX! That's gone all the way!"
                    : `${runs} run${runs === 1 ? "" : "s"} scored.`;

                // Store delivery in PostgreSQL
                const result = await pool.query(
                    `INSERT INTO balls (
                        match_id,
                        innings,
                        seq,
                        over_number,
                        ball_number,
                        batter,
                        bowler,
                        runs,
                        extras,
                        total_runs,
                        is_wicket,
                        is_legal,
                        commentary
                    )
                    VALUES (
                        $1, $2, $3, $4, $5, $6, $7,
                        $8, $9, $10, $11, $12, $13
                    )
                    RETURNING *`,
                    [
                        match.id,
                        innings,
                        seq,
                        overNumber,
                        ballNumber,
                        innings === 1
                            ? "Indian Batter"
                            : "Australian Batter",
                        innings === 1
                            ? "Australian Bowler"
                            : "Indian Bowler",
                        runs,
                        0,
                        runs,
                        isWicket,
                        true,
                        commentary
                    ]
                );

                const ball = result.rows[0];

                console.log(
                    `Match ${match.id}: Innings ${innings}, ` +
                    `${overNumber}.${ballNumber} - ${commentary}`
                );

                // Broadcast immediately to connected fans
                if (typeof broadcastBall === "function") {
                    broadcastBall(ball);
                } else {
                    io.emit("ball", {
                        type: "ball",
                        ...ball
                    });
                }

                // Score predictions after six legal deliveries
                if (
                    ball.is_legal &&
                    Number(ball.ball_number) === 6
                ) {
                    await scorePredictions(
                        match.id,
                        innings,
                        overNumber
                    );
                }
            }

        } catch (error) {
            console.error(
                "Simulator error:",
                error.message
            );
        } finally {
            isGenerating = false;
        }
    }

    // Generate first delivery immediately
    generateBall();

    // Generate one delivery every three seconds
    setInterval(generateBall, 3000);
}

module.exports = startBallSimulator;
