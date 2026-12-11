package passwordmail

import (
	"mime"
	"mime/multipart"
	"net/mail"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/openpost/backend/internal/services/notifications"
	"github.com/stretchr/testify/require"
)

const reviewURL = "https://app.example.test/review?workspace_id=ws-1&x=1"

func reviewMessage(locale string, count int) notifications.EmailMessage {
	return notifications.EmailMessage{
		Recipient: "client@example.com", Kind: notifications.EmailKindPostReviewBatch, Count: count, Locale: locale,
		ActionURL: reviewURL, PreferencesURL: "https://app.example.test/settings?tab=notifications",
		ButtonColor: "#3BC1CA", ButtonInk: "#FFFFFF", BrandName: "Teapot",
	}
}

func TestPostReviewEmailSlovak(t *testing.T) {
	content, err := notificationEmailContent(reviewMessage("sk", 3))
	require.NoError(t, err)
	require.Equal(t, "Príspevky čakajú na vaše schválenie", content.Subject)
	require.Contains(t, content.Text, "Na schválenie čakajú 3 príspevky.")
	require.Contains(t, content.Text, "Zobraziť príspevky:\n"+reviewURL)
	require.Contains(t, content.HTML, `lang="sk"`)
	require.Contains(t, content.HTML, ">Zobraziť príspevky</a>")
	require.Contains(t, content.HTML, `href="https://app.example.test/review?workspace_id=ws-1&amp;x=1"`)
	require.Contains(t, content.HTML, "background:#3BC1CA;color:#FFFFFF")
	require.Contains(t, content.HTML, `bgcolor="#3BC1CA"`)
}

func TestPostReviewEmailEnglishIsTheDefault(t *testing.T) {
	for _, locale := range []string{"", "en", "xx", "de-DE"} {
		content, err := notificationEmailContent(reviewMessage(locale, 1))
		require.NoError(t, err, locale)
		require.Equal(t, "A post is waiting for your approval", content.Subject, locale)
		require.Contains(t, content.Text, "1 post is waiting for your approval.")
		require.Contains(t, content.HTML, `lang="en"`)
		require.Contains(t, content.HTML, ">View posts</a>")
	}
	content, err := notificationEmailContent(reviewMessage("en", 12))
	require.NoError(t, err)
	require.Equal(t, "Posts are waiting for your approval", content.Subject)
	require.Contains(t, content.Text, "12 posts are waiting for your approval.")
}

func TestPostReviewEmailSlovakPlurals(t *testing.T) {
	want := map[int]string{1: "Na schválenie čaká 1 príspevok.", 2: "Na schválenie čakajú 2 príspevky.", 4: "Na schválenie čakajú 4 príspevky.", 5: "Na schválenie čaká 5 príspevkov.", 250: "Na schválenie čaká 250 príspevkov."}
	for count, sentence := range want {
		content, err := notificationEmailContent(reviewMessage("sk-SK", count))
		require.NoError(t, err)
		require.Contains(t, content.Text, sentence)
	}
	content, err := notificationEmailContent(reviewMessage("sk", 1))
	require.NoError(t, err)
	require.Equal(t, "Príspevok čaká na vaše schválenie", content.Subject)
}

func TestPostReviewEmailSizeDoesNotGrowWithPostCount(t *testing.T) {
	small, err := notificationEmailContent(reviewMessage("sk", 2))
	require.NoError(t, err)
	large, err := notificationEmailContent(reviewMessage("sk", 5000))
	require.NoError(t, err)
	require.Less(t, len(large.HTML)-len(small.HTML), 10)
	require.Equal(t, 1, strings.Count(large.Text, reviewURL))
}

func TestPostReviewEmailIgnoresUnsafeColoursAndURLs(t *testing.T) {
	message := reviewMessage("sk", 2)
	message.ButtonColor, message.ButtonInk = "red;background:url(x)", "}</style>"
	content, err := notificationEmailContent(message)
	require.NoError(t, err)
	require.Contains(t, content.HTML, "background:#1F1B17;color:#FFFFFF")
	require.NotContains(t, content.HTML, "url(x)")

	message.ActionURL = "javascript:alert(1)"
	_, err = notificationEmailContent(message)
	require.Error(t, err)
}

