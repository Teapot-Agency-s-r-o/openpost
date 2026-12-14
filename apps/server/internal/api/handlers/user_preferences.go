package handlers

import (
	"context"
	"encoding/json"
	"net/http"
	"strings"

	"github.com/danielgtaylor/huma/v2"
	"github.com/openpost/backend/internal/api/middleware"
	"github.com/openpost/backend/internal/models"
	"github.com/uptrace/bun"
)

const (
	maxRememberedClients       = 20
	maxRecentRememberedClients = 5
	maxClientIDLength          = 100
)

// UserPreferencesHandler stores small per-person interface choices on the
// server so they follow the person across devices and sign-ins.
type UserPreferencesHandler struct {
	db   *bun.DB
	auth middleware.Authenticator
}

func NewUserPreferencesHandler(db *bun.DB, auth middleware.Authenticator) *UserPreferencesHandler {
	return &UserPreferencesHandler{db: db, auth: auth}
}

// UserPreferences is the saved client choice. An empty ClientIDs means the
// person last looked at all clients.
type UserPreferences struct {
	ClientIDs       []string `json:"client_ids" doc:"Client groups the person last selected; empty means all clients"`
	RecentClientIDs []string `json:"recent_client_ids" doc:"Client groups the person worked with most recently, newest first"`
}

type UserPreferencesOutput struct {
	Body UserPreferences
}

type UpdateUserPreferencesInput struct {
	Body struct {
		ClientIDs []string `json:"client_ids" maxItems:"20" doc:"Client groups to remember as the current selection; empty means all clients"`
	}
}

func (h *UserPreferencesHandler) RegisterRoutes(api huma.API) {
	huma.Register(api, huma.Operation{
		OperationID: "get-user-preferences",
		Method:      http.MethodGet,
		Path:        "/user/preferences",
		Summary:     "Get the signed-in person's saved interface preferences",
		Tags:        []string{tagAuth},
		Middlewares: huma.Middlewares{middleware.AuthMiddleware(api, h.auth)},
		Errors:      []int{403, 500},
	}, h.get)
	huma.Register(api, huma.Operation{
		OperationID:  "update-user-preferences",
		Method:       http.MethodPut,
		Path:         "/user/preferences",
		Summary:      "Remember which clients the signed-in person last selected",
		Tags:         []string{tagAuth},
		MaxBodyBytes: 8 * 1024,
		Middlewares:  huma.Middlewares{middleware.AuthMiddleware(api, h.auth)},
		Errors:       []int{400, 403, 500},
	}, h.update)
}

func (h *UserPreferencesHandler) get(ctx context.Context, _ *struct{}) (*UserPreferencesOutput, error) {
	userID, err := requirePersonalCredential(ctx)
	if err != nil {
		return nil, err
	}
	stored, err := h.load(ctx, h.db, userID)
	if err != nil {
		return nil, huma.Error500InternalServerError("failed to load preferences")
	}
	return &UserPreferencesOutput{Body: stored}, nil
}

func (h *UserPreferencesHandler) update(ctx context.Context, input *UpdateUserPreferencesInput) (*UserPreferencesOutput, error) {
	userID, err := requirePersonalCredential(ctx)
	if err != nil {
		return nil, err
	}
	selected, ok := cleanClientIDs(input.Body.ClientIDs, maxRememberedClients)
	if !ok {
		return nil, huma.Error400BadRequest("client_ids must be unique, non-empty identifiers")
	}
	var saved UserPreferences
	err = h.db.RunInTx(ctx, nil, func(ctx context.Context, tx bun.Tx) error {
		// Lock the row so two devices saving at once keep a consistent recent list.
		var locked models.User
		if err := tx.NewSelect().Model(&locked).Column("id").Where("id = ?", userID).For("UPDATE").Scan(ctx); err != nil {
			return err
		}
		current, err := h.load(ctx, tx, userID)
		if err != nil {
			return err
		}
		recent := append(append([]string{}, selected...), current.RecentClientIDs...)
		recent, _ = cleanClientIDs(dedupeStrings(recent), maxRecentRememberedClients)
		saved = UserPreferences{ClientIDs: selected, RecentClientIDs: recent}
		encoded, err := json.Marshal(saved)
		if err != nil {
			return err
		}
		_, err = tx.NewUpdate().Model((*models.User)(nil)).
			Set("ui_preferences_json = ?", string(encoded)).
			Where("id = ?", userID).Exec(ctx)
		return err
	})
	if err != nil {
		return nil, huma.Error500InternalServerError("failed to save preferences")
	}
	return &UserPreferencesOutput{Body: saved}, nil
}

// requirePersonalCredential keeps these account-wide choices away from
// credentials that are bound to one workspace.
func requirePersonalCredential(ctx context.Context) (string, error) {
	userID := middleware.GetUserID(ctx)
	if userID == "" {
		return "", huma.Error401Unauthorized("authentication required")
	}
	if middleware.GetWorkspaceID(ctx) != "" {
		return "", huma.Error403Forbidden("workspace-bound credentials cannot use account preferences")
	}
	return userID, nil
}

func (h *UserPreferencesHandler) load(ctx context.Context, db bun.IDB, userID string) (UserPreferences, error) {
	var raw string
	if err := db.NewSelect().Model((*models.User)(nil)).Column("ui_preferences_json").Where("id = ?", userID).Scan(ctx, &raw); err != nil {
		return UserPreferences{}, err
	}
	stored := UserPreferences{}
	if strings.TrimSpace(raw) != "" {
		_ = json.Unmarshal([]byte(raw), &stored) // an unreadable document reads as no preference
	}
	if stored.ClientIDs == nil {
		stored.ClientIDs = []string{}
	}
	if stored.RecentClientIDs == nil {
		stored.RecentClientIDs = []string{}
	}
	return stored, nil
}

func dedupeStrings(values []string) []string {
	seen := make(map[string]struct{}, len(values))
	out := make([]string, 0, len(values))
	for _, value := range values {
		if _, ok := seen[value]; ok {
			continue
		}
		seen[value] = struct{}{}
		out = append(out, value)
	}
	return out
}

// cleanClientIDs trims the list and reports false when an entry is empty,
// duplicated or too long. A longer list is cut to limit only for recents.
func cleanClientIDs(values []string, limit int) ([]string, bool) {
	out := make([]string, 0, len(values))
	seen := make(map[string]struct{}, len(values))
	for _, value := range values {
		value = strings.TrimSpace(value)
		if value == "" || len(value) > maxClientIDLength {
			return nil, false
		}
		if _, ok := seen[value]; ok {
			return nil, false
		}
		seen[value] = struct{}{}
		out = append(out, value)
	}
	if len(out) > limit {
		out = out[:limit]
	}
	return out, true
}
