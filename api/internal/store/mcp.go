package store

import (
	"context"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
)

type MCPAuthorization struct {
	WorkspaceSlug, ProjectKey, ClientID, RedirectURI, Resource, Scope, State, Challenge string
}

type MCPApproval struct {
	WorkspaceName string `json:"workspace_name"`
	ProjectName   string `json:"project_name"`
	ProjectKey    string `json:"project_key"`
	ClientID      string `json:"-"`
}

func (s *Store) StartMCPAuthorization(ctx context.Context, a MCPAuthorization, ip string) (uuid.UUID, error) {
	var id uuid.UUID
	err := s.InTx(ctx, func(tx pgx.Tx) error {
		if _, err := tx.Exec(ctx, `SELECT pg_advisory_xact_lock(hashtextextended('mcp-ip:' || $1, 0))`, ip); err != nil {
			return err
		}
		return mapErr(tx.QueryRow(ctx, `
			INSERT INTO mcp_authorization (workspace_slug,project_key,client_id,redirect_uri,resource,scope,state,challenge,request_ip)
			SELECT $1,$2,$3,$4,$5,$6,$7,$8,$9::inet
			WHERE (SELECT count(*) FROM mcp_authorization WHERE request_ip=$9::inet AND created_at>now()-interval '15 minutes') < 60
			RETURNING id`, a.WorkspaceSlug, a.ProjectKey, a.ClientID, a.RedirectURI, a.Resource, a.Scope, a.State, a.Challenge, ip).Scan(&id))
	})
	if err == ErrNotFound {
		return uuid.Nil, ErrRateLimited
	}
	return id, err
}

// Never resolve a requested project until a signed-in member visits the approval.
const mcpPendingProjectJoins = `
	JOIN workspace w ON w.slug=a.workspace_slug
	JOIN project p ON p.workspace_id=w.id AND p.key=a.project_key AND p.status='active'
	JOIN membership m ON m.workspace_id=w.id AND m.user_id=$2
	WHERE a.id=$1 AND a.decided_at IS NULL AND a.expires_at>clock_timestamp()`

func (s *Store) MCPApproval(ctx context.Context, id, user uuid.UUID) (MCPApproval, error) {
	var a MCPApproval
	err := s.pool.QueryRow(ctx, `SELECT w.name,p.name,p.key,a.client_id FROM mcp_authorization a`+mcpPendingProjectJoins, id, user).
		Scan(&a.WorkspaceName, &a.ProjectName, &a.ProjectKey, &a.ClientID)
	return a, mapErr(err)
}

func (s *Store) DecideMCPApproval(ctx context.Context, id, user uuid.UUID, code string) (redirect, state string, err error) {
	var hash *string
	if code != "" {
		v := HashToken(code)
		hash = &v
	}
	err = mapErr(s.pool.QueryRow(ctx, `
		WITH target AS (SELECT a.id,p.id AS project_id,m.id AS membership_id FROM mcp_authorization a`+mcpPendingProjectJoins+`)
		UPDATE mcp_authorization a SET decided_at=clock_timestamp(),code_hash=$3,project_id=t.project_id,membership_id=t.membership_id,user_id=$2
		FROM target t WHERE a.id=t.id AND a.decided_at IS NULL AND a.expires_at>clock_timestamp()
		RETURNING a.redirect_uri,a.state`, id, user, hash).Scan(&redirect, &state))
	return
}

// The code is consumed and a connection is issued in one statement. A refresh
// token can rotate a connection but cannot change its client, project or scope.
func (s *Store) ExchangeMCPCode(ctx context.Context, a MCPAuthorization, code, access, refresh string) (scope string, err error) {
	err = mapErr(s.pool.QueryRow(ctx, `
		WITH claimed AS (
		    UPDATE mcp_authorization a SET code_hash=NULL FROM membership m,project p
		    WHERE a.code_hash=$1 AND a.client_id=$2 AND a.redirect_uri=$3 AND a.resource=$4 AND a.challenge=$5
		      AND a.expires_at>clock_timestamp() AND a.decided_at>clock_timestamp()-interval '2 minutes'
		      AND m.id=a.membership_id AND m.user_id=a.user_id
		      AND p.id=a.project_id AND p.workspace_id=m.workspace_id AND p.status='active'
		    RETURNING a.project_id,a.membership_id,m.user_id,a.client_id,a.resource,a.scope
		)
		INSERT INTO mcp_connection (project_id,membership_id,user_id,client_id,resource,scope,access_hash,refresh_hash)
		SELECT project_id,membership_id,user_id,client_id,resource,scope,$6,$7 FROM claimed RETURNING scope`,
		HashToken(code), a.ClientID, a.RedirectURI, a.Resource, a.Challenge, HashToken(access), HashToken(refresh)).Scan(&scope))
	return
}

