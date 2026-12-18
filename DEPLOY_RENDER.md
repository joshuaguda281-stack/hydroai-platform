# Deploying HydroAI to Render

## Prerequisites
- Render account (https://render.com)
- GitHub/GitLab repository with this code
- Google OAuth credentials (for Google Sign-In)

## Quick Deploy (Blueprint)

1. **Push to Git**
   ```bash
   git add .
   git commit -m "Prepare for Render deployment"
   git push origin main
   ```

2. **Deploy via Blueprint**
   - Go to https://dashboard.render.com/blueprints
   - Click "New Blueprint Instance"
   - Connect your repository
   - Render will detect `render.yaml` and create:
     - PostgreSQL database (`hydroai-db`)
     - Web service (`hydroai-backend`)

3. **Set Required Environment Variables**
   After deployment, go to the web service settings and add these **Secret** environment variables:
   - `GOOGLE_CLIENT_ID` - Your Google OAuth client ID
   - `GOOGLE_CLIENT_SECRET` - Your Google OAuth client secret
   - `HYDROAI_BOOTSTRAP_ADMIN_EMAIL` - Email for auto-admin (e.g., your email)

4. **Update Google OAuth Redirect URI**
   In Google Cloud Console > APIs & Services > Credentials:
   - Add `https://hydroai-backend.onrender.com/auth/google/callback` to authorized redirect URIs
   - Add `https://hydroai-backend.onrender.com` to authorized JavaScript origins

5. **Verify Deployment**
   - Visit `https://hydroai-backend.onrender.com/health` - should return `{"status":"ok",...}`
   - Visit `https://hydroai-backend.onrender.com/` - should load the app

## Manual Deploy (Alternative)

### 1. Create PostgreSQL Database
- Dashboard > New > PostgreSQL
- Name: `hydroai-db`
- Plan: Starter (or higher)
- Note the **External Database URL**

### 2. Create Web Service
- Dashboard > New > Web Service
- Connect repository
- Runtime: Docker
- Dockerfile Path: `./Dockerfile`
- Health Check Path: `/health`
- Plan: Starter (or higher)

### 3. Environment Variables
| Key | Value |
|-----|-------|
| `NODE_ENV` | `production` |
| `PORT` | `3000` |
| `DATABASE_URL` | (from PostgreSQL service, use `{{hydroai-db.DATABASE_URL}}`) |
| `HYDROAI_DATA_FILE` | `/app/persisted/platform-store.json` |
| `HYDROAI_AUTH_COOKIE_SECURE` | `true` |
| `HYDROAI_CORS_ORIGINS` | `https://your-frontend.onrender.com` |
| `GOOGLE_CLIENT_ID` | (your Google OAuth client ID) |
| `GOOGLE_CLIENT_SECRET` | (your Google OAuth client secret) |
| `HYDROAI_BOOTSTRAP_ADMIN_EMAIL` | (your admin email) |

### 4. Add Persistent Disk (Optional, for file-based persistence)
- Service > Disks > Add Disk
- Name: `hydroai-data`
- Mount Path: `/app/persisted`
- Size: 1 GB (minimum)
- **Requires paid plan**

## Architecture Notes

### Data Persistence
The app supports **dual persistence**:
- **Primary**: PostgreSQL (when `DATABASE_URL` is set) - for users, sessions, auth
- **Fallback**: JSON file (`HYDROAI_DATA_FILE`) - for boreholes, quotes, water meters, etc.

On Render with the blueprint, both are configured automatically.

### Frontend Serving
The backend serves the built frontend from `/frontend/dist`. No separate static site needed.

### Health Checks
- `/health` - Returns service status, DB connectivity, ML model status
- Used by Render for auto-healing

## Troubleshooting

### "Database connection failed"
- Check `DATABASE_URL` is correctly set
- Ensure PostgreSQL service is in same region
- Check logs for SSL/TLS errors

### "Google Sign-In not working"
- Verify redirect URI in Google Cloud Console matches `https://your-service.onrender.com/auth/google/callback`
- Check `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` are set

### "CORS errors"
- Update `HYDROAI_CORS_ORIGINS` with your actual frontend URL
- For local dev: `http://localhost:5173,http://localhost:3000`

### Build fails
- Ensure Dockerfile copies all needed files
- Check Node.js version compatibility (uses Node 24)

## Local Development with Render-like Config

```bash
# Using local PostgreSQL
export DATABASE_URL="postgresql://user:pass@localhost:5432/hydroai"
export HYDROAI_DATA_FILE="./persisted/platform-store.json"
npm run dev
```

## Scaling Considerations

| Component | Free/Starter Limits | Upgrade Path |
|-----------|---------------------|--------------|
| Web Service | 512 MB RAM, shared CPU | Standard/Pro plans |
| PostgreSQL | 1 GB storage, 90-day logs | Pro plans |
| Disk | Not on free tier | $0.25/GB/month |
| Bandwidth | 100 GB/month | Included in plans |

## Security Checklist

- [ ] `HYDROAI_AUTH_COOKIE_SECURE=true`
- [ ] `HYDROAI_CORS_ORIGINS` restricted to known domains
- [ ] Google OAuth credentials stored as secrets
- [ ] Admin email configured for bootstrap
- [ ] Health check endpoint accessible
- [ ] Database backups enabled (Render automatic)