import 'dotenv/config';
import * as readline from 'readline';

// ---------------------------------------------------------------------------
// Config / env validation
// ---------------------------------------------------------------------------

const ENV_DOCS = {
  CALENDLY_API_TOKEN:
    'Your Calendly Personal Access Token — get it at https://calendly.com/integrations/api_webhooks',
  GMAIL_CLIENT_ID:
    'OAuth2 Client ID from Google Cloud Console (Desktop app credential)',
  GMAIL_CLIENT_SECRET:
    'OAuth2 Client Secret from Google Cloud Console',
  GMAIL_REFRESH_TOKEN:
    'Gmail refresh token — see README.md for how to obtain this',
};

function requireEnv() {
  const missing = Object.keys(ENV_DOCS).filter((k) => !process.env[k]);
  if (missing.length) {
    for (const key of missing) {
      console.error(`Missing env var: ${key}`);
      console.error(`  ${ENV_DOCS[key]}\n`);
    }
    process.exit(1);
  }
  return {
    calendlyToken: process.env.CALENDLY_API_TOKEN,
    clientId: process.env.GMAIL_CLIENT_ID,
    clientSecret: process.env.GMAIL_CLIENT_SECRET,
    refreshToken: process.env.GMAIL_REFRESH_TOKEN,
  };
}

// ---------------------------------------------------------------------------
// CLI helpers
// ---------------------------------------------------------------------------

function parseDate(arg) {
  if (!arg || !/^\d{4}-\d{2}-\d{2}$/.test(arg)) {
    console.error('Usage: node index.js <YYYY-MM-DD>');
    process.exit(1);
  }
  return arg;
}

function createRL() {
  return readline.createInterface({
    input: process.stdin,
    output: process.stdout,
    terminal: process.stdin.isTTY,
  });
}

async function prompt(rl, question) {
  return new Promise((resolve) => rl.question(question, resolve));
}

async function readSubject(rl) {
  return prompt(rl, 'Email subject: ');
}

async function readBody(rl) {
  console.log('Email body (enter a blank line when done):');
  const lines = [];
  for (;;) {
    const line = await prompt(rl, '');
    if (line === '') break;
    lines.push(line);
  }
  return lines.join('\n');
}

// ---------------------------------------------------------------------------
// Calendly API
// ---------------------------------------------------------------------------

async function getCalendlyUser(token) {
  const res = await fetch('https://api.calendly.com/users/me', {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!res.ok) throw new Error(`Calendly /users/me failed: ${res.status}`);
  const { resource } = await res.json();
  return resource;
}

async function getEventsForDate(token, userUri, date) {
  // Calendly expects UTC ISO-8601 range; treat the supplied date as a full calendar day
  const minStart = `${date}T00:00:00.000000Z`;
  const maxStart = `${date}T23:59:59.999999Z`;

  const params = new URLSearchParams({
    user: userUri,
    status: 'active',
    min_start_time: minStart,
    max_start_time: maxStart,
    count: '100',
  });

  const res = await fetch(`https://api.calendly.com/scheduled_events?${params}`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!res.ok) throw new Error(`Calendly /scheduled_events failed: ${res.status}`);
  const { collection } = await res.json();
  return collection ?? [];
}

async function getInviteeEmails(token, eventUri) {
  // eventUri looks like https://api.calendly.com/scheduled_events/<uuid>
  const uuid = eventUri.split('/').pop();
  const res = await fetch(
    `https://api.calendly.com/scheduled_events/${uuid}/invitees?count=100`,
    { headers: { Authorization: `Bearer ${token}` } },
  );
  if (!res.ok) throw new Error(`Calendly invitees failed for ${uuid}: ${res.status}`);
  const { collection } = await res.json();
  return (collection ?? []).map((inv) => inv.email).filter(Boolean);
}

// ---------------------------------------------------------------------------
// Gmail OAuth2 + sending
// ---------------------------------------------------------------------------

async function getAccessToken(clientId, clientSecret, refreshToken) {
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: clientId,
      client_secret: clientSecret,
      refresh_token: refreshToken,
      grant_type: 'refresh_token',
    }),
  });
  if (!res.ok) {
    const body = await res.text();
    throw new Error(`Failed to get Gmail access token: ${res.status} ${body}`);
  }
  const { access_token } = await res.json();
  return access_token;
}

