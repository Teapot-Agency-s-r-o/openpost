package handlers

import (
	"cmp"
	"context"
	"net/http"
	"slices"
	"strings"
	"time"

	"github.com/danielgtaylor/huma/v2"
	"github.com/google/uuid"
	"github.com/openpost/backend/internal/api/middleware"
	"github.com/openpost/backend/internal/models"
	"github.com/openpost/backend/internal/services/workspaceaccess"
	"github.com/uptrace/bun"
)

// A post has two message threads. The client thread is the conversation with the
// approver the post was sent to; an approver reads and writes only that one, and
// only on posts that were sent to them. The internal thread is for the team and
// does not exist for an approver.

const publicationMessageLimit = 200

type PublicationMessageResponse struct {
	ID            string    `json:"id" doc:"A message id, or review-feedback:<id> / review-note:<id> for text read from a review request."`
	Channel       string    `json:"channel" enum:"internal,client"`
	AuthorID      string    `json:"author_id"`
	AuthorName    string    `json:"author_name" doc:"Display name or username; empty when the author has set neither."`
	FromClient    bool      `json:"from_client" doc:"True when the author is the client rather than the team."`
	Body          string    `json:"body"`
	CreatedAt     time.Time `json:"created_at"`
	FromReviewKey string    `json:"from_review_id,omitempty" doc:"The review request this text belongs to, when it was read from one."`
}

type PublicationMessagesInput struct {
	PathID  string `path:"id"`
	Channel string `query:"channel" enum:"internal,client" doc:"Which thread to read."`
}
type PublicationMessagesOutput struct{ Body []PublicationMessageResponse }
type PublicationMessageCreateInput struct {
	PathID string `path:"id"`
	Body   struct {
		Channel string `json:"channel" enum:"internal,client"`
		Text    string `json:"body" minLength:"1" maxLength:"4000"`
	}
}
type PublicationMessageOutput struct{ Body PublicationMessageResponse }

func (h *PublicationHandler) registerPublicationMessages(api huma.API) {
	huma.Register(api, huma.Operation{OperationID: "list-publication-messages", Method: http.MethodGet, Path: "/publications/{id}/messages", Summary: "Read the internal or client thread of a post", Tags: []string{tagPublications}, Middlewares: huma.Middlewares{middleware.AuthMiddleware(api, h.auth)}, Errors: []int{403, 404}}, h.listPublicationMessages)
	huma.Register(api, huma.Operation{OperationID: "create-publication-message", Method: http.MethodPost, Path: "/publications/{id}/messages", Summary: "Write to the internal or client thread of a post", Tags: []string{tagPublications}, MaxBodyBytes: 16384, Middlewares: huma.Middlewares{middleware.AuthMiddleware(api, h.auth)}, Errors: []int{403, 404}}, h.createPublicationMessage)
}

// messageAccess resolves what userID may do with one post's threads. An approver
// gets the client thread when a review of this post was sent to them, and
// nothing else, whether or not the workspace confines approvers to review.
func (h *PublicationHandler) messageAccess(ctx context.Context, publicationID, userID, channel string, write bool) (*models.Publication, bool, error) {
	var post models.Publication
	if err := h.db.NewSelect().Model(&post).Where("id = ?", publicationPathID(publicationID)).Scan(ctx); err != nil {
		return nil, false, huma.Error404NotFound("publication not found")
	}
	decision, err := requireWorkspaceDecision(ctx, h.db, post.WorkspaceID, userID, workspaceaccess.LevelReview)
	if err != nil {
		return nil, false, err
	}
	if decision.Role == models.WorkspaceRoleApprover {
		if channel != models.PublicationMessageChannelClient {
			return nil, false, huma.Error404NotFound("publication not found")
		}
		sent, err := h.db.NewSelect().Model((*models.PublicationReview)(nil)).Where("publication_id = ? AND reviewer_id = ?", post.ID, userID).Exists(ctx)
		if err != nil {
			return nil, false, huma.Error500InternalServerError("failed to load messages")
		}
		if !sent {
			return nil, false, huma.Error404NotFound("publication not found")
		}
		return &post, true, nil
	}
	if write {
		if err := requireWorkspaceLevel(ctx, h.db, post.WorkspaceID, userID, workspaceaccess.LevelEdit); err != nil {
			return nil, false, err
		}
	}
	return &post, false, nil
}

