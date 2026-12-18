package api_test

import (
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"testing"

	"github.com/NarayanaSabari/velvet-otter-lab/api/internal/api"
	"github.com/NarayanaSabari/velvet-otter-lab/api/internal/config"
	"github.com/NarayanaSabari/velvet-otter-lab/api/internal/store"
	"github.com/NarayanaSabari/velvet-otter-lab/api/internal/testutil"
	"github.com/stretchr/testify/require"
)

func TestMCPOAuthScopesRefreshAndDisconnect(t *testing.T) {
	const base = "http://localhost:8080"
	const target = "/mcp/lab/sprints"
	const client = "https://chatgpt.com/oauth/codex/client.json"
	const redirect = "http://127.0.0.1:54234/callback"
	const verifier = "oauth-protocol-test-verifier-must-be-forty-three-characters-for-s256"
	f := testutil.NewFixture(t)
	require.Equal(t, http.StatusNotFound, f.Do(http.MethodGet, target, nil).Code, "opt-in flag must be off by default")
	f.Handler = api.NewServer(f.Pool, &config.Config{BaseURL: base, MCPEnabled: true}, api.Dependencies{}).Handler()
	project := f.SprintProject()
	issue, err := f.Store.CreateIssue(t.Context(), store.CreateIssueInput{WorkspaceID: f.WorkspaceID, ActorID: f.User.ID, ProjectID: &project, Title: "MCP synthetic billing ticket"})
	require.NoError(t, err)
	other, err := f.Store.CreateProject(t.Context(), store.CreateProjectInput{WorkspaceID: f.WorkspaceID, ActorID: f.User.ID, Key: "other", Name: "Other"})
	require.NoError(t, err)
	_, err = f.Store.CreateIssue(t.Context(), store.CreateIssueInput{WorkspaceID: f.WorkspaceID, ActorID: f.User.ID, ProjectID: &other.ID, Title: "MCP private out-of-project ticket"})
	require.NoError(t, err)

	call := func(method, path, token, contentType, body string) *httptest.ResponseRecorder {
		t.Helper()
		r := httptest.NewRequest(method, path, strings.NewReader(body))
		if contentType != "" {
			r.Header.Set("Content-Type", contentType)
		}
		r.Header.Set("Accept", "application/json, text/event-stream")
		if token != "" {
			r.Header.Set("Authorization", "Bearer "+token)
		}
		w := httptest.NewRecorder()
		f.Handler.ServeHTTP(w, r)
		return w
	}
	probe := call(http.MethodPost, target, "", "application/json", "{}")
	require.Equal(t, http.StatusUnauthorized, probe.Code)
	meta := "/.well-known/oauth-protected-resource" + target
	require.Contains(t, probe.Header().Get("WWW-Authenticate"), base+meta)
	require.Contains(t, call(http.MethodGet, meta, "", "", "").Body.String(), base+target)
	require.Contains(t, call(http.MethodGet, "/.well-known/oauth-authorization-server", "", "", "").Body.String(), `"S256"`)

	digest := sha256.Sum256([]byte(verifier))
	params := url.Values{
		"client_id": {client}, "redirect_uri": {redirect}, "resource": {base + target},
		"scope": {"velvet:read offline_access"}, "response_type": {"code"}, "state": {"fake-client-state"},
		"code_challenge_method": {"S256"}, "code_challenge": {base64.RawURLEncoding.EncodeToString(digest[:])},
	}
	start := func() *httptest.ResponseRecorder {
		return call(http.MethodGet, "/oauth/authorize?"+params.Encode(), "", "", "")
	}
	params.Set("redirect_uri", "http://localhost:54234/callback?evil=yes")
	require.Equal(t, http.StatusBadRequest, start().Code)
	params.Set("redirect_uri", redirect)
	params.Set("code_challenge_method", "plain")
	require.Equal(t, http.StatusBadRequest, start().Code)
	params.Set("code_challenge_method", "S256")
	begun := start()
	require.Equal(t, http.StatusSeeOther, begun.Code, begun.Body.String())
	approvalPage, err := url.Parse(begun.Header().Get("Location"))
	require.NoError(t, err)
	require.True(t, store.ValidLoginReturnTo(approvalPage.String()))
	approval := "/api/v1/mcp/approvals/" + approvalPage.Query().Get("request")
	require.Equal(t, http.StatusUnauthorized, call(http.MethodGet, approval, "", "", "").Code)
	require.Equal(t, http.StatusForbidden, f.DoAsAgent(http.MethodPost, approval, f.AgentToken("negative control"), map[string]bool{"allow": true}).Code)
	require.Contains(t, f.Do(http.MethodGet, approval, nil).Body.String(), `"client_name":"Codex"`)
	// A real cookie alone must not allow cross-site browser approval.
	csrf := httptest.NewRequest(http.MethodPost, approval, strings.NewReader(`{"allow":true}`))
	csrf.Header.Set("Origin", "https://outside.example")
	csrf.Header.Set("Content-Type", "application/json")
	csrf.AddCookie(&http.Cookie{Name: "ticket_session", Value: f.Token})
	blocked := httptest.NewRecorder()
	f.Handler.ServeHTTP(blocked, csrf)
	require.Equal(t, http.StatusForbidden, blocked.Code)
	decision := f.Do(http.MethodPost, approval, map[string]bool{"allow": true})
	require.Equal(t, http.StatusOK, decision.Code, decision.Body.String())
	require.Equal(t, http.StatusNotFound, f.Do(http.MethodPost, approval, map[string]bool{"allow": true}).Code)
	var handoff map[string]string
	f.DecodeInto(decision, &handoff)
	callback, err := url.Parse(handoff["redirect_url"])
	require.NoError(t, err)
	require.Equal(t, base, callback.Query().Get("iss"))
	require.Equal(t, "fake-client-state", callback.Query().Get("state"))
	grant := url.Values{
		"grant_type": {"authorization_code"}, "client_id": {client}, "redirect_uri": {redirect},
		"resource": {base + target}, "code": {callback.Query().Get("code")}, "code_verifier": {verifier},
	}
	tokenRequest := func(v url.Values) *httptest.ResponseRecorder {
		return call(http.MethodPost, "/oauth/token", "", "application/x-www-form-urlencoded", v.Encode())
	}
	grant.Set("code_verifier", strings.Repeat("z", 43))
	require.Equal(t, http.StatusBadRequest, tokenRequest(grant).Code)
	grant.Set("code_verifier", verifier)
	grant.Set("resource", base+"/mcp/lab/other")
	require.Equal(t, http.StatusBadRequest, tokenRequest(grant).Code)
	grant.Set("resource", base+target)
	issued := tokenRequest(grant)
	require.Equal(t, http.StatusOK, issued.Code, issued.Body.String())
	require.Equal(t, http.StatusBadRequest, tokenRequest(grant).Code, "code must be single-use")
	var tokens struct {
		Access  string `json:"access_token"`
		Refresh string `json:"refresh_token"`
	}
	f.DecodeInto(issued, &tokens)
	require.NotEmpty(t, tokens.Access)
	require.NotEmpty(t, tokens.Refresh)

	// Exercise real modern wire transport, in addition to the SDK client test.
	callTool := func(path, access string) *httptest.ResponseRecorder {
		t.Helper()
		const body = `{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"search_tickets","arguments":{"query":"MCP"},"_meta":{"io.modelcontextprotocol/protocolVersion":"2026-07-28","io.modelcontextprotocol/clientInfo":{"name":"test","version":"1"},"io.modelcontextprotocol/clientCapabilities":{}}}}`
		r := httptest.NewRequest(http.MethodPost, path, strings.NewReader(body))
		r.Header.Set("Accept", "application/json, text/event-stream")
		r.Header.Set("Content-Type", "application/json")
		r.Header.Set("Authorization", "Bearer "+access)
		r.Header.Set("MCP-Protocol-Version", "2026-07-28")
		r.Header.Set("Mcp-Method", "tools/call")
		r.Header.Set("Mcp-Name", "search_tickets")
		w := httptest.NewRecorder()
		f.Handler.ServeHTTP(w, r)
		return w
	}
	result := callTool(target, tokens.Access)
	require.Equal(t, http.StatusOK, result.Code, result.Body.String())
	require.Contains(t, result.Body.String(), issue.Key)
	require.Contains(t, result.Body.String(), issue.Title)
	require.NotContains(t, result.Body.String(), "MCP private out-of-project ticket")
	require.Equal(t, http.StatusUnauthorized, callTool("/mcp/lab/other", tokens.Access).Code)
	require.Equal(t, http.StatusUnauthorized, callTool("/mcp/foreign-projects/sprints", tokens.Access).Code)
	require.Equal(t, http.StatusUnauthorized, callTool(target, tokens.Refresh).Code)

	refresh := url.Values{"grant_type": {"refresh_token"}, "client_id": {client}, "resource": {base + target}, "refresh_token": {tokens.Refresh}}
	rotated := tokenRequest(refresh)
	require.Equal(t, http.StatusOK, rotated.Code, rotated.Body.String())
	replayedRefresh := refresh.Get("refresh_token")
	require.Equal(t, http.StatusUnauthorized, callTool(target, tokens.Access).Code)
	require.NoError(t, json.Unmarshal(rotated.Body.Bytes(), &tokens))
	require.Equal(t, http.StatusOK, callTool(target, tokens.Access).Code)
	connections := f.Do(http.MethodGet, "/api/v1/w/lab/mcp/connections", nil)
	require.Equal(t, http.StatusOK, connections.Code, connections.Body.String())
	var connectionJSON struct {
		Connections []map[string]string `json:"connections"`
	}
	f.DecodeInto(connections, &connectionJSON)
	require.Len(t, connectionJSON.Connections, 1)
	require.Equal(t, "Codex", connectionJSON.Connections[0]["client_name"])
	require.NotContains(t, connections.Body.String(), tokens.Refresh)
	refresh.Set("refresh_token", replayedRefresh)
	require.Equal(t, http.StatusBadRequest, tokenRequest(refresh).Code)
	require.Equal(t, http.StatusUnauthorized, callTool(target, tokens.Access).Code, "refresh replay must revoke the grant")

	// Issue a new grant so explicit disconnect is tested apart from replay revocation.
	begun = start()
	require.Equal(t, http.StatusSeeOther, begun.Code)
	approvalPage, err = url.Parse(begun.Header().Get("Location"))
	require.NoError(t, err)
	decision = f.Do(http.MethodPost, "/api/v1/mcp/approvals/"+approvalPage.Query().Get("request"), map[string]bool{"allow": true})
	require.Equal(t, http.StatusOK, decision.Code)
	f.DecodeInto(decision, &handoff)
	callback, err = url.Parse(handoff["redirect_url"])
	require.NoError(t, err)
	grant.Set("code", callback.Query().Get("code"))
	issued = tokenRequest(grant)
	require.Equal(t, http.StatusOK, issued.Code)
	f.DecodeInto(issued, &tokens)
	f.DecodeInto(f.Do(http.MethodGet, "/api/v1/w/lab/mcp/connections", nil), &connectionJSON)
	require.Len(t, connectionJSON.Connections, 1)
	disconnect := f.Do(http.MethodDelete, "/api/v1/w/lab/mcp/connections/"+connectionJSON.Connections[0]["id"], nil)
	require.Equal(t, http.StatusNoContent, disconnect.Code, disconnect.Body.String())
	require.Equal(t, http.StatusUnauthorized, callTool(target, tokens.Access).Code)
	refresh.Set("refresh_token", tokens.Refresh)
	require.Equal(t, http.StatusBadRequest, tokenRequest(refresh).Code)
}
