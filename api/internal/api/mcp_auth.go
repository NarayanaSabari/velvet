package api

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"errors"
	"fmt"
	"mime"
	"net/http"
	"net/url"
	"regexp"
	"strconv"
	"strings"

	"github.com/NarayanaSabari/velvet-otter-lab/api/internal/store"
	"github.com/google/uuid"
)

const (
	mcpProjectKey       ctxKey = "mcp_project"
	mcpReadScope               = "velvet:read"
	mcpResourceMetadata        = "/.well-known/oauth-protected-resource"
)

var (
	mcpSlugShape      = regexp.MustCompile(`^[a-z0-9][a-z0-9-]{0,62}$`)
	mcpVerifierShape  = regexp.MustCompile(`^[a-zA-Z0-9._~-]{43,128}$`)
	mcpChallengeShape = regexp.MustCompile(`^[a-zA-Z0-9_-]{43}$`)
)

type mcpProject struct {
	WorkspaceID, ProjectID uuid.UUID
	Slug, Key              string
}

func mcpProjectFromContext(ctx context.Context) (mcpProject, bool) {
	p, ok := ctx.Value(mcpProjectKey).(mcpProject)
	return p, ok
}

func (s *Server) registerMCPRoutes(mux *http.ServeMux) {
	tools := s.newMCPToolHandler()
	mux.Handle("/mcp/{slug}/{project}", s.requireMCPGrant(tools))
	mux.HandleFunc("GET "+mcpResourceMetadata+"/mcp/{slug}/{project}", s.handleMCPResourceMetadata)
	mux.HandleFunc("GET /.well-known/oauth-authorization-server", s.handleMCPAuthorizationMetadata)
	mux.HandleFunc("GET /oauth/authorize", s.handleMCPAuthorize)
	mux.HandleFunc("POST /oauth/token", s.handleMCPToken)
	mux.Handle("GET /api/v1/mcp/approvals/{id}", s.RequireAuth(http.HandlerFunc(s.handleMCPApproval)))
	mux.Handle("POST /api/v1/mcp/approvals/{id}", s.RequireAuth(http.HandlerFunc(s.handleMCPDecision)))
	mux.Handle("GET /api/v1/w/{slug}/mcp/connections", s.RequireWorkspace(http.HandlerFunc(s.handleListMCPConnections)))
	mux.Handle("DELETE /api/v1/w/{slug}/mcp/connections/{id}", s.RequireWorkspace(http.HandlerFunc(s.handleDisconnectMCP)))
}

func (s *Server) mcpIssuer() string { return strings.TrimRight(s.cfg.BaseURL, "/") }

func (s *Server) mcpResource(slug, key string) string {
	return s.mcpIssuer() + "/mcp/" + slug + "/" + key
}

func (s *Server) mcpTarget(resource string) (slug, key string, ok bool) {
	path, ok := strings.CutPrefix(resource, s.mcpIssuer()+"/mcp/")
	if !ok {
		return "", "", false
	}
	slug, key, ok = strings.Cut(path, "/")
	return slug, key, ok && mcpSlugShape.MatchString(slug) && store.ValidProjectKey(key)
}

func (s *Server) handleMCPResourceMetadata(w http.ResponseWriter, r *http.Request) {
	slug, key := r.PathValue("slug"), r.PathValue("project")
	if !mcpSlugShape.MatchString(slug) || !store.ValidProjectKey(key) {
		http.NotFound(w, r)
		return
	}
	WriteJSON(w, http.StatusOK, map[string]any{
		"resource": s.mcpResource(slug, key), "authorization_servers": []string{s.mcpIssuer()},
		"scopes_supported": []string{mcpReadScope}, "bearer_methods_supported": []string{"header"},
	})
}

func (s *Server) handleMCPAuthorizationMetadata(w http.ResponseWriter, _ *http.Request) {
	issuer := s.mcpIssuer()
	WriteJSON(w, http.StatusOK, map[string]any{
		"issuer": issuer, "authorization_endpoint": issuer + "/oauth/authorize", "token_endpoint": issuer + "/oauth/token",
		"response_types_supported": []string{"code"}, "grant_types_supported": []string{"authorization_code", "refresh_token"},
		"code_challenge_methods_supported": []string{"S256"}, "token_endpoint_auth_methods_supported": []string{"none"},
		"scopes_supported":                      []string{mcpReadScope, "offline_access"},
		"client_id_metadata_document_supported": true, "authorization_response_iss_parameter_supported": true,
	})
}

