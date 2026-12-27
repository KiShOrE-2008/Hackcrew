/** Rate limits for signing in, sign-ups, emailed links and demo accounts */
import { type Limit } from '../rate-limit.js';

// --- Rate limits ------------------------------------------------------------
// Counted per network address (IP) and per account. Per-IP limits are generous because everyone at a hackathon
// venue may share one Wi-Fi address

export const MINUTE = 60 * 1000;
export const HOUR = 60 * MINUTE;
// Wrong passwords: from one network for one account, for one account from anywhere, and from one network overall
export const LOGIN_FAILS_ACCOUNT_IP: Limit = { name: 'login-account-ip', max: 10, windowMs: 15 * MINUTE };
export const LOGIN_FAILS_ACCOUNT: Limit = { name: 'login-account', max: 50, windowMs: HOUR };
export const LOGIN_FAILS_IP: Limit = { name: 'login-ip', max: 100, windowMs: 15 * MINUTE };
export const PASSWORD_CHANGE_FAILS: Limit = { name: 'password-change', max: 10, windowMs: 15 * MINUTE };
export const SIGNUPS_IP: Limit = { name: 'signup-ip', max: 30, windowMs: HOUR };
export const RESET_REQUESTS_IP: Limit = { name: 'forgot-ip', max: 20, windowMs: HOUR };
// Verification and reset emails to one address, so the endpoints can't be used to flood an inbox
export const EMAILS_ADDRESS: Limit = { name: 'email', max: 5, windowMs: HOUR };
// Emailed links and app sign-in codes, against guessing
export const LINK_TRIES_IP: Limit = { name: 'link-ip', max: 30, windowMs: 15 * MINUTE };
// Demo accounts, so the button can't be used to fill the database
export const DEMOS_IP: Limit = { name: 'demo-ip', max: 30, windowMs: HOUR };
