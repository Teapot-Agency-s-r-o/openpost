package handlers

import (
	"context"
	"encoding/json"
	"net/http"
	"testing"

	"github.com/danielgtaylor/huma/v2"
	"github.com/danielgtaylor/huma/v2/adapters/humaecho"
	"github.com/labstack/echo/v4"
	"github.com/openpost/backend/internal/api/middleware"
	"github.com/openpost/backend/internal/models"
	"github.com/stretchr/testify/require"
)

type reviewViewerAuthenticator struct{}

func (reviewViewerAuthenticator) AuthenticateBearer(context.Context, string) (*middleware.Principal, error) {
	return &middleware.Principal{UserID: "viewer-1"}, nil
}

func messagesPath(postID, channel string) string {
	return "/api/v1/publications/" + postID + "/messages?channel=" + channel
}

func (f *reviewInboxFixture) listMessages(t *testing.T, server *echo.Echo, postID, channel string) []PublicationMessageResponse {
	t.Helper()
	response := publicationApplicationRequest(t.Context(), t, server, http.MethodGet, messagesPath(postID, channel), nil)
	require.Equal(t, http.StatusOK, response.Code, response.Body.String())
	var items []PublicationMessageResponse
	require.NoError(t, json.Unmarshal(response.Body.Bytes(), &items))
	return items
}

func (f *reviewInboxFixture) writeMessage(server *echo.Echo, t *testing.T, postID, channel, text string) int {
	t.Helper()
	return publicationApplicationRequest(t.Context(), t, server, http.MethodPost, "/api/v1/publications/"+postID+"/messages", map[string]any{"channel": channel, "body": text}).Code
}

func TestPublicationMessagesThreadsAndPermissions(t *testing.T) {
	for _, reviewOnly := range []bool{false, true} {
		f := newReviewInboxFixture(t)
		_, err := f.srv.db.NewUpdate().Model((*models.Workspace)(nil)).Set("approver_review_only = ?", reviewOnly).Where("id = ?", "ws-1").Exec(t.Context())
		require.NoError(t, err)
		post := f.createPost(t, "Christmas gingerbread")
		unsent := f.createPost(t, "Never sent to a client")
		f.sendReview(t, post.ID, "client-1")

		// The team writes in both threads.
		require.Equal(t, http.StatusOK, f.writeMessage(f.editor, t, post.ID, "internal", "  Check the price first  "))
		require.Equal(t, http.StatusOK, f.writeMessage(f.editor, t, post.ID, "client", "Thanks, we will add the price."))
		require.Equal(t, http.StatusUnprocessableEntity, f.writeMessage(f.editor, t, post.ID, "client", "   "))

		internal := f.listMessages(t, f.editor, post.ID, "internal")
		require.Len(t, internal, 1)
		require.Equal(t, "Check the price first", internal[0].Body)
		require.False(t, internal[0].FromClient)

		// The client sees the team's reply in the client thread and can answer.
		seen := f.listMessages(t, f.client, post.ID, "client")
		require.Len(t, seen, 1)
		require.Equal(t, "Thanks, we will add the price.", seen[0].Body)
		require.False(t, seen[0].FromClient)
		require.Equal(t, http.StatusOK, f.writeMessage(f.client, t, post.ID, "client", "Perfect."))
		seen = f.listMessages(t, f.editor, post.ID, "client")
		require.Len(t, seen, 2)
		require.True(t, seen[1].FromClient)
		require.Equal(t, "Acme Client", seen[1].AuthorName)

		// The internal thread does not exist for a client: not readable, not writable, not leaked into the client thread.
		for _, status := range []int{
			publicationApplicationRequest(t.Context(), t, f.client, http.MethodGet, messagesPath(post.ID, "internal"), nil).Code,
			f.writeMessage(f.client, t, post.ID, "internal", "sneaky"),
		} {
			require.Equal(t, http.StatusNotFound, status, "reviewOnly=%v", reviewOnly)
		}
		for _, item := range f.listMessages(t, f.client, post.ID, "client") {
			require.NotEqual(t, "Check the price first", item.Body)
		}

		// A client who was not sent this post, and a post nobody sent them, are out of reach.
		require.Equal(t, http.StatusNotFound, publicationApplicationRequest(t.Context(), t, f.otherClient, http.MethodGet, messagesPath(post.ID, "client"), nil).Code)
		require.Equal(t, http.StatusNotFound, f.writeMessage(f.otherClient, t, post.ID, "client", "hello"))
		require.Equal(t, http.StatusNotFound, publicationApplicationRequest(t.Context(), t, f.client, http.MethodGet, messagesPath(unsent.ID, "client"), nil).Code)
		require.Equal(t, http.StatusNotFound, f.writeMessage(f.client, t, unsent.ID, "client", "hello"))
		require.Empty(t, f.listMessages(t, f.editor, unsent.ID, "client"))
	}
}

func TestPublicationClientThreadIncludesReviewFeedback(t *testing.T) {
	f := newReviewInboxFixture(t)
	post := f.createPost(t, "Needs the price")
	review := f.sendReview(t, post.ID, "client-1")
	response := publicationApplicationRequest(t.Context(), t, f.client, http.MethodPut, "/api/v1/publications/"+post.ID+"/reviews/"+review.ID, map[string]any{"expected_epoch": review.Epoch, "decision": "changes_requested", "feedback": "Please add the price."})
	require.Equal(t, http.StatusOK, response.Code, response.Body.String())
	require.Equal(t, http.StatusOK, f.writeMessage(f.editor, t, post.ID, "client", "Added."))

	for _, server := range []*echo.Echo{f.editor, f.client} {
		items := f.listMessages(t, server, post.ID, "client")
		require.Len(t, items, 2)
		require.Equal(t, "review-feedback:"+review.ID, items[0].ID)
		require.True(t, items[0].FromClient)
		require.Equal(t, "Please add the price.", items[0].Body)
		require.Equal(t, "Added.", items[1].Body)
	}
	require.Empty(t, f.listMessages(t, f.editor, post.ID, "internal"))
}

func TestPublicationMessagesViewerReadsButCannotWrite(t *testing.T) {
	f := newReviewInboxFixture(t)
	seedHandlerUsers(t, f.srv.db, "viewer-1")
	_, err := f.srv.db.NewInsert().Model(&models.WorkspaceMember{WorkspaceID: "ws-1", UserID: "viewer-1", Role: models.WorkspaceRoleViewer, Status: models.WorkspaceMemberStatusActive}).Exec(t.Context())
	require.NoError(t, err)
	server := echo.New()
	h := NewPublicationHandler(f.srv.db, reviewViewerAuthenticator{}, nil)
	h.RegisterRoutes(humaecho.NewV4WithGroup(server, server.Group("/api/v1"), huma.DefaultConfig("Test", "1")))
	post := f.createPost(t, "Internal discussion")
	require.Equal(t, http.StatusOK, f.writeMessage(f.editor, t, post.ID, "internal", "Team note"))

	require.Len(t, f.listMessages(t, server, post.ID, "internal"), 1)
	require.Equal(t, http.StatusForbidden, f.writeMessage(server, t, post.ID, "internal", "viewer note"))
}
