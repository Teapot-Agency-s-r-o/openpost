-- Messages on a post. The internal channel is for the agency team only. The
-- client channel is the conversation with the approver the post was sent to;
-- the approver's review feedback and the sender's review note are read into it
-- from publication_reviews, so nothing is copied.
CREATE TABLE publication_messages (
    id text PRIMARY KEY,
    publication_id text NOT NULL REFERENCES publications(id) ON DELETE CASCADE,
    workspace_id text NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
    author_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    author_role text NOT NULL CHECK (author_role IN ('team', 'client')),
    channel text NOT NULL CHECK (channel IN ('internal', 'client')),
    body text NOT NULL CHECK (length(body) BETWEEN 1 AND 4000),
    created_at timestamp without time zone NOT NULL
);

CREATE INDEX publication_messages_thread_idx ON publication_messages (publication_id, channel, created_at);
