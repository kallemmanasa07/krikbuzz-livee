
function generateCommentary(ball) {
    if (ball.commentary && String(ball.commentary).trim()) {
        return ball.commentary;
    }

    const batter = ball.batter || "The batter";
    const bowler = ball.bowler || "The bowler";
    const runs = Number(ball.runs || 0);
    const totalRuns = Number(ball.total_runs ?? runs);
    const over = Number(ball.over_number || 0);
    const ballNumber = Number(ball.ball_number || 0);

    let message;

    if (ball.is_wicket) {
        message = `OUT! ${bowler} gets the wicket of ${batter}. A big moment in the match!`;
    } else if (totalRuns === 6) {
        message = `SIX! ${batter} launches ${bowler} over the boundary.`;
    } else if (totalRuns === 4) {
        message = `FOUR! ${batter} finds the boundary against ${bowler}.`;
    } else if (totalRuns === 0) {
        message = `${bowler} keeps it tight. No run for ${batter}.`;
    } else {
        message = `${batter} takes ${totalRuns} run${totalRuns === 1 ? "" : "s"} off ${bowler}.`;
    }

    if (ballNumber === 6) {
        message += ` End of over ${over}.`;
    }

    return message;
}

async function answerMatchQuestion(pool, matchId, question) {
    const matchResult = await pool.query(
        `SELECT id, team1, team2, status, innings
         FROM matches
         WHERE id = $1`,
        [matchId]
    );

    if (matchResult.rows.length === 0) {
        return "I couldn't find this match.";
    }

    const match = matchResult.rows[0];
    const innings = Number(match.innings || 1);

    const scoreResult = await pool.query(
        `SELECT
            COALESCE(SUM(total_runs), 0)::int AS runs,
            COUNT(*) FILTER (WHERE is_wicket = TRUE)::int AS wickets,
            COUNT(*) FILTER (WHERE is_legal = TRUE)::int AS legal_balls
         FROM balls
         WHERE match_id = $1 AND innings = $2`,
        [matchId, innings]
    );

    const score = scoreResult.rows[0];
    const runs = Number(score.runs || 0);
    const wickets = Number(score.wickets || 0);
    const legalBalls = Number(score.legal_balls || 0);
    const overs = `${Math.floor(legalBalls / 6)}.${legalBalls % 6}`;
    const runRate = legalBalls
        ? (runs / (legalBalls / 6)).toFixed(2)
        : "0.00";

    const firstInningsResult = await pool.query(
        `SELECT COALESCE(SUM(total_runs), 0)::int AS runs
         FROM balls
         WHERE match_id = $1 AND innings = 1`,
        [matchId]
    );

    const firstInningsRuns = Number(
        firstInningsResult.rows[0].runs || 0
    );

    const lastBallResult = await pool.query(
        `SELECT *
         FROM balls
         WHERE match_id = $1
         ORDER BY seq DESC
         LIMIT 1`,
        [matchId]
    );

    const topBatterResult = await pool.query(
        `SELECT batter, SUM(runs)::int AS runs
         FROM balls
         WHERE match_id = $1 AND innings = $2
         GROUP BY batter
         ORDER BY runs DESC
         LIMIT 1`,
        [matchId, innings]
    );

    const leaderboardResult = await pool.query(
        `SELECT u.name, COALESCE(SUM(p.points), 0)::int AS points
         FROM predictions p
         JOIN users u ON u.id = p.user_id
         WHERE p.match_id = $1
         GROUP BY u.id, u.name
         ORDER BY points DESC, u.name ASC
         LIMIT 3`,
        [matchId]
    );

    const q = question.toLowerCase();

    if (q.includes("leaderboard") || q.includes("who is leading")) {
        if (!leaderboardResult.rows.length) {
            return "There are no leaderboard points yet. Submit a prediction to join the leaderboard.";
        }

        return "Prediction leaderboard: " +
            leaderboardResult.rows.map((user, index) =>
                `${index + 1}. ${user.name}: ${user.points} points`
            ).join("; ");
    }

    if (q.includes("top scorer") || q.includes("most runs") || q.includes("best batter")) {
        const top = topBatterResult.rows[0];

        return top
            ? `${top.batter} is the leading run-scorer in this innings with ${top.runs} runs.`
            : "No batting records are available yet.";
    }

    if (q.includes("last ball") || q.includes("last delivery") || q.includes("recent ball")) {
        const ball = lastBallResult.rows[0];

        return ball
            ? `The latest recorded delivery was over ${ball.over_number}, ball ${ball.ball_number}. ${generateCommentary(ball)}`
            : "No deliveries have been recorded yet.";
    }

    if (q.includes("target") || q.includes("need to win") || q.includes("runs needed")) {
        if (innings < 2) {
            return `The first innings is in progress. ${match.team1} and ${match.team2} are playing. The target will be known after the first innings.`;
        }

        const needed = Math.max(firstInningsRuns + 1 - runs, 0);

        if (needed === 0) {
            return `${match.team2} has crossed the first-innings total of ${firstInningsRuns}.`;
        }

        return `${match.team2} needs ${needed} more run${needed === 1 ? "" : "s"} to pass ${match.team1}'s first-innings total of ${firstInningsRuns}.`;
    }

    if (q.includes("run rate") || q.includes("scoring rate")) {
        return `The current run rate is ${runRate} runs per over.`;
    }

    if (q.includes("over")) {
        return `The current innings is at ${overs} overs.`;
    }

    if (q.includes("wicket")) {
        return `The current innings has lost ${wickets} wicket${wickets === 1 ? "" : "s"}.`;
    }

    if (q.includes("score") || q.includes("runs")) {
        return `Current score: ${runs}/${wickets} in ${overs} overs. Run rate: ${runRate}.`;
    }

    if (q.includes("team") || q.includes("playing") || q.includes("match")) {
        return `${match.team1} vs ${match.team2}. Match status: ${match.status}. Current innings: ${innings}.`;
    }

    return `Here's the current match update: ${runs}/${wickets} in ${overs} overs, with a run rate of ${runRate}. You can ask about the score, wickets, overs, run rate, top scorer, last ball or prediction leaderboard.`;
}

module.exports = {
    generateCommentary,
    answerMatchQuestion
};
