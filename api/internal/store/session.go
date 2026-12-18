package store

import (
	"context"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
)

// SessionTTL is shared by session creation and browser cookie expiry.
const SessionTTL = 30 * 24 * time.Hour

func (s *Store) RememberWorkspace(ctx context.Context, token string, workspaceID uuid.UUID) error {
	_, err := s.pool.Exec(ctx, `UPDATE session s SET last_workspace_id=$2 WHERE s.id=$1 AND EXISTS(SELECT 1 FROM membership m WHERE m.workspace_id=$2 AND m.user_id=s.user_id)`, HashToken(token), workspaceID)
	return err
}

// LastWorkspace validates the remembered membership and falls back to the
// earliest workspace. An inaccessible remembered id never reaches the client.
func (s *Store) LastWorkspace(ctx context.Context, token string) (*Membership, error) {
	var m Membership
	err := s.pool.QueryRow(ctx, `SELECT m.id,m.workspace_id,w.slug,w.name,w.issue_prefix,m.role::text FROM session s JOIN membership m ON m.user_id=s.user_id JOIN workspace w ON w.id=m.workspace_id WHERE s.id=$1 ORDER BY (w.id=s.last_workspace_id) DESC NULLS LAST,w.created_at,w.id LIMIT 1`, HashToken(token)).Scan(&m.ID, &m.WorkspaceID, &m.Slug, &m.Name, &m.IssuePrefix, &m.Role)
	if err == pgx.ErrNoRows {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	return &m, nil
}

// DeleteExpiredSessions removes only sessions that can no longer
// authenticate. Live sessions are never touched.
func (s *Store) DeleteExpiredSessions(ctx context.Context) (int64, error) {
	tag, err := s.pool.Exec(ctx, `DELETE FROM session WHERE expires_at <= now()`)
	if err != nil {
		return 0, err
	}
	return tag.RowsAffected(), nil
}

// CleanupExpiredAuthentication does bounded maintenance, preserving recent
// issuance counters and every live token. Invitations are retained for audit.
func (s *Store) CleanupExpiredAuthentication(ctx context.Context) error {
	return s.InTx(ctx, func(tx pgx.Tx) error {
		queries := []string{
			`DELETE FROM login_token WHERE token_hash IN (
			 SELECT token_hash FROM login_token WHERE expires_at<=now()
			 AND created_at<=now()-interval '15 minutes' ORDER BY expires_at,token_hash LIMIT 1000 FOR UPDATE SKIP LOCKED)`,
			`DELETE FROM github_authorization_state WHERE token_hash IN (
			 SELECT token_hash FROM github_authorization_state WHERE expires_at<=now()
			 ORDER BY expires_at,token_hash LIMIT 1000 FOR UPDATE SKIP LOCKED)`,
			`DELETE FROM mcp_authorization WHERE id IN (
			 SELECT id FROM mcp_authorization WHERE expires_at<=now()
			 ORDER BY expires_at,id LIMIT 1000 FOR UPDATE SKIP LOCKED)`,
			`DELETE FROM mcp_connection WHERE id IN (
			 SELECT id FROM mcp_connection WHERE expires_at<=now()
			 ORDER BY expires_at,id LIMIT 1000 FOR UPDATE SKIP LOCKED)`,
			// Processed webhook payloads and dead jobs are kept 30 days for
			// debugging, then dropped so they cannot grow without bound.
			// shortcut: 1000 rows per daily run, raise if deliveries exceed that.
			`DELETE FROM github_event WHERE delivery_id IN (
			 SELECT delivery_id FROM github_event WHERE processed_at<=now()-interval '30 days'
			 LIMIT 1000 FOR UPDATE SKIP LOCKED)`,
			`DELETE FROM job WHERE id IN (
			 SELECT id FROM job WHERE dead AND run_after<=now()-interval '30 days'
			 LIMIT 1000 FOR UPDATE SKIP LOCKED)`,
		}
		for _, query := range queries {
			if _, err := tx.Exec(ctx, query); err != nil {
				return err
			}
		}
		// Lock parents before checking their children in a fresh statement
		// snapshot. A child committed during candidate selection must survive;
		// the parent locks prevent new foreign-key references during deletion.
		rows, err := tx.Query(ctx, `SELECT s.token_hash FROM github_setup_state s WHERE s.expires_at<=now()
		 AND NOT EXISTS(SELECT 1 FROM github_authorization_state a WHERE a.setup_token_hash=s.token_hash)
		 ORDER BY s.expires_at,s.token_hash LIMIT 1000 FOR UPDATE SKIP LOCKED`)
		if err != nil {
			return err
		}
		hashes, err := pgx.CollectRows(rows, pgx.RowTo[string])
		if err != nil {
			return err
		}
		_, err = tx.Exec(ctx, `DELETE FROM github_setup_state s WHERE s.token_hash=ANY($1)
		 AND NOT EXISTS(SELECT 1 FROM github_authorization_state a WHERE a.setup_token_hash=s.token_hash)`, hashes)
		return err
	})
}
