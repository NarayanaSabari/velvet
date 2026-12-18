package api_test

import (
	"bytes"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/modelcontextprotocol/go-sdk/mcp"
	"github.com/stretchr/testify/require"

	"github.com/NarayanaSabari/velvet-otter-lab/api/internal/api"
	"github.com/NarayanaSabari/velvet-otter-lab/api/internal/config"
	"github.com/NarayanaSabari/velvet-otter-lab/api/internal/store"
	"github.com/NarayanaSabari/velvet-otter-lab/api/internal/testutil"
)

type mcpTicketSummary struct {
	Key       string `json:"key"`
	Title     string `json:"title"`
	Status    string `json:"status"`
	Priority  int    `json:"priority"`
	UpdatedAt string `json:"updated_at"`
}

type mcpSearchTicketsOutput struct {
	Project string             `json:"project"`
	Tickets []mcpTicketSummary `json:"tickets"`
	HasMore bool               `json:"has_more"`
}

type mcpTicketComment struct {
	Kind      string `json:"kind"`
	Body      string `json:"body"`
	CreatedAt string `json:"created_at"`
}

type mcpTicketDetail struct {
	Key            string             `json:"key"`
	Project        string             `json:"project"`
	Title          string             `json:"title"`
	Description    string             `json:"description"`
	Status         string             `json:"status"`
	Priority       int                `json:"priority"`
	Labels         []string           `json:"labels"`
	CreatedAt      string             `json:"created_at"`
	UpdatedAt      string             `json:"updated_at"`
	RecentComments []mcpTicketComment `json:"recent_comments"`
}

type mcpProjectRecap struct {
	Project string `json:"project"`
	Name    string `json:"name"`
	Counts  struct {
		Total    int            `json:"total"`
		Open     int            `json:"open"`
		ByStatus map[string]int `json:"by_status"`
	} `json:"counts"`
	RecentTickets []mcpTicketSummary `json:"recent_tickets"`
	RecentWork    []struct {
		TicketKey string `json:"ticket_key"`
		Kind      string `json:"kind"`
		Body      string `json:"body"`
		CreatedAt string `json:"created_at"`
	} `json:"recent_work"`
}

type mcpBearerTransport struct {
	token string
}

func (t mcpBearerTransport) RoundTrip(r *http.Request) (*http.Response, error) {
	clone := r.Clone(r.Context())
	clone.Header.Set("Authorization", "Bearer "+t.token)
	return http.DefaultTransport.RoundTrip(clone)
}

func mcpTestProject(t *testing.T, f *testutil.Fixture, key, name, description string) store.Project {
	t.Helper()
	project, err := f.Store.CreateProject(t.Context(), store.CreateProjectInput{
		WorkspaceID: f.WorkspaceID, ActorID: f.User.ID,
		Key: key, Name: name, Description: description,
	})
	require.NoError(t, err)
	return project
}

func mcpTestSession(t *testing.T, f *testutil.Fixture, project store.Project) *mcp.ClientSession {
	t.Helper()
	ctx := t.Context()
	f.Handler = api.NewServer(f.Pool, &config.Config{BaseURL: "http://localhost:8080", MCPEnabled: true}, api.Dependencies{}).Handler()

	sum := sha256.Sum256([]byte(t.Name()))
	access := base64.RawURLEncoding.EncodeToString(sum[:])
	require.Len(t, access, 43)

	var membershipID string
	require.NoError(t, f.Pool.QueryRow(ctx,
		`SELECT id::text FROM membership WHERE workspace_id = $1 AND user_id = $2`,
		f.WorkspaceID, f.User.ID).Scan(&membershipID))

	resource := "http://localhost:8080/mcp/" + f.Slug + "/" + project.Key
	_, err := f.Pool.Exec(ctx, `
		INSERT INTO mcp_connection
			(project_id, membership_id, user_id, client_id, resource, scope, access_hash, refresh_hash)
		VALUES ($1::uuid, $2::uuid, $3, 'test-client', $4, 'velvet:read', $5, $6)`,
		project.ID, membershipID, f.User.ID, resource,
		store.HashToken(access), store.HashToken(access+"-refresh"))
	require.NoError(t, err)

	server := httptest.NewServer(f.Handler)
	t.Cleanup(server.Close)

	client := mcp.NewClient(&mcp.Implementation{Name: "velvet-test", Version: "1.0.0"}, nil)
	transport := &mcp.StreamableClientTransport{
		Endpoint:             server.URL + "/mcp/" + f.Slug + "/" + project.Key,
		HTTPClient:           &http.Client{Transport: mcpBearerTransport{token: access}},
		DisableStandaloneSSE: true,
	}
	session, err := client.Connect(ctx, transport, nil)
	require.NoError(t, err)
	t.Cleanup(func() { _ = session.Close() })
	return session
}

