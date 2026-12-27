
import { useEffect, useState } from "react";
import { io } from "socket.io-client";
import "./App.css";

const API = "http://localhost:5000";
const MATCH_ID = "demo";

function App() {
  const [score, setScore] = useState(null);
  const [balls, setBalls] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  // AI Assistant states
  const [aiQuestion, setAiQuestion] = useState("");
  const [aiAnswer, setAiAnswer] = useState("");
  const [aiLoading, setAiLoading] = useState(false);
  const [aiError, setAiError] = useState("");

  // Authentication
  const [token] = useState(() => localStorage.getItem("token") || "");

  // Prediction states
  const [bucket, setBucket] = useState("0-5");
  const [predictionMessage, setPredictionMessage] = useState("");
  const [predictionError, setPredictionError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  // Leaderboard states
  const [leaderboard, setLeaderboard] = useState([]);
  const [leaderboardError, setLeaderboardError] = useState("");

  // Calculate next available over
  const legalBalls = Number(score?.legal_balls || 0);

  const nextOver =
    Math.floor(legalBalls / 6) +
    (legalBalls % 6 === 0 ? 1 : 2);

  // Load match score
  async function loadScore() {
    try {
      const response = await fetch(
        `${API}/api/matches/${MATCH_ID}/score`
      );

      if (!response.ok) {
        throw new Error("Unable to load match score");
      }

      const data = await response.json();
      setScore(data);
      setError("");
    } catch (err) {
      setError(err.message);
    }
  }

  // Load leaderboard
  async function loadLeaderboard() {
    try {
      const response = await fetch(
        `${API}/api/matches/${MATCH_ID}/leaderboard`
      );

      if (!response.ok) {
        throw new Error("Unable to load leaderboard");
      }

      const data = await response.json();

      setLeaderboard(
        Array.isArray(data.leaderboard)
          ? data.leaderboard
          : []
      );

      setLeaderboardError("");
    } catch (err) {
      setLeaderboardError(err.message);
    }
  }

  // Load previous balls
  async function loadBalls() {
    try {
      const response = await fetch(
        `${API}/api/matches/${MATCH_ID}/balls?since=0`
      );

      if (!response.ok) {
        throw new Error("Unable to load ball commentary");
      }

      const data = await response.json();

      const ballList = Array.isArray(data)
        ? data
        : data.balls || [];

      setBalls((previous) => {
        const combined = [...previous, ...ballList];

        const unique = new Map(
          combined.map((ball) => [Number(ball.seq), ball])
        );

        return Array.from(unique.values()).sort(
          (a, b) => Number(a.seq) - Number(b.seq)
        );
      });
    } catch (err) {
      setError(err.message);
    }
  }

  // Ask the Match - rule-based AI
  async function askMatchQuestion(e) {
    e.preventDefault();

    if (!aiQuestion.trim()) {
      setAiError("Please enter a question.");
      return;
    }

    setAiLoading(true);
    setAiAnswer("");
    setAiError("");

    try {
      const response = await fetch(
        `${API}/api/ai/${MATCH_ID}/ask`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json"
          },
          body: JSON.stringify({
            question: aiQuestion.trim()
          })
        }
      );

      const data = await response.json();

      if (!response.ok) {
        throw new Error(
          data.message || "Unable to answer your question."
        );
      }

      setAiAnswer(data.answer);
    } catch (err) {
      setAiError(err.message);
    } finally {
      setAiLoading(false);
    }
  }

  // Submit prediction
  async function submitPrediction() {
    setPredictionMessage("");
    setPredictionError("");

    if (!token) {
      setPredictionError(
        "Please log in before submitting a prediction."
      );
      return;
    }

    if (score?.status !== "live") {
      setPredictionError(
        "This match is not accepting predictions."
      );
      return;
    }

    setSubmitting(true);

    try {
      const response = await fetch(
        `${API}/api/matches/${MATCH_ID}/predictions`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`
          },
          body: JSON.stringify({
            innings: Number(score.innings),
            over: nextOver,
            bucket
          })
        }
      );

      const data = await response.json();

      if (!response.ok) {
        throw new Error(
          data.message || "Prediction submission failed"
        );
      }

      setPredictionMessage(
        `Prediction submitted successfully for over ${nextOver}!`
      );

      await loadLeaderboard();

    } catch (err) {
      setPredictionError(err.message);
    } finally {
      setSubmitting(false);
    }
  }

  // Initial loading and Socket.IO connection
  useEffect(() => {
    let active = true;
    const socket = io(API);

    async function loadMatch() {
      await Promise.all([
        loadScore(),
        loadBalls(),
        loadLeaderboard()
      ]);

      if (active) {
        setLoading(false);
      }
    }

    socket.on("connect", () => {
      console.log("Socket connected:", socket.id);
    });

    socket.on("connect_error", (err) => {
      console.error("Socket error:", err.message);
    });

    socket.on("ball", async (ball) => {
      if (!active || String(ball.match_id) !== MATCH_ID) {
        return;
      }

      console.log("LIVE BALL RECEIVED:", ball);

      setBalls((previous) => {
        const exists = previous.some(
          (item) => Number(item.seq) === Number(ball.seq)
        );

        if (exists) {
          return previous;
        }

        return [...previous, ball].sort(
          (a, b) => Number(a.seq) - Number(b.seq)
        );
      });

      await loadScore();
    });

    loadMatch();

    return () => {
      active = false;
      socket.disconnect();
    };
  }, []);

  // Refresh leaderboard periodically
  useEffect(() => {
    const interval = setInterval(() => {
      loadLeaderboard();
    }, 5000);

    return () => clearInterval(interval);
  }, []);

  if (loading) {
    return (
      <div className="message">
        Loading KrikBuzz Live...
      </div>
    );
  }

  if (error && !score) {
    return (
      <div className="message error">
        {error}
      </div>
    );
  }

  if (!score) {
    return (
      <div className="message">
        Match not found.
      </div>
    );
  }

  return (
    <main className="app">

      {/* Header */}
      <header className="header">
        <h1>🏏 KrikBuzz Live</h1>

        <span className={score.status === "live" ? "live" : "completed"}>
          {score.status === "live" ? "● LIVE" : "● COMPLETED"}
        </span>
      </header>

      {/* Live Scoreboard */}
      <section className="score-card">
        <p className="match-label">LIVE CRICKET MATCH</p>

        <h2>{score.team1} vs {score.team2}</h2>

        <div className="score">
          {score.runs}/{score.wickets}
        </div>

        <p className="overs">Overs: {score.overs}</p>

        <p>Run Rate: {score.run_rate}</p>

        <p className="innings">
          {Number(score.innings) === 1
            ? "1st Innings"
            : "2nd Innings"}
        </p>
      </section>

      {/* AI Match Assistant */}
      <section className="ai-card">
        <h2>🤖 Ask the Match</h2>

        <p>
          Ask questions about the live cricket match.
        </p>

        <form onSubmit={askMatchQuestion}>
          <input
            type="text"
            value={aiQuestion}
            onChange={(e) => setAiQuestion(e.target.value)}
            placeholder="Example: What is the current score?"
            maxLength={200}
          />

          <button type="submit" disabled={aiLoading}>
            {aiLoading ? "Thinking..." : "Ask"}
          </button>
        </form>

        {aiAnswer && (
          <div className="ai-answer">
            <strong>🏏 Match Assistant</strong>
            <p>{aiAnswer}</p>
          </div>
        )}

        {aiError && (
          <p className="error-message">{aiError}</p>
        )}

        <div className="ai-suggestions">
          <button
            type="button"
            onClick={() => setAiQuestion("What is the current score?")}
          >
            Current Score
          </button>

          <button
            type="button"
            onClick={() => setAiQuestion("What is the run rate?")}
          >
            Run Rate
          </button>

          <button
            type="button"
            onClick={() => setAiQuestion("Who is the top scorer?")}
          >
            Top Scorer
          </button>

          <button
            type="button"
            onClick={() => setAiQuestion("Show the prediction leaderboard")}
          >
            Leaderboard
          </button>

          <button
            type="button"
            onClick={() => setAiQuestion("How many wickets have fallen?")}
          >
            Wickets
          </button>

          <button
            type="button"
            onClick={() => setAiQuestion("What happened in the last ball?")}
          >
            Last Ball
          </button>
        </div>

        <small className="ai-note">
          Powered by a free rule-based cricket assistant.
        </small>
      </section>

      {/* Ball Commentary */}
      <section className="commentary">
        <h2>Ball-by-ball Commentary</h2>

        {balls.length === 0 ? (
          <p>No balls yet.</p>
        ) : (
          [...balls].reverse().map((ball) => (
            <article className="ball-item" key={ball.seq}>
              <span className="ball-number">
                {ball.over_number}.{ball.ball_number}
              </span>

              <span>
                {ball.ai_commentary ||
                  ball.commentary ||
                  "Delivery recorded."}
              </span>

              <strong>{ball.total_runs} runs</strong>
            </article>
          ))
        )}
      </section>

      {/* Prediction Section */}
      <section className="prediction-card">
        <h2>🎯 Match Predictions</h2>

        <p>
          Predict the total runs in the next available over
          and earn points!
        </p>

        <label>Prediction Over</label>

        <select value={nextOver} disabled>
          <option value={nextOver}>Over {nextOver}</option>
        </select>

        <label>Expected Total Runs</label>

        <div className="prediction-options">
          {["0-5", "6-10", "11+"].map((option) => (
            <button
              key={option}
              type="button"
              className={
                bucket === option
                  ? "prediction-option active"
                  : "prediction-option"
              }
              onClick={() => setBucket(option)}
            >
              {option}
            </button>
          ))}
        </div>

        <button
          className="primary-btn"
          onClick={submitPrediction}
          disabled={submitting || score.status !== "live"}
        >
          {submitting ? "Submitting..." : "Submit Prediction"}
        </button>

        {predictionMessage && (
          <p className="success-message">
            {predictionMessage}
          </p>
        )}

        {predictionError && (
          <p className="error-message">
            {predictionError}
          </p>
        )}

        {!token && (
          <p className="error-message">
            Login is required to submit predictions.
          </p>
        )}
      </section>

      {/* Leaderboard */}
      <section className="leaderboard-card">
        <h2>🏆 Leaderboard</h2>

        {leaderboardError ? (
          <p className="error-message">
            {leaderboardError}
          </p>
        ) : leaderboard.length === 0 ? (
          <p className="empty-state">
            No predictions yet. Be the first to participate!
          </p>
        ) : (
          leaderboard.map((player, index) => (
            <article
              className="leaderboard-row"
              key={player.user_id}
            >
              <span className="leaderboard-rank">
                #{index + 1}
              </span>

              <div>
                <p className="leaderboard-name">
                  {player.name}
                </p>

                <small>
                  {player.predictions} predictions
                </small>
              </div>

              <span className="leaderboard-points">
                {player.points} pts
              </span>
            </article>
          ))
        )}
      </section>

      <footer>Powered by KrikBuzz Live</footer>
    </main>
  );
}

export default App;
