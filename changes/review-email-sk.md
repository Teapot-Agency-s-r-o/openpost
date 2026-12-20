### Added

- The email that asks an approver to review a batch of posts now has a clear "View posts" button in an HTML version next to the plain text. Its language (English or Slovak) and button colours are set per instance with `OPENPOST_EMAIL_LOCALE`, `OPENPOST_EMAIL_BRAND_NAME` (optional header), `OPENPOST_EMAIL_BUTTON_COLOR` and `OPENPOST_EMAIL_BUTTON_INK`. It is still one email per batch, however many posts it holds.