func (h *PublicationHandler) listPublicationMessages(ctx context.Context, input *PublicationMessagesInput) (*PublicationMessagesOutput, error) {
	userID := middleware.GetUserID(ctx)
	post, client, err := h.messageAccess(ctx, input.PathID, userID, input.Channel, false)
	if err != nil {
		return nil, err
	}
	var rows []models.PublicationMessage
	if err := h.db.NewSelect().Model(&rows).Where("publication_id = ? AND channel = ?", post.ID, input.Channel).Order("created_at DESC").Limit(publicationMessageLimit).Scan(ctx); err != nil {
		return nil, huma.Error500InternalServerError("failed to load messages")
	}
	items := make([]PublicationMessageResponse, 0, len(rows))
	for _, row := range rows {
		items = append(items, PublicationMessageResponse{ID: row.ID, Channel: row.Channel, AuthorID: row.AuthorID, FromClient: row.AuthorRole == models.PublicationMessageAuthorClient, Body: row.Body, CreatedAt: row.CreatedAt})
	}
	if input.Channel == models.PublicationMessageChannelClient {
		// The review note (team to client) and feedback (client to team) already
		// hold the first messages of this thread; read them instead of copying.
		var reviews []models.PublicationReview
		query := h.db.NewSelect().Model(&reviews).Where("publication_id = ?", post.ID)
		if client {
			query = query.Where("reviewer_id = ?", userID)
		}
		if err := query.Order("created_at DESC").Limit(50).Scan(ctx); err != nil {
			return nil, huma.Error500InternalServerError("failed to load messages")
		}
		for _, review := range reviews {
			if text := strings.TrimSpace(review.Note); text != "" {
				items = append(items, PublicationMessageResponse{ID: "review-note:" + review.ID, Channel: input.Channel, AuthorID: review.RequestedBy, Body: text, CreatedAt: review.CreatedAt, FromReviewKey: review.ID})
			}
			if text := strings.TrimSpace(review.Feedback); text != "" {
				at := review.DecidedAt
				if at.IsZero() {
					at = review.CreatedAt
				}
				items = append(items, PublicationMessageResponse{ID: "review-feedback:" + review.ID, Channel: input.Channel, AuthorID: review.ReviewerID, FromClient: true, Body: text, CreatedAt: at, FromReviewKey: review.ID})
			}
		}
	}
	slices.SortStableFunc(items, func(a, b PublicationMessageResponse) int { return a.CreatedAt.Compare(b.CreatedAt) })
	if len(items) > publicationMessageLimit {
		items = items[len(items)-publicationMessageLimit:]
	}
	if err := nameMessageAuthors(ctx, h.db, items); err != nil {
		return nil, huma.Error500InternalServerError("failed to load messages")
	}
	return &PublicationMessagesOutput{Body: items}, nil
}

func (h *PublicationHandler) createPublicationMessage(ctx context.Context, input *PublicationMessageCreateInput) (*PublicationMessageOutput, error) {
	userID := middleware.GetUserID(ctx)
	text := strings.TrimSpace(input.Body.Text)
	if text == "" {
		return nil, huma.Error422UnprocessableEntity("message is empty")
	}
	post, client, err := h.messageAccess(ctx, input.PathID, userID, input.Body.Channel, true)
	if err != nil {
		return nil, err
	}
	row := models.PublicationMessage{ID: uuid.NewString(), PublicationID: post.ID, WorkspaceID: post.WorkspaceID, AuthorID: userID, AuthorRole: models.PublicationMessageAuthorTeam, Channel: input.Body.Channel, Body: text, CreatedAt: time.Now().UTC()}
	if client {
		row.AuthorRole = models.PublicationMessageAuthorClient
	}
	if _, err := h.db.NewInsert().Model(&row).Exec(ctx); err != nil {
		return nil, huma.Error500InternalServerError("failed to save message")
	}
	response := []PublicationMessageResponse{{ID: row.ID, Channel: row.Channel, AuthorID: row.AuthorID, FromClient: client, Body: row.Body, CreatedAt: row.CreatedAt}}
	if err := nameMessageAuthors(ctx, h.db, response); err != nil {
		return nil, huma.Error500InternalServerError("failed to save message")
	}
	return &PublicationMessageOutput{Body: response[0]}, nil
}

func nameMessageAuthors(ctx context.Context, db bun.IDB, items []PublicationMessageResponse) error {
	ids := make([]string, 0, len(items))
	for _, item := range items {
		if !slices.Contains(ids, item.AuthorID) {
			ids = append(ids, item.AuthorID)
		}
	}
	if len(ids) == 0 {
		return nil
	}
	var users []models.User
	if err := db.NewSelect().Model(&users).Column("id", "display_name", "username").Where("id IN (?)", bun.List(ids)).Scan(ctx); err != nil {
		return err
	}
	names := make(map[string]string, len(users))
	for _, user := range users {
		names[user.ID] = cmp.Or(strings.TrimSpace(user.DisplayName), strings.TrimSpace(user.Username))
	}
	for index := range items {
		items[index].AuthorName = names[items[index].AuthorID]
	}
	return nil
}
