package main

import (
	"encoding/json"
	"net/http"
	"reflect"
	"strings"
	"testing"
)

func TestAttachFallsBackToLogWhenUnsynced(t *testing.T) {
	var calls []string
	e, out := ticketTestEnv(t, func(w http.ResponseWriter, r *http.Request) {
		calls = append(calls, r.Method+" "+r.URL.Path)
		if strings.HasSuffix(r.URL.Path, "/evidence") {
			w.WriteHeader(404)
			w.Write([]byte(`{"error":{"code":"not_found","message":"no synced pull request or commit matches that reference"}}`))
			return
		}
		var body map[string]string
		json.NewDecoder(r.Body).Decode(&body)
		if !strings.Contains(body["body"], "o/r#9") || body["kind"] != "note" {
			t.Errorf("fallback body %v", body)
		}
		w.WriteHeader(201)
	})
	if err := e.attach([]string{"lab-1", "o/r#9"}); err != nil {
		t.Fatal(err)
	}
	want := []string{"POST /api/v1/w/lab/issues/LAB-1/evidence", "POST /api/v1/w/lab/issues/LAB-1/comments"}
	if !reflect.DeepEqual(calls, want) || !strings.Contains(out.String(), "logged on LAB-1") {
		t.Fatalf("calls %v output %s", calls, out)
	}
}

func TestAttachMissingTicketStillFails(t *testing.T) {
	e, _ := ticketTestEnv(t, func(w http.ResponseWriter, r *http.Request) {
		w.WriteHeader(404)
		w.Write([]byte(`{"error":{"code":"not_found","message":"issue not found"}}`))
	})
	if err := e.attach([]string{"LAB-9", "o/r#9"}); err == nil {
		t.Fatal("a missing ticket was reported as success")
	}
}

func TestShipOrdersAttachLogStatus(t *testing.T) {
	var calls []string
	e, _ := ticketTestEnv(t, func(w http.ResponseWriter, r *http.Request) {
		calls = append(calls, r.Method+" "+strings.TrimPrefix(r.URL.Path, "/api/v1/w/lab/issues/LAB-1"))
		w.WriteHeader(201)
	})
	if err := e.ship([]string{"LAB-1", "--pr", "o/r#1", "--pr", "abc1234", "--log", "done it", "--status", "done"}); err != nil {
		t.Fatal(err)
	}
	want := []string{"POST /evidence", "POST /evidence", "POST /comments", "PATCH "}
	if !reflect.DeepEqual(calls, want) {
		t.Fatalf("calls %v", calls)
	}
	calls = nil
	if err := e.ship([]string{"LAB-1", "--log", "only a log"}); err != nil || len(calls) != 1 {
		t.Fatalf("ship without --status changed more than the log: %v %v", calls, err)
	}
	for _, bad := range [][]string{{"LAB-1"}, {"LAB-1", "--status", "shipped"}, {"nope", "--log", "x"}} {
		if err := e.ship(bad); err == nil {
			t.Errorf("ship %v was accepted", bad)
		}
	}
}

func TestImportCreatesTicketAndClosesOnlyWhenAsked(t *testing.T) {
	var ghCalls [][]string
	original := ghRun
	t.Cleanup(func() { ghRun = original })
	ghRun = func(args ...string) ([]byte, error) {
		ghCalls = append(ghCalls, args)
		return []byte(`{"title":"Broken","body":"steps","url":"https://github.com/o/r/issues/5","state":"OPEN"}`), nil
	}
	var created map[string]any
	e, out := ticketTestEnv(t, func(w http.ResponseWriter, r *http.Request) {
		json.NewDecoder(r.Body).Decode(&created)
		w.Write([]byte(`{"key":"LAB-7"}`))
	})
	if err := e.importIssue([]string{"o/r#5"}); err != nil {
		t.Fatal(err)
	}
	if created["title"] != "Broken" || !strings.Contains(created["description"].(string), "Imported from https://github.com/o/r/issues/5") || out.String() != "LAB-7\n" || len(ghCalls) != 1 {
		t.Fatalf("created %v out %q gh %v", created, out, ghCalls)
	}
	if err := e.importIssue([]string{"https://github.com/o/r/issues/5", "--close"}); err != nil {
		t.Fatal(err)
	}
	if last := ghCalls[len(ghCalls)-1]; last[1] != "close" || !strings.Contains(strings.Join(last, " "), "LAB-7") {
		t.Fatalf("close call %v", last)
	}
	if err := e.importIssue([]string{"not-a-ref"}); err == nil {
		t.Error("bad reference accepted")
	}
}

func TestIssuesFiltersPagesAndJSON(t *testing.T) {
	var queries []string
	e, out := ticketTestEnv(t, func(w http.ResponseWriter, r *http.Request) {
		queries = append(queries, r.URL.RawQuery)
		if r.URL.Query().Get("cursor") == "" {
			w.Write([]byte(`{"issues":[{"key":"LAB-1","status":"todo","title":"a"}],"next_cursor":"c2"}`))
			return
		}
		w.Write([]byte(`{"issues":[{"key":"LAB-2","status":"done","title":"b"}],"next_cursor":""}`))
	})
	if err := e.issues([]string{"--search", "pay", "--priority", "2", "--assignee", ticketTestID, "--json"}); err != nil {
		t.Fatal(err)
	}
	if len(queries) != 2 || !strings.Contains(queries[0], "q=pay") || !strings.Contains(queries[0], "priority=2") || !strings.Contains(queries[0], "assignee_id="+ticketTestID) {
		t.Fatalf("queries %v", queries)
	}
	var got struct {
		Issues []issue `json:"issues"`
	}
	if err := json.Unmarshal(out.Bytes(), &got); err != nil || len(got.Issues) != 2 {
		t.Fatalf("json %s err %v", out, err)
	}
	for _, bad := range [][]string{{"--priority", "9"}, {"--sprint", "x"}, {"--mine", "--assignee", "me"}, {"extra"}} {
		if err := e.issues(bad); err == nil {
			t.Errorf("issues %v accepted", bad)
		}
	}
}

func TestIssueJSON(t *testing.T) {
	e, out := ticketTestEnv(t, func(w http.ResponseWriter, r *http.Request) {
		if strings.HasSuffix(r.URL.Path, "/comments") {
			w.Write([]byte(`{"comments":[]}`))
			return
		}
		w.Write([]byte(`{"key":"LAB-1"}`))
	})
	if err := e.issue([]string{"lab-1", "--json"}); err != nil {
		t.Fatal(err)
	}
	var got map[string]json.RawMessage
	if err := json.Unmarshal(out.Bytes(), &got); err != nil || got["issue"] == nil || got["comments"] == nil {
		t.Fatalf("output %s", out)
	}
}