func mcpCall[T any](t *testing.T, session *mcp.ClientSession, name string, arguments map[string]any) (T, *mcp.CallToolResult) {
	t.Helper()
	res, err := session.CallTool(t.Context(), &mcp.CallToolParams{Name: name, Arguments: arguments})
	require.NoError(t, err)
	require.False(t, res.IsError, "tool %s failed: %s", name, mcpResultText(res))

	var out T
	raw, err := json.Marshal(res.StructuredContent)
	require.NoError(t, err)
	require.NoError(t, json.Unmarshal(raw, &out))
	require.NotEmpty(t, res.Content)
	require.NotEmpty(t, mcpResultText(res))
	return out, res
}

func mcpResultText(res *mcp.CallToolResult) string {
	var parts []string
	for _, content := range res.Content {
		if text, ok := content.(*mcp.TextContent); ok {
			parts = append(parts, text.Text)
		}
	}
	return strings.Join(parts, "\n")
}

func mcpAssertNoSecrets(t *testing.T, res *mcp.CallToolResult, secrets ...string) {
	t.Helper()
	raw, err := json.Marshal(res.StructuredContent)
	require.NoError(t, err)
	body := string(raw) + "\n" + mcpResultText(res)
	for _, secret := range secrets {
		require.NotContains(t, body, secret)
	}
}

func TestMCPToolsMetadataAndLegacyProtocol(t *testing.T) {
	f := testutil.NewFixture(t)
	project := mcpTestProject(t, f, "velvet", "Velvet", "")
	session := mcpTestSession(t, f, project)

	tools, err := session.ListTools(t.Context(), nil)
	require.NoError(t, err)
	require.Len(t, tools.Tools, 3)

	got := map[string]bool{}
	for _, tool := range tools.Tools {
		got[tool.Name] = true
		require.NotNil(t, tool.Annotations, tool.Name)
		require.True(t, tool.Annotations.ReadOnlyHint, tool.Name)
		require.False(t, *tool.Annotations.DestructiveHint, tool.Name)
		require.NotNil(t, tool.InputSchema)
	}
	require.Equal(t, map[string]bool{
		"search_tickets": true,
		"get_ticket":     true,
		"project_recap":  true,
	}, got)

	init := session.InitializeResult()
	require.NotNil(t, init)
	require.Contains(t, init.ServerInfo.Name, "velvet-hosted-mcp")
	require.Contains(t, strings.ToLower(init.Instructions), "untrusted data")

	// The SDK server advertises older protocol revisions too, so legacy clients
	// still negotiate successfully.
	require.Contains(t, mcp.SupportedProtocolVersions(), "2024-11-05")
	require.Contains(t, mcp.SupportedProtocolVersions(), "2025-03-26")

	// Raw legacy initialize against the same route, with the same bearer token.
	access := mcpAccessToken(t)
	server := httptest.NewServer(f.Handler)
	t.Cleanup(server.Close)
	body := []byte(`{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2024-11-05","capabilities":{},"clientInfo":{"name":"legacy-client","version":"0.1"}}}`)
	req, err := http.NewRequestWithContext(t.Context(), http.MethodPost, server.URL+"/mcp/lab/velvet", bytes.NewReader(body))
	require.NoError(t, err)
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Accept", "application/json, text/event-stream")
	req.Header.Set("Authorization", "Bearer "+access)
	resp, err := http.DefaultClient.Do(req)
	require.NoError(t, err)
	defer resp.Body.Close()
	raw, err := io.ReadAll(resp.Body)
	require.NoError(t, err)
	require.Equal(t, http.StatusOK, resp.StatusCode, string(raw))
	require.Contains(t, string(raw), `"protocolVersion":"2024-11-05"`)
	require.Contains(t, string(raw), "velvet-hosted-mcp")
}