func TestNotificationsWithoutAKindKeepTheGenericEmail(t *testing.T) {
	content, err := notificationEmailContent(notifications.EmailMessage{Title: "Publish failed", ActionURL: reviewURL})
	require.NoError(t, err)
	require.Equal(t, "OpenPost: Publish failed", content.Subject)
	require.Contains(t, content.HTML, "Review in OpenPost")
}

func TestPostReviewEmailWithoutALinkFallsBackToTheGenericEmail(t *testing.T) {
	message := reviewMessage("sk", 2)
	message.ActionURL, message.Title = "", "2 posts ready for your review"
	content, err := notificationEmailContent(message)
	require.NoError(t, err)
	require.Contains(t, content.Subject, "2 posts ready")
}

func TestSMTPSendsTextAndHTMLAlternatives(t *testing.T) {
	content, err := notificationEmailContent(reviewMessage("sk", 3))
	require.NoError(t, err)
	from, to := &mail.Address{Address: "from@example.com"}, &mail.Address{Address: "client@example.com"}
	parsed, err := mail.ReadMessage(strings.NewReader(string(buildAlternativeEmail(from, to, content))))
	require.NoError(t, err)
	mediaType, params, err := mime.ParseMediaType(parsed.Header.Get("Content-Type"))
	require.NoError(t, err)
	require.Equal(t, "multipart/alternative", mediaType)
	subject, err := new(mime.WordDecoder).DecodeHeader(parsed.Header.Get("Subject"))
	require.NoError(t, err)
	require.Equal(t, content.Subject, subject)
	reader := multipart.NewReader(parsed.Body, params["boundary"])
	types := []string{}
	for {
		part, err := reader.NextPart()
		if err != nil {
			break
		}
		types = append(types, part.Header.Get("Content-Type"))
	}
	require.Equal(t, []string{"text/plain; charset=UTF-8", "text/html; charset=UTF-8"}, types)
}

func TestPostReviewEmailBrandHeader(t *testing.T) {
	empty := reviewMessage("sk", 2)
	empty.BrandName = ""
	plain, err := notificationEmailContent(empty)
	require.NoError(t, err)
	require.NotContains(t, plain.HTML, "font-weight:bold\">Teapot")

	message := reviewMessage("sk", 2)
	content, err := notificationEmailContent(message)
	require.NoError(t, err)
	require.Contains(t, content.HTML, `<p style="margin:0 0 20px;font-size:18px;font-weight:bold">Teapot</p>`)
	require.True(t, strings.HasPrefix(content.Text, "Teapot\n\nPríspevky čakajú"))

	message.BrandName = `<script>x</script> & "Co"`
	content, err = notificationEmailContent(message)
	require.NoError(t, err)
	require.NotContains(t, content.HTML, "<script>")
	require.Contains(t, content.HTML, "&lt;script&gt;x&lt;/script&gt; &amp; &#34;Co&#34;")
}

// TestWriteReviewEmailSamples renders each email to files for visual review when
// REVIEW_EMAIL_SAMPLE_DIR is set. It is skipped in normal runs.
func TestWriteReviewEmailSamples(t *testing.T) {
	dir := os.Getenv("REVIEW_EMAIL_SAMPLE_DIR")
	if dir == "" {
		t.Skip("REVIEW_EMAIL_SAMPLE_DIR is not set")
	}
	require.NoError(t, os.MkdirAll(dir, 0o755))
	samples := map[string]notifications.EmailMessage{
		"sk-3-posts": reviewMessage("sk", 3), "sk-1-post": reviewMessage("sk", 1), "sk-250-posts": reviewMessage("sk", 250),
		"en-3-posts": reviewMessage("en", 3), "en-default-colour": func() notifications.EmailMessage {
			message := reviewMessage("en", 12)
			message.ButtonColor, message.ButtonInk, message.BrandName = "", "", ""
			return message
		}(),
	}
	for name, message := range samples {
		content, err := notificationEmailContent(message)
		require.NoError(t, err)
		require.NoError(t, os.WriteFile(filepath.Join(dir, name+".html"), []byte(content.HTML), 0o644))
		require.NoError(t, os.WriteFile(filepath.Join(dir, name+".txt"), []byte("Subject: "+content.Subject+"\n\n"+content.Text), 0o644))
	}
}
