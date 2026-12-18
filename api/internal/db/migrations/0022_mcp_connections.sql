CREATE TABLE mcp_authorization (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    workspace_slug text NOT NULL,
    project_key text NOT NULL,
    project_id uuid REFERENCES project(id) ON DELETE CASCADE,
    client_id text NOT NULL,
    redirect_uri text NOT NULL,
    resource text NOT NULL,
    scope text NOT NULL,
    state text NOT NULL,
    challenge text NOT NULL,
    request_ip inet NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    expires_at timestamptz NOT NULL DEFAULT (now() + interval '15 minutes'),
    decided_at timestamptz,
    membership_id uuid REFERENCES membership(id) ON DELETE CASCADE,
    user_id uuid REFERENCES app_user(id) ON DELETE CASCADE,
    code_hash text UNIQUE
);
CREATE INDEX mcp_authorization_ip_idx ON mcp_authorization (request_ip, created_at);
CREATE INDEX mcp_authorization_expiry_idx ON mcp_authorization (expires_at);

CREATE TABLE mcp_connection (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    project_id uuid NOT NULL REFERENCES project(id) ON DELETE CASCADE,
    membership_id uuid NOT NULL REFERENCES membership(id) ON DELETE CASCADE,
    user_id uuid NOT NULL REFERENCES app_user(id) ON DELETE CASCADE,
    client_id text NOT NULL,
    resource text NOT NULL,
    access_hash text NOT NULL UNIQUE,
    scope text NOT NULL,
    refresh_hash text NOT NULL UNIQUE,
    access_expires_at timestamptz NOT NULL DEFAULT (now() + interval '15 minutes'),
    expires_at timestamptz NOT NULL DEFAULT (now() + interval '30 days'),
    created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX mcp_connection_owner_idx ON mcp_connection (user_id, project_id);
CREATE INDEX mcp_connection_expiry_idx ON mcp_connection (expires_at);

CREATE TABLE mcp_used_refresh (
    hash text PRIMARY KEY,
    connection_id uuid NOT NULL REFERENCES mcp_connection(id) ON DELETE CASCADE
);
CREATE INDEX mcp_used_refresh_connection_idx ON mcp_used_refresh (connection_id);
