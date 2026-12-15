# LingoWorld AI — Railway deployment package

## Deployment layout
This project is configured as a single Railway Node.js service. Express serves the built Vite frontend, `/api/*` endpoints, and the Global Live Chat WebSocket server on the same origin. This avoids a separate Render backend URL and avoids setting `VITE_API_BASE_URL` for the single-service deployment.

## Deploy
1. Push the extracted project files (not the ZIP itself) to a new GitHub repository.
2. In Railway, create a project from that GitHub repository.
3. Railway should detect `railway.json`. Build: `npm install && npm run build`; start: `npm start`.
4. Generate a Railway public domain in service Settings → Networking.
5. Add required variables in Railway → Service → Variables:
   - `NODE_ENV=production`
   - `PORT=3000` (Railway injects PORT; app uses it)
   - `APIRTC_API_KEY` = your ApiRTC key (secret; server reads it from process.env)
   - `API_VAULT_SECRET` = generate a long random secret
   - `SESSION_SECRET` = generate a different long random secret
   - `FRONTEND_ORIGIN` and `APP_URL` = your Railway public URL
   - `DATABASE_URL` only if you attach/configure PostgreSQL.
6. Redeploy after adding variables.
7. Verify `https://YOUR-RAILWAY-DOMAIN/api/health` returns HTTP 200.

## AI provider secret
Do not put OpenRouter/provider secrets in frontend code, GitHub, `VITE_*` variables, or this ZIP. The OpenRouter key shared in chat must be revoked and replaced. Add a new key only to a backend environment variable if the backend provider router is explicitly configured to consume that variable. The current project primarily supports per-user provider keys through its authenticated provider settings/vault; merely setting `OPENROUTER_API_KEY` does not automatically make it the default key unless backend code is wired for it.

## ApiRTC video calls
The server's `/api/global-chat/rtc-config` route reads `APIRTC_API_KEY` (or legacy `VITE_APIRTC_API_KEY`) and returns the SDK key to the authenticated client at runtime. Use `APIRTC_API_KEY` in Railway Variables, not `VITE_APIRTC_API_KEY`. In ApiRTC's dashboard, authorize the exact Railway public domain. Browser camera/microphone access also requires HTTPS and user permission.

## Important existing app constraint
The Global Live Chat and account/provider APIs currently use authenticated sessions (`requireUserSession`). This package does not silently remove that architecture because it would require redesigning identity, room membership, call invitations, and safety controls. If you want public guest chat, it needs a deliberate guest-session implementation; simply deleting login screens would break these APIs.

## Creator profile
The About page now uses `public/assets/sajid-khan.png` and describes Sajid Khan as a Class 10 student who began coding five years ago and is continuing to learn and build. Social links are placeholders until actual official URLs are supplied.

## Notes
- No API secret is embedded in this source package.
- The two secrets posted in chat should be revoked and regenerated before deployment.
- Railway trial/free usage is limited; it is not guaranteed permanent unlimited hosting.
