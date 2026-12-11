# App notifications

Visitors can get notifications on their phone or computer, like an app, without installing anything from an app store. This uses the open Web Push standard: notifications are delivered by Apple's, Google's or Mozilla's push services and signed with a key that belongs to your site.

## What visitors can choose

On each device, visitors choose any of:

- New notes, new videos, new articles
- Replies to their comments (needs them to be signed in as a follower)
- Announcements

You choose which of these are **offered** in **Notifications** in the back end. The labels follow your post-type names.

Visitors are asked from the **Notifications** button in the menu (and the footer link). Browsers only allow asking after a tap or click, so the site never shows a permission prompt by itself.

## Your own alerts

In **Notifications**, turn on alerts on any device you're signed in to the back end from:

- New comments
- Reported comments
- Comments waiting for approval
- New followers
- Feature requests

Each device can have its own selection.

## When notifications are sent

- **New posts:** when a post is published (immediately, or at its scheduled time), once per post. Editing a published post doesn't send another.
- **Announcements:** when you tick **Also send as an app notification** while sending an email announcement in **Email & announcements**.
- **Replies and alerts:** as they happen.

Posts that already existed when notifications were first set up are never announced.

## Requirements

| Device | Works? |
|---|---|
| Android: Chrome, Edge, Firefox, Samsung Internet | Yes, from the browser |
| Windows, macOS, Linux: Chrome, Edge, Firefox | Yes |
| macOS Safari 16+ | Yes |
| **iPhone and iPad** (iOS 16.4+) | Only after **Add to Home Screen**: Safari doesn't allow web notifications otherwise. The site explains this and shows how. |

The site must be served over **HTTPS** (localhost works for testing).

## Keys

The key pair (VAPID) is created automatically on first use. The private key is stored in the database encrypted with `EMAIL_KEY`. Like follower addresses, it can't be read if `EMAIL_KEY` is lost or changed, so keep that key safe ([configuration.md](configuration.md#the-email-key)).

Subscriptions that the push services report as expired are removed automatically.

## Customizing

- Notification text: `src/push.js` (`announcePosts`, `replyNotice`, `adminAlert`, and the topic labels in `VISITOR_TOPICS` and `ADMIN_TOPICS`).
- How notifications look and what a tap opens: the `push` and `notificationclick` handlers in `public/sw.js`.
- The icon is `public/img/icon-192.png`.
