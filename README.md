# TaskFlow API

Express + MongoDB (Mongoose) + JWT + Google Sign-In.

## Setup

    cd backend
    npm install
    cp .env.example .env     # then fill it in
    npm run dev              # http://localhost:5000

### What to paste into `.env`

| Key | Where it comes from |
| --- | --- |
| `MONGODB_URI` | MongoDB Atlas: Connect > Drivers. Add your IP under Network Access. |
| `GOOGLE_CLIENT_ID` | Google Cloud Console > APIs & Services > Credentials > Create credentials > OAuth client ID > Web application. Add `http://localhost:3000` under Authorized JavaScript origins. |
| `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET` | Run this twice, one value for each: `node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"` |
| `CLIENT_URL` | `http://localhost:3000` (the frontend origin, no trailing slash) |

The server exits with a clear message if any value is missing or invalid.

## Endpoints

Auth (`/api/auth`): `POST /register`, `POST /login`, `POST /google`, `POST /refresh`, `POST /logout`, `POST /forgot-password`, `GET /me`, `PATCH /profile`

Tasks (`/api/tasks`, send `Authorization: Bearer <accessToken>`): `GET /`, `GET /stats`, `POST /`, `PATCH /bulk`, `PATCH /:id`, `DELETE /:id`

- `GET /api/tasks` query: `status`, `priority`, `category`, `search`, `dueFrom`, `dueTo` (YYYY-MM-DD), `sortBy` (`dueDate`|`priority`|`createdAt`), `order`, `page`, `limit`
- `GET /api/tasks/stats` query: `tz` (IANA name such as `Asia/Kolkata`, default `UTC`)
- `PATCH /api/tasks/bulk` body: `{ "action": "complete" | "delete", "ids": ["..."] }`
- Task status values are `todo`, `in_progress`, `done`. Send due dates as `YYYY-MM-DD`.

## Google sign-in from a client

Send the credential from Google Identity Services to `POST /api/auth/google` as `{ "idToken": "<credential>" }`. Use `credentials: "include"` on every request so the refresh cookie is stored and sent.

## Notes

- Access token: 15 minutes. Refresh token: 7 days, httpOnly cookie scoped to `/api/auth`, SHA-256 hash stored in MongoDB, rotated on every refresh. Reusing a rotated token ends all of that user's sessions.
- The refresh cookie is `sameSite: lax`, so the frontend and API must be on the same site (for example `localhost:3000` and `localhost:5000`, or two subdomains of one domain).
- `POST /forgot-password` always returns the same message. No email is sent because this stack has no mail service.

## Deploying to Vercel

`vercel.json` and `api/index.js` run the Express app as a serverless function. In Vercel, import the `backend` folder as its own project (Root Directory = `backend`) and add the same six variables as `.env` (`MONGODB_URI`, `CLIENT_URL`, `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`, `GOOGLE_CLIENT_ID`; `PORT` is not needed). In Atlas > Network Access, allow `0.0.0.0/0`, because Vercel has no fixed IP.