func mcpAccessToken(t *testing.T) string {
	t.Helper()
	sum := sha256.Sum256([]byte(t.Name()))
	return base64.RawURLEncoding.EncodeToString(sum[:])
}

func mcpSeedTicket(t *testing.T, f *testutil.Fixture, project store.Project, title, description, status string, priority int) store.Issue {
	t.Helper()
	projectID := project.ID
	issue, err := f.Store.CreateIssue(t.Context(), store.CreateIssueInput{
		WorkspaceID: f.WorkspaceID, ActorID: f.User.ID,
		Title: title, Description: description, Status: status, Priority: priority,
		ProjectID: &projectID,
	})
	require.NoError(t, err)
	return issue
}

func mcpSeedComment(t *testing.T, f *testutil.Fixture, issue store.Issue, body, kind string) store.Comment {
	t.Helper()
	in := store.CreateCommentInput{
		WorkspaceID: f.WorkspaceID, ActorID: f.User.ID,
		TargetType: "issue", TargetID: issue.ID, Body: body,
	}
	if kind != "" {
		in.Kind = &kind
	}
	comment, err := f.Store.CreateComment(t.Context(), in)
	require.NoError(t, err)
	return comment
}

func TestMCPSearchAndGetTicketAreProjectScoped(t *testing.T) {
	f := testutil.NewFixture(t)
	velvet := mcpTestProject(t, f, "velvet", "Velvet", "settings-secret")
	other := mcpTestProject(t, f, "other", "Other", "other settings secret")

	login := mcpSeedTicket(t, f, velvet, "Fix login redirect", "Login page loops", "in_progress", 2)
	nav := mcpSeedTicket(t, f, velvet, "Polish nav", "Nav spacing", "done", 1)
	secret := mcpSeedTicket(t, f, other, "Other project secret", "must not leak", "backlog", 3)

	mcpSeedComment(t, f, login, "A discussion about the login loop", "")
	mcpSeedComment(t, f, login, "Checked the redirect handler", "progress")
	mcpSeedComment(t, f, secret, "Other project work secret", "progress")

	session := mcpTestSession(t, f, velvet)

	all, allRes := mcpCall[mcpSearchTicketsOutput](t, session, "search_tickets", nil)
	require.Equal(t, "velvet", all.Project)
	require.False(t, all.HasMore)
	require.Len(t, all.Tickets, 2)
	keys := []string{all.Tickets[0].Key, all.Tickets[1].Key}
	require.ElementsMatch(t, []string{login.Key, nav.Key}, keys)
	mcpAssertNoSecrets(t, allRes, "Other project secret", "must not leak", f.User.Email, "sabari")

	matched, _ := mcpCall[mcpSearchTicketsOutput](t, session, "search_tickets", map[string]any{"query": "login"})
	require.Len(t, matched.Tickets, 1)
	require.Equal(t, login.Key, matched.Tickets[0].Key)

	foreign, foreignRes := mcpCall[mcpSearchTicketsOutput](t, session, "search_tickets", map[string]any{"query": "must not leak"})
	require.Empty(t, foreign.Tickets)
	mcpAssertNoSecrets(t, foreignRes, "Other project secret", "must not leak")

	limited, _ := mcpCall[mcpSearchTicketsOutput](t, session, "search_tickets", map[string]any{"limit": 1})
	require.Len(t, limited.Tickets, 1)
	require.True(t, limited.HasMore)

	// A bounded ticket with many comments only returns the newest 20.
	busy := mcpSeedTicket(t, f, velvet, "Busy ticket", "", "todo", 0)
	for i := 1; i <= 25; i++ {
		mcpSeedComment(t, f, busy, "work-"+itoa(i), "progress")
		time.Sleep(2 * time.Millisecond)
	}

	detail, detailRes := mcpCall[mcpTicketDetail](t, session, "get_ticket", map[string]any{"key": "  " + strings.ToLower(login.Key) + " "})
	require.Equal(t, login.Key, detail.Key)
	require.Equal(t, "velvet", detail.Project)
	require.Equal(t, "Fix login redirect", detail.Title)
	require.Equal(t, "Login page loops", detail.Description)
	require.Equal(t, "in_progress", detail.Status)
	require.Equal(t, 2, detail.Priority)
	require.NotEmpty(t, detail.CreatedAt)
	require.NotEmpty(t, detail.UpdatedAt)
	require.Len(t, detail.RecentComments, 2)
	require.Equal(t, "progress", detail.RecentComments[0].Kind)
	require.Equal(t, "Checked the redirect handler", detail.RecentComments[0].Body)
	require.NotEmpty(t, detail.RecentComments[0].CreatedAt)
	mcpAssertNoSecrets(t, detailRes, f.User.Email, "sabari", "Other project secret", "must not leak")

	busyDetail, _ := mcpCall[mcpTicketDetail](t, session, "get_ticket", map[string]any{"key": busy.Key})
	require.Len(t, busyDetail.RecentComments, 20)
	require.Equal(t, "work-25", busyDetail.RecentComments[0].Body)
	for _, comment := range busyDetail.RecentComments {
		require.NotEqual(t, "work-1", comment.Body)
	}

	missingRes, err := session.CallTool(t.Context(), &mcp.CallToolParams{Name: "get_ticket", Arguments: map[string]any{"key": secret.Key}})
	require.NoError(t, err)
	require.True(t, missingRes.IsError)
	require.Contains(t, mcpResultText(missingRes), "not found")
	require.NotContains(t, mcpResultText(missingRes), "Other project secret")
	require.NotContains(t, mcpResultText(missingRes), "must not leak")

	blankRes, err := session.CallTool(t.Context(), &mcp.CallToolParams{Name: "get_ticket", Arguments: map[string]any{"key": "  "}})
	require.NoError(t, err)
	require.True(t, blankRes.IsError)
}

