package handlers

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/danielgtaylor/huma/v2"
	"github.com/danielgtaylor/huma/v2/adapters/humaecho"
	"github.com/labstack/echo/v4"
	"github.com/openpost/backend/internal/models"
	"github.com/stretchr/testify/require"
)

func TestUserPreferencesRememberClientsPerUserAndKeepRecentOrder(t *testing.T) {
	t.Parallel()
	db := createHandlerTestDB(t, (*models.User)(nil))
	seedHandlerUsers(t, db, "user-1", "user-2")
	e := echo.New()
	api := humaecho.NewV4WithGroup(e, e.Group("/api/v1"), huma.DefaultConfig("Test", "1.0.0"))
	NewUserPreferencesHandler(db, testAuthenticator{}).RegisterRoutes(api)
	ctx := t.Context()
	call := func(method string, body any) (int, UserPreferences) {
		response := publicationApplicationRequest(ctx, t, e, method, "/api/v1/user/preferences", body)
		var parsed UserPreferences
		if response.Code == http.StatusOK {
			require.NoError(t, json.Unmarshal(response.Body.Bytes(), &parsed))
		}
		return response.Code, parsed
	}

	code, empty := call(http.MethodGet, nil)
	require.Equal(t, http.StatusOK, code)
	require.Empty(t, empty.ClientIDs)
	require.Empty(t, empty.RecentClientIDs)

	code, saved := call(http.MethodPut, map[string]any{"client_ids": []string{"client-a"}})
	require.Equal(t, http.StatusOK, code)
	require.Equal(t, []string{"client-a"}, saved.ClientIDs)
	code, _ = call(http.MethodPut, map[string]any{"client_ids": []string{"client-b"}})
	require.Equal(t, http.StatusOK, code)
	// Choosing all clients clears the selection and keeps the recent list.
	code, all := call(http.MethodPut, map[string]any{"client_ids": []string{}})
	require.Equal(t, http.StatusOK, code)
	require.Empty(t, all.ClientIDs)
	require.Equal(t, []string{"client-b", "client-a"}, all.RecentClientIDs)
	code, again := call(http.MethodPut, map[string]any{"client_ids": []string{"client-a", "client-c"}})
	require.Equal(t, http.StatusOK, code)
	require.Equal(t, []string{"client-a", "client-c", "client-b"}, again.RecentClientIDs)

	// A fresh read, as after the next sign-in on another device, returns the same choice.
	code, read := call(http.MethodGet, nil)
	require.Equal(t, http.StatusOK, code)
	require.Equal(t, again, read)

	// Another person is not affected.
	var other models.User
	require.NoError(t, db.NewSelect().Model(&other).Where("id = ?", "user-2").Scan(ctx))
	require.Equal(t, "{}", other.UIPreferencesJSON)

	code, _ = call(http.MethodPut, map[string]any{"client_ids": []string{"x", "x"}})
	require.Equal(t, http.StatusBadRequest, code)
	code, _ = call(http.MethodPut, map[string]any{"client_ids": []string{" "}})
	require.Equal(t, http.StatusBadRequest, code)
}

func TestUserPreferencesRefuseWorkspaceBoundCredentials(t *testing.T) {
	t.Parallel()
	db := createHandlerTestDB(t, (*models.User)(nil))
	seedHandlerUsers(t, db, "user-1")
	e := echo.New()
	api := humaecho.NewV4WithGroup(e, e.Group("/api/v1"), huma.DefaultConfig("Test", "1.0.0"))
	NewUserPreferencesHandler(db, testAuthenticator{}).RegisterRoutes(api)
	request := httptest.NewRequestWithContext(t.Context(), http.MethodGet, "/api/v1/user/preferences", nil)
	request.Header.Set("Authorization", "Bearer other-workspace-token")
	response := httptest.NewRecorder()
	e.ServeHTTP(response, request)
	require.Equal(t, http.StatusForbidden, response.Code, response.Body.String())
}
