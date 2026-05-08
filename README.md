# lesson-emailer

Email all Calendly lesson attendees for a given date using your Gmail account.

## Requirements

- Node.js 18+
- A Calendly account with a Personal Access Token
- A Google Cloud project with Gmail API enabled and OAuth2 credentials

---

## Setup

### 1. Install dependencies

```bash
npm install
```

### 2. Create your `.env` file

```bash
cp .env.example .env
```

Then fill in the values as described below.

---

### 3. Calendly Personal Access Token

1. Log in to Calendly and go to **Integrations → API & Webhooks**:
   https://calendly.com/integrations/api_webhooks
2. Click **Generate New Token**, give it a name, and copy the token.
3. Set it in `.env`:
   ```
   CALENDLY_API_TOKEN=your_token_here
   ```

---

### 4. Gmail OAuth2 Credentials

#### A. Create a Google Cloud project and enable the Gmail API

1. Go to https://console.cloud.google.com and create a new project (or select an existing one).
2. In the left menu, go to **APIs & Services → Library**.
3. Search for **Gmail API** and click **Enable**.

#### B. Create OAuth2 credentials

1. Go to **APIs & Services → Credentials**.
2. Click **Create Credentials → OAuth client ID**.
3. If prompted, configure the OAuth consent screen first (External, add your email as a test user).
4. Choose **Desktop app** as the application type.
5. Download or note your **Client ID** and **Client Secret**.
6. Set them in `.env`:
   ```
   GMAIL_CLIENT_ID=your_client_id
   GMAIL_CLIENT_SECRET=your_client_secret
   ```

#### C. Obtain a Refresh Token via the OAuth2 Playground

1. Go to https://developers.google.com/oauthplayground
2. Click the gear icon (⚙) in the top right and check **Use your own OAuth credentials**.
3. Enter your Client ID and Client Secret, then close the settings panel.
4. In Step 1, find and select **Gmail API v1** → choose `https://www.googleapis.com/auth/gmail.send`.
5. Click **Authorize APIs** and log in with the Google account you'll send from.
6. In Step 2, click **Exchange authorization code for tokens**.
7. Copy the **Refresh token** value.
8. Set it in `.env`:
   ```
   GMAIL_REFRESH_TOKEN=your_refresh_token
   ```

---

## Usage

```bash
node index.js 2026-05-08
```

The tool will:

1. Prompt you for an email subject and body (end the body with a blank line).
2. Fetch all active Calendly events scheduled on that date.
3. Collect and deduplicate all invitee emails.
4. Show you the recipient list and ask for confirmation.
5. Send the email to each recipient via Gmail.
6. Print a success/failure summary.

### npm start

You can also use the `start` script and pass the date as an argument:

```bash
npm start -- 2026-05-08
```

---

## Environment Variables

| Variable | Description |
|---|---|
| `CALENDLY_API_TOKEN` | Calendly Personal Access Token |
| `GMAIL_CLIENT_ID` | Google OAuth2 Client ID |
| `GMAIL_CLIENT_SECRET` | Google OAuth2 Client Secret |
| `GMAIL_REFRESH_TOKEN` | Gmail refresh token (obtained via OAuth2 Playground) |
