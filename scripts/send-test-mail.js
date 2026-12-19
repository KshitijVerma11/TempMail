const nodemailer = require('nodemailer');
require('dotenv').config();

const SMTP_PORT = parseInt(process.env.SMTP_PORT || '2525', 10);
const SMTP_HOST = process.env.SMTP_HOST || '127.0.0.1';

async function sendTestEmail() {
  console.log(`[Test] Connecting to SMTP server at ${SMTP_HOST}:${SMTP_PORT}...`);

  const transporter = nodemailer.createTransport({
    host: SMTP_HOST,
    port: SMTP_PORT,
    secure: false,
    tls: {
      rejectUnauthorized: false
    }
  });

  const testOtp = Math.floor(100000 + Math.random() * 900000).toString();
  const recipient = `demo-user@mail.vinxa.in`;

  console.log(`[Test] Sending test email with OTP ${testOtp} to ${recipient}...`);

  const mailOptions = {
    from: '"Security Service" <security@github-alerts.com>',
    to: recipient,
    subject: `Your Security Verification Code is: ${testOtp}`,
    text: `Hello,\n\nYour one-time verification code is: ${testOtp}.\n\nThis code will expire in 10 minutes.\nIf you did not request this, please ignore this email.\n\nVerify URL: https://mail.vinxa.in/auth/confirm?code=${testOtp}`,
    html: `
      <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 580px; margin: 0 auto; background: #ffffff; border: 1px solid #e2e8f0; border-radius: 12px; padding: 32px; box-shadow: 0 4px 6px -1px rgba(0,0,0,0.1);">
        <div style="text-align: center; margin-bottom: 24px;">
          <h2 style="color: #1e293b; margin: 0 0 8px;">Verify Your Identity</h2>
          <p style="color: #64748b; font-size: 14px; margin: 0;">Use the code below to complete your authentication</p>
        </div>
        
        <div style="background: #f1f5f9; border-radius: 8px; padding: 20px; text-align: center; margin: 24px 0;">
          <span style="font-size: 12px; font-weight: 700; color: #64748b; letter-spacing: 0.1em; text-transform: uppercase;">One-Time Password (OTP)</span>
          <div style="font-size: 32px; font-weight: 800; font-family: monospace; color: #4f46e5; letter-spacing: 6px; margin-top: 8px;">${testOtp}</div>
        </div>

        <p style="color: #475569; font-size: 14px; line-height: 1.6;">
          Please enter this code on the verification screen. If you did not initiate this request, you can safely ignore this email.
        </p>

        <div style="text-align: center; margin-top: 30px;">
          <a href="https://mail.vinxa.in/auth/confirm?code=${testOtp}" style="display: inline-block; background: #4f46e5; color: #ffffff; text-decoration: none; padding: 12px 24px; border-radius: 6px; font-weight: 600; font-size: 14px;">Confirm Account Now</a>
        </div>

        <hr style="border: none; border-top: 1px solid #e2e8f0; margin: 30px 0;">
        <p style="color: #94a3b8; font-size: 12px; text-align: center; margin: 0;">
          © 2026 vinxa.in Mail Infrastructure. All rights reserved.
        </p>
      </div>
    `,
    attachments: [
      {
        filename: 'security-notice.txt',
        content: `Notice: This is a verified test email sent to mail.vinxa.in.\nGenerated at: ${new Date().toISOString()}`
      }
    ]
  };

  try {
    const info = await transporter.sendMail(mailOptions);
    console.log('[Test] Email successfully sent!');
    console.log('[Test] Message ID:', info.messageId);
    console.log(`[Test] Check your Web UI at http://localhost:3000 to see the new email with OTP ${testOtp}!`);
  } catch (err) {
    console.error('[Test] Error sending test email:', err.message);
  }
}

sendTestEmail();