function buildRawEmail(to, subject, body, fromEmail) {
  const message = [
    `From: ${fromEmail}`,
    `To: ${to}`,
    `Subject: ${subject}`,
    'MIME-Version: 1.0',
    'Content-Type: text/plain; charset=UTF-8',
    '',
    body,
  ].join('\r\n');

  return Buffer.from(message)
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

async function sendEmail(accessToken, to, subject, body, fromEmail) {
  const raw = buildRawEmail(to, subject, body, fromEmail);
  const res = await fetch('https://gmail.googleapis.com/gmail/v1/users/me/messages/send', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ raw }),
  });
  if (!res.ok) {
    const err = await res.text();
    throw new Error(`Gmail send failed for ${to}: ${res.status} ${err}`);
  }
}

async function getSenderEmail(accessToken) {
  const res = await fetch('https://gmail.googleapis.com/gmail/v1/users/me/profile', {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!res.ok) throw new Error(`Failed to fetch Gmail profile: ${res.status}`);
  const { emailAddress } = await res.json();
  return emailAddress;
}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------

async function main() {
  const date = parseDate(process.argv[2]);
  const env = requireEnv();

  const rl = createRL();

  try {
    // Collect email content up front
    const subject = await readSubject(rl);
    if (!subject.trim()) {
      console.error('Subject cannot be empty.');
      process.exit(1);
    }
    const body = await readBody(rl);
    if (!body.trim()) {
      console.error('Body cannot be empty.');
      process.exit(1);
    }

    // Fetch Calendly data
    console.log(`\nFetching Calendly events for ${date}...`);
    const user = await getCalendlyUser(env.calendlyToken);
    const events = await getEventsForDate(env.calendlyToken, user.uri, date);

    if (events.length === 0) {
      console.log(`No active Calendly events found for ${date}. Nothing to send.`);
      return;
    }

    console.log(`Found ${events.length} event(s). Fetching invitees...`);
    const emailSet = new Set();
    for (const event of events) {
      const emails = await getInviteeEmails(env.calendlyToken, event.uri);
      for (const email of emails) emailSet.add(email);
    }

    const recipients = [...emailSet];
    if (recipients.length === 0) {
      console.log('No invitee emails found for those events. Nothing to send.');
      return;
    }

    // Confirm before sending
    console.log(`\nRecipients (${recipients.length}):`);
    for (const email of recipients) console.log(`  ${email}`);
    console.log(`\nSubject: ${subject}`);
    console.log(`Body preview: ${body.split('\n')[0]}${body.includes('\n') ? ' ...' : ''}`);

    const confirm = await prompt(rl, '\nSend to all recipients? (yes/no): ');
    if (confirm.trim().toLowerCase() !== 'yes') {
      console.log('Aborted. No emails were sent.');
      return;
    }

    // Authenticate with Gmail
    console.log('\nAuthenticating with Gmail...');
    const accessToken = await getAccessToken(
      env.clientId,
      env.clientSecret,
      env.refreshToken,
    );
    const fromEmail = await getSenderEmail(accessToken);
    console.log(`Sending as: ${fromEmail}\n`);

    // Send emails
    let sent = 0;
    let failed = 0;
    for (const recipient of recipients) {
      try {
        await sendEmail(accessToken, recipient, subject, body, fromEmail);
        console.log(`  ✓ Sent to ${recipient}`);
        sent++;
      } catch (err) {
        console.error(`  ✗ Failed to send to ${recipient}: ${err.message}`);
        failed++;
      }
    }

    // Summary
    console.log(`\nDone. ${sent} sent, ${failed} failed.`);
  } finally {
    rl.close();
  }
}

main().catch((err) => {
  console.error(`\nFatal error: ${err.message}`);
  process.exit(1);
});