const (
	mcpClaudeCodeID = "https://claude.ai/oauth/claude-code-client-metadata"
	mcpClaudeID     = "https://claude.ai/oauth/mcp-oauth-client-metadata"
	mcpCodexID      = "https://chatgpt.com/oauth/codex/client.json"
)

func mcpClientName(id string) string {
	switch id {
	case mcpClaudeCodeID:
		return "Claude Code"
	case mcpClaudeID:
		return "Claude"
	case mcpCodexID:
		return "Codex"
	}
	return "Unknown client"
}

// shortcut: pin the three supported clients' published identities and callback
// paths. Use a vetted metadata resolver if Velvet opens to additional clients.
// No user-provided URL is fetched, registered or used as a default callback.
func validMCPRedirect(client, raw string) bool {
	if client == mcpClaudeID {
		return raw == "https://claude.ai/api/mcp/auth_callback"
	}
	if client != mcpClaudeCodeID && client != mcpCodexID {
		return false
	}
	u, err := url.Parse(raw)
	if err != nil || u.Scheme != "http" || u.User != nil || u.Opaque != "" || u.EscapedPath() != "/callback" {
		return false
	}
	port, err := strconv.Atoi(u.Port())
	return err == nil && port > 0 && port <= 65535 &&
		(u.Hostname() == "127.0.0.1" || u.Hostname() == "localhost") &&
		raw == "http://"+u.Hostname()+":"+u.Port()+"/callback"
}

func oauthError(w http.ResponseWriter, status int, code string) {
	w.Header().Set("Cache-Control", "no-store")
	WriteJSON(w, status, map[string]string{"error": code})
}

func hasSingleOAuthValues(v url.Values) bool {
	for _, values := range v {
		if len(values) != 1 {
			return false
		}
	}
	return true
}

func normalizeMCPScope(raw string) (string, bool) {
	if raw == "" {
		return mcpReadScope, true
	}
	var read, offline bool
	for _, scope := range strings.Fields(raw) {
		switch scope {
		case mcpReadScope:
			read = true
		case "offline_access":
			offline = true
		default:
			return "", false
		}
	}
	if offline {
		return mcpReadScope + " offline_access", read
	}
	return mcpReadScope, read
}

func (s *Server) handleMCPAuthorize(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	w.Header().Set("Referrer-Policy", "no-referrer")
	if len(r.URL.RawQuery) > 8192 {
		oauthError(w, http.StatusBadRequest, "invalid_request")
		return
	}
	v, err := url.ParseQuery(r.URL.RawQuery)
	if err != nil || !hasSingleOAuthValues(v) {
		oauthError(w, http.StatusBadRequest, "invalid_request")
		return
	}
	clientID, redirect := v.Get("client_id"), v.Get("redirect_uri")
	if !validMCPRedirect(clientID, redirect) {
		oauthError(w, http.StatusBadRequest, "invalid_client")
		return
	}
	scope, ok := normalizeMCPScope(v.Get("scope"))
	if !ok {
		oauthError(w, http.StatusBadRequest, "invalid_scope")
		return
	}
	resource, state, challenge := v.Get("resource"), v.Get("state"), v.Get("code_challenge")
	slug, key, ok := s.mcpTarget(resource)
	if !ok {
		oauthError(w, http.StatusBadRequest, "invalid_target")
		return
	}
	if v.Get("response_type") != "code" || v.Get("code_challenge_method") != "S256" || !mcpChallengeShape.MatchString(challenge) || state == "" || len(state) > 512 {
		oauthError(w, http.StatusBadRequest, "invalid_request")
		return
	}
	ip, err := s.clientIP(r)
	if err != nil {
		oauthError(w, http.StatusBadRequest, "invalid_request")
		return
	}
	a := store.MCPAuthorization{WorkspaceSlug: slug, ProjectKey: key, ClientID: clientID, RedirectURI: redirect, Resource: resource, Scope: scope, State: state, Challenge: challenge}
	id, err := s.store.StartMCPAuthorization(r.Context(), a, ip)
	if errors.Is(err, store.ErrRateLimited) {
		w.Header().Set("Retry-After", "900")
		oauthError(w, http.StatusTooManyRequests, "temporarily_unavailable")
		return
	}
	if err != nil {
		oauthError(w, http.StatusInternalServerError, "server_error")
		return
	}
	http.Redirect(w, r, "/mcp/approve?request="+id.String(), http.StatusSeeOther)
}

