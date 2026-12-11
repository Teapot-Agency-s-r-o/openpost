package notifications

import (
	"strconv"
	"testing"
	"time"

	"github.com/openpost/backend/internal/models"
	"github.com/stretchr/testify/require"
)

func TestDailyDigestLinksEachItemToItsAbsoluteURL(t *testing.T) {
	db := notificationsTestDB(t)
	sender := &recordingNotificationSender{}
	service := NewService(db, Options{EmailDelivery: sender, PublicURL: "https://app.example.com/"})
	now := time.Date(2026, 8, 14, 12, 0, 0, 0, time.UTC)
	service.now = func() time.Time { return now }
	_, err := service.UpdatePreferenceSettings(t.Context(), MuteActor{UserID: "user-1"}, PreferenceUpdate{Preferences: Preferences{TypePostReview: {InApp: true, EmailFrequency: EmailFrequencyDaily}}, DigestTime: "09:00", DigestTimezone: "UTC"})
	require.NoError(t, err)
	outcome, err := NewPostReviewOutcome(PostReviewFacts{RecipientUserID: "user-1", WorkspaceID: "workspace-1", PublicationID: "post-1", ReviewID: "review-1", State: "approved"})
	require.NoError(t, err)
	require.NoError(t, service.RecordWithDB(t.Context(), db, outcome))

	var jobs []models.Job
	require.NoError(t, db.NewSelect().Model(&jobs).Where("type = ?", JobTypeEmailDelivery).Scan(t.Context()))
	require.Len(t, jobs, 1)
	require.NoError(t, service.HandleJob(t.Context(), jobs[0].Type, jobs[0].Payload))
	require.Len(t, sender.messages, 1)
	require.Contains(t, sender.messages[0].Body, "https://app.example.com/publications/post-1?workspace_id=workspace-1")
}

func TestReviewBatchSendsOneLocalizedEmailForManyPostsAndStaysIdempotent(t *testing.T) {
	db := notificationsTestDB(t)
	sender := &recordingNotificationSender{}
	branding := EmailBranding{Locale: "sk", BrandName: "Teapot", ButtonColor: "#3BC1CA", ButtonInk: "#FFFFFF"}
	service := NewService(db, Options{EmailDelivery: sender, PublicURL: "https://app.example.com/", EmailBranding: branding})
	reviewIDs := make([]string, 50)
	for i := range reviewIDs {
		reviewIDs[i] = "review-" + strconv.Itoa(i)
	}
	record := func() {
		outcome, err := NewPostReviewBatchOutcome(PostReviewBatchFacts{RecipientUserID: "user-1", WorkspaceID: "workspace-1", State: "pending", ReviewIDs: reviewIDs})
		require.NoError(t, err)
		require.NoError(t, service.RecordWithDB(t.Context(), db, outcome))
	}
	record()
	record()

	var jobs []models.Job
	require.NoError(t, db.NewSelect().Model(&jobs).Where("type = ?", JobTypeEmailDelivery).Scan(t.Context()))
	require.Len(t, jobs, 1, "50 posts and a repeated request still make one email")
	require.NoError(t, service.HandleJob(t.Context(), jobs[0].Type, jobs[0].Payload))
	require.Len(t, sender.messages, 1)
	message := sender.messages[0]
	require.Equal(t, EmailKindPostReviewBatch, message.Kind)
	require.Equal(t, 50, message.Count)
	require.Equal(t, branding.Locale, message.Locale)
	require.Equal(t, branding.ButtonColor, message.ButtonColor)
	require.Equal(t, branding.ButtonInk, message.ButtonInk)
	require.Equal(t, "Teapot", message.BrandName)
	require.Equal(t, "https://app.example.com/review?workspace_id=workspace-1", message.ActionURL)
}

func TestReviewEmailKeepsEnglishDefaultsWithoutBranding(t *testing.T) {
	db := notificationsTestDB(t)
	sender := &recordingNotificationSender{}
	service := NewService(db, Options{EmailDelivery: sender, PublicURL: "https://app.example.com"})
	outcome, err := NewPostReviewOutcome(PostReviewFacts{RecipientUserID: "user-1", WorkspaceID: "workspace-1", PublicationID: "post-1", ReviewID: "review-1", State: "pending"})
	require.NoError(t, err)
	require.NoError(t, service.RecordWithDB(t.Context(), db, outcome))
	var jobs []models.Job
	require.NoError(t, db.NewSelect().Model(&jobs).Where("type = ?", JobTypeEmailDelivery).Scan(t.Context()))
	require.Len(t, jobs, 1)
	require.NoError(t, service.HandleJob(t.Context(), jobs[0].Type, jobs[0].Payload))
	require.Equal(t, 1, sender.messages[0].Count)
	require.Empty(t, sender.messages[0].Locale)
	require.Equal(t, "Post ready for your review", sender.messages[0].Title)
}
