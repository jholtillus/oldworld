# Email

Old World sends four kinds of email to followers:

| Email | When |
|---|---|
| **Confirmation** | Right after someone signs up (double opt-in: nothing else is sent until they confirm) |
| **Daily update** | Once a day, if anything was posted, to those who chose daily |
| **Weekly update** | Once a week, oldest post first, to those who chose weekly |
| **Announcement** | When you write one in **Email & announcements** |

Plus sign-in links for commenters, test emails, and security alerts for you.

Every email has a one-click unsubscribe link and the standard `List-Unsubscribe` headers that Gmail and Apple Mail show as an "Unsubscribe" button. Followers choose daily, weekly or announcements-only, and can change that from any email.

## How sending works

Emails are put in a queue in the database and sent at `MAIL_RATE` per second. If the sending service is down or not yet set up, they wait and are retried; nothing is lost. **Email & announcements → Status** shows whether the service is connected and how many emails are waiting.

The digest time, day of the week and time zone are set in **Email & announcements → Automatic updates**. Each post goes out in one daily and one weekly email at most.

## Setting up Amazon SES (recommended)

[Amazon SES](https://aws.amazon.com/ses/) is reliable and costs about $0.10 per 1,000 emails. Any SMTP service works the same way (see [Other services](#other-services)).

### 1. Verify your domain

1. Open the [SES console](https://console.aws.amazon.com/ses/) and choose a region (top right), ideally near your server, e.g. **US East (Ohio) us-east-2**. Everything below must be done in that same region.
2. **Identities → Create identity → Domain**. Enter `example.com` and leave **Easy DKIM** on (RSA 2048).
3. SES lists three **CNAME** records. Add them at your DNS provider. Some providers add your domain to the end of the name automatically: if SES shows `abc._domainkey.example.com`, enter just `abc._domainkey` there.
4. Add a **DMARC** record, which tells inboxes how to treat mail that fails checks and noticeably improves delivery:
   - Type: `TXT`, Name: `_dmarc`, Value: `v=DMARC1; p=none;`
5. Wait for the identity to show **Verified**: usually minutes, sometimes a few hours.

Optionally, set a **custom MAIL FROM domain** (e.g. `mail.example.com`) on the identity, so SPF aligns with your domain too. SES shows the MX and TXT records to add.

### 2. Leave the sandbox

New SES accounts can only send to addresses you've verified yourself. On the **Account dashboard**, choose **Request production access**:
- Mail type: **Marketing** (or Transactional; either is accepted)
- Website: your site
- Use case, for example: "Opt-in updates to followers of my creative project. People sign up on the site with double opt-in, choose daily, weekly or announcements-only, and every email has one-click unsubscribe. Bounces and complaints remove the address."

Approval usually takes about a day. Meanwhile you can test by verifying your own address under **Identities → Create identity → Email address**.

### 3. Create SMTP credentials

**SMTP settings → Create SMTP credentials**. This creates an IAM user and shows an **SMTP username** (it starts with `AKIA`) and **SMTP password**. The password is shown only once: copy both. Note the **SMTP endpoint**, e.g. `email-smtp.us-east-2.amazonaws.com`.

> **Not these:** an IAM user's normal access key/secret, or an ID beginning `inp-` from SES **Mail Manager** (an "ingress endpoint"), are **not** SMTP credentials and fail with `535 Authentication Credentials Invalid`. Use the **SMTP settings** page of the SES console.

### 4. Add them to your settings

```ini
SMTP_HOST=email-smtp.us-east-2.amazonaws.com
SMTP_PORT=587
SMTP_USER=AKIA...
SMTP_PASS=the-smtp-password
MAIL_FROM=Old World <hello@example.com>
MAIL_RATE=10
```

No quotes. `MAIL_FROM` must use the verified domain. SES's production limit is shown on the Account dashboard (often 14 per second); use a little less. Restart the site.

### 5. Finish in the back end

In **Email & announcements**:
1. **Status** should say **Connected**. Send yourself a test email.
2. **Sender details:** the sender name, **Replies go to** (your own inbox, since `hello@example.com` may not receive mail), and the **mailing address** in the footer. US law (CAN-SPAM) requires a physical postal address in bulk email; a PO box is fine.
3. Look over the **Email template** page.

### Bounces and complaints

SES tracks bounces and spam complaints. Keep them low (under 5% and 0.1%): double opt-in already helps a lot. You can see them in the SES console under **Reputation metrics**, and remove problem addresses in **Followers**.

## Other services

Any provider with SMTP works: Postmark, Mailgun, SendGrid, Brevo, Resend, Fastmail, your domain host's mail and so on. Use the host, port, username and password they give you, and verify your domain with them (they'll ask for similar DNS records). Port `465` uses TLS from the start; `587` upgrades with STARTTLS. Both work.

Personal Gmail or Outlook accounts aren't suitable for sending to followers: they have low daily limits and may lock the account.

## Testing locally

Without SMTP settings, emails are queued and never sent, which is fine for trying things. To see real messages locally, run a local catcher such as [Mailpit](https://mailpit.axllent.org/) and set `SMTP_HOST=localhost`, `SMTP_PORT=1025`. Set `EMAIL_SKIP_DNS_CHECK=1` if you're offline.

## Troubleshooting

| Symptom | Cause |
|---|---|
| `535 Authentication Credentials Invalid` | Wrong credentials: see the warning in step 3. Also check for spaces or quotes in `.env`, and that the SMTP host's region matches where the credentials were made. |
| `Email address is not verified` / `554 Message rejected` | Still in the SES sandbox, or `MAIL_FROM` uses a domain that isn't verified |
| Status says "Not set up" | `SMTP_HOST` is empty, or the site wasn't restarted after editing settings |
| Emails go to spam | Add the DMARC record, verify DKIM, use your domain in `MAIL_FROM`, and set a mailing address |
| Sign-up says "check your email address" for a real address | The domain has no mail records; or the server can't do DNS lookups. Locally, set `EMAIL_SKIP_DNS_CHECK=1`. |
| Nothing is sent and Status shows a queue | The connection is failing: the Status card shows the last error |