func (s *Server) handleMCPApproval(w http.ResponseWriter, r *http.Request) {
	if !requireCookieAuthentication(w, r) {
		return
	}
	w.Header().Set("Cache-Control", "no-store")
	user, _ := CurrentUser(r.Context())
	id, err := uuid.Parse(r.PathValue("id"))
	if err != nil {
		WriteError(w, http.StatusNotFound, "not_found", "connection request is unavailable")
		return
	}
	approval, err := s.store.MCPApproval(r.Context(), id, user.ID)
	if err != nil {
		writeMCPPrivateError(w, err)
		return
	}
	WriteJSON(w, http.StatusOK, struct {
		store.MCPApproval
		ClientName string `json:"client_name"`
	}{approval, mcpClientName(approval.ClientID)})
}

func (s *Server) handleMCPDecision(w http.ResponseWriter, r *http.Request) {
	if !requireCookieAuthentication(w, r) {
		return
	}
	w.Header().Set("Cache-Control", "no-store")
	user, _ := CurrentUser(r.Context())
	id, err := uuid.Parse(r.PathValue("id"))
	if err != nil {
		WriteError(w, http.StatusNotFound, "not_found", "connection request is unavailable")
		return
	}
	var input struct {
		Allow *bool `json:"allow"`
	}
	if !DecodeJSON(w, r, &input) {
		return
	}
	if input.Allow == nil {
		WriteError(w, http.StatusBadRequest, "invalid_request", "allow is required")
		return
	}
	code := ""
	if *input.Allow {
		code = newMCPCredential()
	}
	redirect, state, err := s.store.DecideMCPApproval(r.Context(), id, user.ID, code)
	if err != nil {
		writeMCPPrivateError(w, err)
		return
	}
	q := url.Values{"state": {state}, "iss": {s.mcpIssuer()}}
	if code == "" {
		q.Set("error", "access_denied")
	} else {
		q.Set("code", code)
	}
	// StartMCPAuthorization only persists exact registered callbacks without a query.
	WriteJSON(w, http.StatusOK, map[string]string{"redirect_url": redirect + "?" + q.Encode()})
}

func newMCPCredential() string {
	var raw [32]byte
	rand.Read(raw[:])
	return base64.RawURLEncoding.EncodeToString(raw[:])
}

func (s *Server) handleMCPToken(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	w.Header().Set("Pragma", "no-cache")
	media, _, _ := mime.ParseMediaType(r.Header.Get("Content-Type"))
	if media != "application/x-www-form-urlencoded" || r.URL.RawQuery != "" || r.Header.Get("Authorization") != "" {
		oauthError(w, http.StatusBadRequest, "invalid_request")
		return
	}
	r.Body = http.MaxBytesReader(w, r.Body, 8192)
	if r.ParseForm() != nil || !hasSingleOAuthValues(r.PostForm) || r.PostForm.Has("client_secret") {
		oauthError(w, http.StatusBadRequest, "invalid_request")
		return
	}
	v := r.PostForm
	client, resource := v.Get("client_id"), v.Get("resource")
	if mcpClientName(client) == "Unknown client" {
		oauthError(w, http.StatusBadRequest, "invalid_client")
		return
	}
	if _, _, ok := s.mcpTarget(resource); !ok {
		oauthError(w, http.StatusBadRequest, "invalid_target")
		return
	}
	access, refresh := newMCPCredential(), newMCPCredential()
	var granted string
	var err error
	switch v.Get("grant_type") {
	case "authorization_code":
		code, redirect, verifier := v.Get("code"), v.Get("redirect_uri"), v.Get("code_verifier")
		if !mcpChallengeShape.MatchString(code) || !validMCPRedirect(client, redirect) || !mcpVerifierShape.MatchString(verifier) {
			oauthError(w, http.StatusBadRequest, "invalid_grant")
			return
		}
		hash := sha256.Sum256([]byte(verifier))
		a := store.MCPAuthorization{ClientID: client, RedirectURI: redirect, Resource: resource, Challenge: base64.RawURLEncoding.EncodeToString(hash[:])}
		granted, err = s.store.ExchangeMCPCode(r.Context(), a, code, access, refresh)
	case "refresh_token":
		prior := v.Get("refresh_token")
		if !mcpChallengeShape.MatchString(prior) {
			oauthError(w, http.StatusBadRequest, "invalid_grant")
			return
		}
		scope := v.Get("scope")
		if scope != "" {
			var ok bool
			scope, ok = normalizeMCPScope(scope)
			if !ok {
				oauthError(w, http.StatusBadRequest, "invalid_scope")
				return
			}
		}
		granted, err = s.store.RefreshMCPConnection(r.Context(), client, resource, scope, prior, access, refresh)
	default:
		oauthError(w, http.StatusBadRequest, "unsupported_grant_type")
		return
	}
	if errors.Is(err, store.ErrNotFound) {
		oauthError(w, http.StatusBadRequest, "invalid_grant")
		return
	}
	if err != nil {
		oauthError(w, http.StatusInternalServerError, "server_error")
		return
	}
	WriteJSON(w, http.StatusOK, map[string]any{
		"access_token": access, "refresh_token": refresh, "token_type": "Bearer", "expires_in": 900, "scope": granted,
	})
}

