# krikbuzz-live
# 🏏 KrikBuzz Live – Real-Time Cricket Score Synchronization

KrikBuzz Live is a real-time cricket score synchronization platform that allows users to view live match scores, ball-by-ball updates, and match information. It uses Socket.IO to synchronize score updates instantly across connected clients.

## 🚀 Features

- **Live Cricket Scores:** View updated match scores in real time.
- **Ball-by-Ball Updates:** Track every delivery and its details.
- **Real-Time Synchronization:** Socket.IO broadcasts score changes to connected users.
- **User Authentication:** Secure user signup and login.
- **Match Management:** Retrieve and display available matches.
- **Leaderboard:** View player rankings and scores.
- **Database Integration:** Store match details, innings, and ball-by-ball records.

## 🛠️ Tech Stack

### Frontend
- React.js
- JavaScript
- HTML5
- CSS3
- Socket.IO Client

### Backend
- Node.js
- Express.js
- Socket.IO
- REST APIs
- JWT Authentication

### Database
- PostgreSQL

### Tools
- Git and GitHub
- VS Code
- Postman

## 📂 Project Structure

```text
krikbuzz-live/
│
├── client/
│   ├── src/
│   ├── public/
│   └── package.json
│
├── server/
│   ├── config/
│   ├── routes/
│   ├── middleware/
│   ├── server.js
│   └── package.json
│
├── README.md
└── .gitignore
```

## ⚙️ Installation and Setup

### 1. Clone the Repository

```bash
git clone https://github.com/kallemmanasa07/krikbuzz-live.git
cd krikbuzz-live
```

### 2. Backend Setup

```bash
cd server
npm install
```

Create a `.env` file inside the server directory:

```env
PORT=5000
DATABASE_URL=your_postgresql_connection_string
JWT_SECRET=your_secret_key
CLIENT_URL=http://localhost:5173
```

Configure your database and update the environment variables.

Start the backend:

```bash
npm run dev
```

### 3. Frontend Setup

Open another terminal:

```bash
cd client
npm install
npm run dev
```

Open the local URL displayed in your terminal.

## 🔄 Real-Time Architecture

1. The frontend requests match information from the backend using REST APIs.
2. The backend retrieves match and ball information from PostgreSQL.
3. Socket.IO establishes a real