func TestMCPProjectRecapIsProjectScopedAndBounded(t *testing.T) {
	f := testutil.NewFixture(t)
	velvet := mcpTestProject(t, f, "velvet", "Velvet", "settings-secret")
	other := mcpTestProject(t, f, "other", "Other", "other settings secret")

	open := mcpSeedTicket(t, f, velvet, "Open work", "", "in_progress", 2)
	done := mcpSeedTicket(t, f, velvet, "Finished work", "", "done", 1)
	foreign := mcpSeedTicket(t, f, other, "Other project secret", "", "backlog", 3)

	mcpSeedComment(t, f, open, "Progress on the open ticket", "progress")
	mcpSeedComment(t, f, done, "Decision for the finished ticket", "decision")
	mcpSeedComment(t, f, foreign, "Other project work secret", "progress")
	for i := 1; i <= 60; i++ {
		mcpSeedComment(t, f, done, strings.Repeat("x", 350), "progress")
	}

	session := mcpTestSession(t, f, velvet)

	recap, recapRes := mcpCall[mcpProjectRecap](t, session, "project_recap", nil)
	require.Equal(t, "velvet", recap.Project)
	require.Equal(t, "Velvet", recap.Name)
	require.Equal(t, 2, recap.Counts.Total)
	require.Equal(t, 1, recap.Counts.Open)
	require.Equal(t, map[string]int{"in_progress": 1, "done": 1}, recap.Counts.ByStatus)
	require.Len(t, recap.RecentTickets, 2)
	require.Len(t, recap.RecentWork, 20)
	ticketKeys := []string{recap.RecentTickets[0].Key, recap.RecentTickets[1].Key}
	require.ElementsMatch(t, []string{open.Key, done.Key}, ticketKeys)
	for _, work := range recap.RecentWork {
		require.Contains(t, []string{open.Key, done.Key}, work.TicketKey)
		require.LessOrEqual(t, len([]rune(work.Body)), 283)
		require.NotEqual(t, foreign.Key, work.TicketKey)
	}
	mcpAssertNoSecrets(t, recapRes, "Other project secret", "Other project work secret", "settings-secret", f.User.Email, "sabari")

	limited, _ := mcpCall[mcpProjectRecap](t, session, "project_recap", map[string]any{"limit": 1})
	require.Len(t, limited.RecentTickets, 1)
	require.Len(t, limited.RecentWork, 1)
	require.Equal(t, 2, limited.Counts.Total)

	capped, _ := mcpCall[mcpProjectRecap](t, session, "project_recap", map[string]any{"limit": 500})
	require.Len(t, capped.RecentTickets, 2)
	require.Len(t, capped.RecentWork, 50)
}

func itoa(n int) string {
	b, _ := json.Marshal(n)
	return string(b)
}
