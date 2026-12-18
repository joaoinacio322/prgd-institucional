import nodemailer from 'nodemailer';
import type { Config } from '../config.js';

export function smtpTransport(config: Config) {
  const mode = config.SMTP_TLS_MODE ?? (config.SMTP_PORT === 465 ? 'ssl' : 'starttls');
  return nodemailer.createTransport({
    host: config.SMTP_HOST,
    port: config.SMTP_PORT,
    secure: mode === 'ssl',
    requireTLS: mode === 'starttls',
    ignoreTLS: mode === 'none',
    connectionTimeout: 8000,
    greetingTimeout: 8000,
    socketTimeout: 12000,
    auth: config.SMTP_USER ? { user: config.SMTP_USER, pass: config.SMTP_PASSWORD } : undefined,
  });
}