func (s *Server) requireMCPGrant(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Cache-Control", "no-store")
		if origin := r.Header.Values("Origin"); len(origin) != 0 &&
			(len(origin) != 1 || canonicalOrigin(origin[0], false) != canonicalOrigin(s.cfg.BaseURL, true)) {
			WriteError(w, http.StatusForbidden, "forbidden", "untrusted origin")
			return
		}
		slug, key := r.PathValue("slug"), r.PathValue("project")
		if !mcpSlugShape.MatchString(slug) || !store.ValidProjectKey(key) {
			http.NotFound(w, r)
			return
		}
		token, _ := bearerTokenFromRequest(r)
		if mcpChallengeShape.MatchString(token) {
			workspace, project, err := s.store.MCPTokenProject(r.Context(), token, s.mcpResource(slug, key), slug, key)
			if err == nil {
				ctx := context.WithValue(r.Context(), mcpProjectKey, mcpProject{WorkspaceID: workspace, ProjectID: project, Slug: slug, Key: key})
				r.Body = http.MaxBytesReader(w, r.Body, 1<<20)
				next.ServeHTTP(w, r.WithContext(ctx))
				return
			}
			if !errors.Is(err, store.ErrNotFound) {
				WriteError(w, http.StatusInternalServerError, "internal", "could not validate connection")
				return
			}
		}
		metadata := s.mcpIssuer() + mcpResourceMetadata + "/mcp/" + slug + "/" + key
		w.Header().Set("WWW-Authenticate", fmt.Sprintf(`Bearer resource_metadata=%q, scope=%q`, metadata, mcpReadScope))
		oauthError(w, http.StatusUnauthorized, "invalid_token")
	})
}

func writeMCPPrivateError(w http.ResponseWriter, err error) {
	if errors.Is(err, store.ErrNotFound) {
		WriteError(w, http.StatusNotFound, "not_found", "connection request is unavailable")
	} else {
		WriteError(w, http.StatusInternalServerError, "internal", "could not process connection")
	}
}

func (s *Server) handleListMCPConnections(w http.ResponseWriter, r *http.Request) {
	if !requireCookieAuthentication(w, r) {
		return
	}
	w.Header().Set("Cache-Control", "no-store")
	user, _ := CurrentUser(r.Context())
	workspace, _ := CurrentWorkspace(r.Context())
	connections, err := s.store.ListMCPConnections(r.Context(), user.ID, workspace.WorkspaceID)
	if err != nil {
		writeMCPPrivateError(w, err)
		return
	}
	type connection struct {
		store.MCPConnection
		ClientName string `json:"client_name"`
	}
	out := make([]connection, 0, len(connections))
	for _, c := range connections {
		out = append(out, connection{c, mcpClientName(c.ClientID)})
	}
	WriteJSON(w, http.StatusOK, map[string]any{"connections": out})
}

func (s *Server) handleDisconnectMCP(w http.ResponseWriter, r *http.Request) {
	if !requireCookieAuthentication(w, r) {
		return
	}
	id, err := uuid.Parse(r.PathValue("id"))
	if err != nil {
		WriteError(w, http.StatusNotFound, "not_found", "connection request is unavailable")
		return
	}
	user, _ := CurrentUser(r.Context())
	workspace, _ := CurrentWorkspace(r.Context())
	if err := s.store.DisconnectMCP(r.Context(), user.ID, workspace.WorkspaceID, id); err != nil {
		writeMCPPrivateError(w, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}
