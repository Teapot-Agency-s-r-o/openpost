package handlers

import (
	"context"
	"fmt"
	"testing"
	"time"

	"github.com/openpost/backend/internal/models"
	"github.com/stretchr/testify/require"
)

func TestPublicationListSearchIsWorkspaceScopedAndCursorPaged(t *testing.T) {
	t.Parallel()
	db := createHandlerTestDB(t, (*models.Publication)(nil), (*models.Rendition)(nil))
	createdAt := time.Date(2026, time.August, 9, 12, 0, 0, 0, time.UTC)
	seedFKWorkspace(t, db, "workspace-1", "", "user-1")
	seedFKWorkspace(t, db, "workspace-2", "", "user-1")
	publications := make([]models.Publication, 0, 221)
	for index := range 220 {
		id := fmt.Sprintf("matching-%03d", index)
		publications = append(publications, models.Publication{
			ID: id, WorkspaceID: "workspace-1", CreatedByID: "user-1", Title: "Launch note " + id,
			ContentProfile: models.ContentProfileShortText, SourceText: "Release", SourceContent: "Release",
			Status: models.PublicationStatusDraft, CreatedAt: createdAt, UpdatedAt: createdAt,
		})
	}
	publications = append(publications, models.Publication{
		ID: "other-workspace", WorkspaceID: "workspace-2", CreatedByID: "user-1", Title: "Launch note hidden",
		ContentProfile: models.ContentProfileShortText, SourceText: "Release", SourceContent: "Release",
		Status: models.PublicationStatusDraft, CreatedAt: createdAt, UpdatedAt: createdAt,
	})
	_, err := db.NewInsert().Model(&publications).Exec(context.Background())
	require.NoError(t, err)
	handler := &PublicationHandler{db: db}

	seen := map[string]struct{}{}
	cursor := ""
	for {
		page, err := handler.listPublicationsPage(context.Background(), &ListPublicationsInput{
			WorkspaceID: "workspace-1", Search: "launch NOTE", Limit: 43, Cursor: cursor,
		}, "")
		require.NoError(t, err)
		for _, publication := range page.Body {
			require.NotContains(t, seen, publication.ID)
			seen[publication.ID] = struct{}{}
		}
		cursor = page.NextCursor
		if cursor == "" {
			break
		}
	}
	require.Len(t, seen, 220)
	require.NotContains(t, seen, "other-workspace")
}

func TestPublicationListFiltersByBucketReviewStateAndDestination(t *testing.T) {
	t.Parallel()
	db := createHandlerTestDB(t, (*models.Publication)(nil), (*models.Rendition)(nil), (*models.SocialAccount)(nil))
	createdAt := time.Date(2026, time.August, 9, 12, 0, 0, 0, time.UTC)
	dismissedAt := createdAt.Add(time.Hour)
	seedFKWorkspace(t, db, "workspace-1", "", "user-1")
	publication := func(id, status, reviewState string) models.Publication {
		return models.Publication{
			ID: id, WorkspaceID: "workspace-1", CreatedByID: "user-1", Title: id,
			ContentProfile: models.ContentProfileShortText, SourceText: id, SourceContent: id,
			Status: status, ReviewState: reviewState, CreatedAt: createdAt, UpdatedAt: createdAt,
		}
	}
	for _, accountID := range []string{"account-a", "account-b"} {
		seedAccount(t, db, accountID, "workspace-1", "")
	}
	dismissed := publication("failed-dismissed", models.PublicationStatusFailed, "")
	dismissed.FailureDismissedAt = dismissedAt
	publications := []models.Publication{
		publication("draft-plain", models.PublicationStatusDraft, ""),
		publication("draft-pending", models.PublicationStatusDraft, "pending"),
		publication("draft-needs", models.PublicationStatusDraft, "needs_review"),
		publication("draft-approved", models.PublicationStatusDraft, "approved"),
		publication("draft-changes", models.PublicationStatusDraft, "changes_requested"),
		publication("published", models.PublicationStatusPublished, ""),
		publication("failed-live", models.PublicationStatusFailed, ""),
		dismissed,
	}
	_, err := db.NewInsert().Model(&publications).Exec(context.Background())
	require.NoError(t, err)
	rendition := func(id, publicationID, accountID, platform string) models.Rendition {
		return models.Rendition{
			ID: id, PublicationID: publicationID, SocialAccountID: accountID, TargetKey: id,
			Platform: platform, Profile: "short_text", Status: models.PublicationStatusDraft,
			CreatedAt: createdAt, UpdatedAt: createdAt,
		}
	}
	renditions := []models.Rendition{
		rendition("r1", "draft-plain", "account-a", "instagram"),
		rendition("r2", "draft-plain", "account-b", "facebook"),
		rendition("r3", "draft-pending", "account-b", "facebook"),
		rendition("r4", "published", "account-a", "facebook"),
	}
	_, err = db.NewInsert().Model(&renditions).Exec(context.Background())
	require.NoError(t, err)
	handler := &PublicationHandler{db: db}
	ids := func(input ListPublicationsInput) []string {
		input.WorkspaceID = "workspace-1"
		page, err := handler.listPublicationsPage(context.Background(), &input, "")
		require.NoError(t, err)
		out := make([]string, 0, len(page.Body))
		for _, item := range page.Body {
			out = append(out, item.ID)
		}
		return out
	}

	require.ElementsMatch(t, []string{"draft-plain"}, ids(ListPublicationsInput{ActivityBucket: "draft", ReviewState: "none"}))
	require.ElementsMatch(t, []string{"draft-pending", "draft-needs"}, ids(ListPublicationsInput{ActivityBucket: "draft", ReviewState: "pending, needs_review"}))
	require.ElementsMatch(t, []string{"draft-approved"}, ids(ListPublicationsInput{ActivityBucket: "draft", ReviewState: "approved"}))
	// "all" keeps every bucket but hides dismissed failures.
	all := ids(ListPublicationsInput{ActivityBucket: "all"})
	require.Len(t, all, 7)
	require.NotContains(t, all, "failed-dismissed")
	// Client and channel filters describe the same destination.
	require.ElementsMatch(t, []string{"draft-plain", "published"}, ids(ListPublicationsInput{SocialAccountIDs: "account-a"}))
	require.ElementsMatch(t, []string{"draft-plain", "draft-pending"}, ids(ListPublicationsInput{SocialAccountIDs: "account-a,account-b", Platform: "facebook", ActivityBucket: "draft"}))
	require.ElementsMatch(t, []string{"published"}, ids(ListPublicationsInput{SocialAccountIDs: "account-a", Platform: "facebook"}))
	require.Empty(t, ids(ListPublicationsInput{SocialAccountIDs: "account-c"}))

	_, err = handler.listPublicationsPage(context.Background(), &ListPublicationsInput{WorkspaceID: "workspace-1", ReviewState: "bogus"}, "")
	require.Error(t, err)
}