func (s *Store) RefreshMCPConnection(ctx context.Context, clientID, resource, scope, priorRefresh, access, refresh string) (granted string, err error) {
	priorHash := HashToken(priorRefresh)
	err = s.InTx(ctx, func(tx pgx.Tx) error {
		// A concurrent use of the same token waits for its rotation to commit.
		var id uuid.UUID
		err := tx.QueryRow(ctx, `
			UPDATE mcp_connection c SET access_hash=$5,refresh_hash=$6,access_expires_at=clock_timestamp()+interval '15 minutes'
			FROM membership m,project p
			WHERE c.refresh_hash=$1 AND c.client_id=$2 AND c.resource=$3 AND ($4='' OR c.scope=$4)
			  AND c.expires_at>clock_timestamp() AND m.id=c.membership_id AND m.user_id=c.user_id
			  AND p.id=c.project_id AND p.workspace_id=m.workspace_id AND p.status='active'
			RETURNING c.id,c.scope`, priorHash, clientID, resource, scope, HashToken(access), HashToken(refresh)).Scan(&id, &granted)
		if err == pgx.ErrNoRows {
			// Reuse of a rotated refresh token invalidates the whole grant, but
			// only for the client and resource that originally received it.
			_, err = tx.Exec(ctx, `DELETE FROM mcp_connection c USING mcp_used_refresh r
				WHERE r.hash=$1 AND c.id=r.connection_id AND c.client_id=$2 AND c.resource=$3`, priorHash, clientID, resource)
			return err
		}
		if err != nil {
			return err
		}
		_, err = tx.Exec(ctx, `INSERT INTO mcp_used_refresh (hash,connection_id) VALUES ($1,$2)`, priorHash, id)
		return err
	})
	if err == nil && granted == "" {
		err = ErrNotFound
	}
	return
}

func (s *Store) MCPTokenProject(ctx context.Context, access, resource, slug, key string) (workspace, project uuid.UUID, err error) {
	err = mapErr(s.pool.QueryRow(ctx, `
		SELECT p.workspace_id,p.id FROM mcp_connection c
		JOIN membership m ON m.id=c.membership_id AND m.user_id=c.user_id
		JOIN project p ON p.id=c.project_id AND p.workspace_id=m.workspace_id AND p.status='active'
		JOIN workspace w ON w.id=p.workspace_id
		WHERE c.access_hash=$1 AND c.resource=$2 AND w.slug=$3 AND p.key=$4
		  AND c.expires_at>clock_timestamp() AND c.access_expires_at>clock_timestamp()`, HashToken(access), resource, slug, key).
		Scan(&workspace, &project))
	return
}

type MCPConnection struct {
	ID          uuid.UUID `json:"id"`
	ProjectKey  string    `json:"project_key"`
	ProjectName string    `json:"project_name"`
	ClientID    string    `json:"-"`
	CreatedAt   time.Time `json:"created_at"`
}

func (s *Store) ListMCPConnections(ctx context.Context, user, workspace uuid.UUID) ([]MCPConnection, error) {
	rows, err := s.pool.Query(ctx, `
		SELECT c.id,p.key,p.name,c.client_id,c.created_at FROM mcp_connection c
		JOIN project p ON p.id=c.project_id WHERE c.user_id=$1 AND p.workspace_id=$2 AND c.expires_at>clock_timestamp()
		ORDER BY c.created_at DESC,c.id`, user, workspace)
	if err != nil {
		return nil, err
	}
	return pgx.CollectRows(rows, pgx.RowToStructByPos[MCPConnection])
}

func (s *Store) DisconnectMCP(ctx context.Context, user, workspace, id uuid.UUID) error {
	tag, err := s.pool.Exec(ctx, `DELETE FROM mcp_connection c USING project p
		WHERE c.id=$1 AND c.user_id=$2 AND p.id=c.project_id AND p.workspace_id=$3`, id, user, workspace)
	if err == nil && tag.RowsAffected() == 0 {
		return ErrNotFound
	}
	return err
}
