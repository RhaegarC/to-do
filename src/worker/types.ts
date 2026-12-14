export interface Env {
  DB: D1Database;
  BUCKET: R2Bucket;

  ENTRA_API_CLIENT_ID?: string;
  ALLOWED_ORIGINS?: string;
  RESEND_FROM_EMAIL?: string;
  KILL_SWITCH?: string;
  LOG_REQUESTS?: string;

  EXPORT_SIGNING_SECRET?: string;
  RESEND_API_KEY?: string;
}
