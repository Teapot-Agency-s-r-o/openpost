package models

import (
	"time"

	"github.com/uptrace/bun"
)

const (
	PublicationMessageChannelInternal = "internal"
	PublicationMessageChannelClient   = "client"
	PublicationMessageAuthorTeam      = "team"
	PublicationMessageAuthorClient    = "client"
)

// PublicationMessage is one message in a post's internal or client thread.
type PublicationMessage struct {
	bun.BaseModel `bun:"table:publication_messages"`
	ID            string    `bun:",pk" json:"id"`
	PublicationID string    `bun:",notnull" json:"publication_id"`
	WorkspaceID   string    `bun:",notnull" json:"workspace_id"`
	AuthorID      string    `bun:",notnull" json:"author_id"`
	AuthorRole    string    `bun:",notnull" json:"author_role"`
	Channel       string    `bun:",notnull" json:"channel"`
	Body          string    `bun:",notnull" json:"body"`
	CreatedAt     time.Time `bun:",notnull" json:"created_at"`
}
