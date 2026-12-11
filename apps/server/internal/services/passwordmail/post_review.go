package passwordmail

import (
	"fmt"
	"html/template"
	"regexp"
	"strings"

	"github.com/openpost/backend/internal/services/notifications"
)

const (
	defaultButtonColor = "#1F1B17"
	defaultButtonInk   = "#FFFFFF"
)

var hexColorPattern = regexp.MustCompile(`^#[0-9A-Fa-f]{6}$`)

// reviewEmailCopy is the wording of the "posts wait for your approval" email.
// Add a language by adding one entry to reviewEmailCopies; unknown languages
// fall back to English.
type reviewEmailCopy struct {
	Subject  func(count int) string
	Intro    func(count int) string
	Action   string
	Button   string
	LinkHint string
	Prefs    string
}

var reviewEmailCopies = map[string]reviewEmailCopy{
	"en": {
		Subject: func(count int) string {
			if count == 1 {
				return "A post is waiting for your approval"
			}
			return "Posts are waiting for your approval"
		},
		Intro: func(count int) string {
			if count == 1 {
				return "1 post is waiting for your approval."
			}
			return fmt.Sprintf("%d posts are waiting for your approval.", count)
		},
		Action:   "Review them and approve them or request changes.",
		Button:   "View posts",
		LinkHint: "If the button does not work, open this link:",
		Prefs:    "Manage notification preferences",
	},
	"sk": {
		Subject: func(count int) string {
			if count == 1 {
				return "Príspevok čaká na vaše schválenie"
			}
			return "Príspevky čakajú na vaše schválenie"
		},
		Intro: func(count int) string {
			switch {
			case count == 1:
				return "Na schválenie čaká 1 príspevok."
			case count >= 2 && count <= 4:
				return fmt.Sprintf("Na schválenie čakajú %d príspevky.", count)
			default:
				return fmt.Sprintf("Na schválenie čaká %d príspevkov.", count)
			}
		},
		Action:   "Pozrite si ich a schváľte ich, alebo pošlite pripomienky.",
		Button:   "Zobraziť príspevky",
		LinkHint: "Ak tlačidlo nefunguje, otvorte tento odkaz:",
		Prefs:    "Nastavenie upozornení",
	},
}

func reviewEmailLocale(locale string) (string, reviewEmailCopy) {
	tag := strings.ToLower(strings.TrimSpace(locale))
	if base, _, found := strings.Cut(tag, "-"); found {
		tag = base
	}
	if copy, ok := reviewEmailCopies[tag]; ok {
		return tag, copy
	}
	return "en", reviewEmailCopies["en"]
}

var postReviewTemplate = template.Must(template.New("post-review").Parse(`<!doctype html>
<html lang="{{.Lang}}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>{{.Subject}}</title></head>
<body style="margin:0;background:#F6F4EF;color:#1A1A1A;font:16px/1.6 Arial,Helvetica,sans-serif">
<div style="display:none;max-height:0;overflow:hidden">{{.Intro}}</div>
<div style="box-sizing:border-box;max-width:640px;margin:auto;padding:20px">
<div style="box-sizing:border-box;padding:24px;border-radius:14px;background:#FFFFFF">
{{if .BrandName}}<p style="margin:0 0 20px;font-size:18px;font-weight:bold">{{.BrandName}}</p>
{{end}}<h1 style="margin:0 0 16px;font-size:24px;line-height:1.3">{{.Subject}}</h1>
<p style="margin:0 0 8px">{{.Intro}}</p>
<p style="margin:0 0 24px">{{.Action}}</p>
<table role="presentation" cellpadding="0" cellspacing="0" style="border-collapse:separate;margin:0 0 24px"><tr>
<td align="center" bgcolor="{{.ButtonColor}}" style="border-radius:10px;background:{{.ButtonColor}}"><a href="{{.ActionURL}}" style="display:inline-block;padding:14px 28px;border-radius:10px;background:{{.ButtonColor}};color:{{.ButtonInk}};font-weight:bold;text-decoration:none">{{.Button}}</a></td>
</tr></table>
<p style="margin:0;color:#5E5E5F;font-size:14px;overflow-wrap:anywhere">{{.LinkHint}}<br><a href="{{.ActionURL}}" style="color:#5E5E5F">{{.ActionURL}}</a></p>
{{if .PreferencesURL}}<p style="margin:16px 0 0;font-size:12px"><a href="{{.PreferencesURL}}" style="color:#5E5E5F">{{.Prefs}}</a></p>{{end}}
</div></div>
</body></html>`))

// postReviewBatchContent renders the one email sent for a batch of posts that
// wait for approval. The number of posts only changes the wording, never the
// size, so a batch of hundreds of posts is still one short email.
func postReviewBatchContent(message notifications.EmailMessage) (messageContent, error) {
	actionURL, err := absoluteHTTPURL(message.ActionURL)
	if err != nil || actionURL == "" {
		return messageContent{}, fmt.Errorf("a valid post review action URL is required")
	}
	preferencesURL, err := absoluteHTTPURL(message.PreferencesURL)
	if err != nil {
		return messageContent{}, fmt.Errorf("invalid notification preferences URL: %w", err)
	}
	count := max(message.Count, 1)
	lang, copy := reviewEmailLocale(message.Locale)
	view := struct {
		Lang, BrandName, Subject, Intro, Action, Button, LinkHint, Prefs string
		ActionURL, PreferencesURL                                        string
		ButtonColor, ButtonInk                                           template.CSS
	}{
		Lang: lang, BrandName: strings.Join(strings.Fields(message.BrandName), " "), Subject: copy.Subject(count), Intro: copy.Intro(count), Action: copy.Action,
		Button: copy.Button, LinkHint: copy.LinkHint, Prefs: copy.Prefs,
		ActionURL: actionURL, PreferencesURL: preferencesURL,
		ButtonColor: template.CSS(hexOrDefault(message.ButtonColor, defaultButtonColor)),
		ButtonInk:   template.CSS(hexOrDefault(message.ButtonInk, defaultButtonInk)),
	}
	var htmlBody strings.Builder
	if err := postReviewTemplate.Execute(&htmlBody, view); err != nil {
		return messageContent{}, fmt.Errorf("render post review email: %w", err)
	}
	parts := []string{}
	if view.BrandName != "" {
		parts = append(parts, view.BrandName)
	}
	parts = append(parts, view.Subject, view.Intro+" "+view.Action, view.Button+":\n"+actionURL)
	if preferencesURL != "" {
		parts = append(parts, view.Prefs+":\n"+preferencesURL)
	}
	return messageContent{Subject: view.Subject, Text: strings.Join(parts, "\n\n") + "\n", HTML: htmlBody.String()}, nil
}

func hexOrDefault(value, fallback string) string {
	if value = strings.TrimSpace(value); hexColorPattern.MatchString(value) {
		return strings.ToUpper(value)
	}
	return fallback
}

// notificationEmailContent picks the dedicated template for a notification kind
// and falls back to the generic Title/Body email.
func notificationEmailContent(message notifications.EmailMessage) (messageContent, error) {
	if message.Kind == notifications.EmailKindPostReviewBatch && strings.TrimSpace(message.ActionURL) != "" {
		return postReviewBatchContent(message)
	}
	return notificationContent(notificationMessage{
		Recipient: message.Recipient, Title: message.Title, Body: message.Body, ActionURL: message.ActionURL,
		PreferencesURL: message.PreferencesURL, IdempotencyKey: message.IdempotencyKey,
	})
}
