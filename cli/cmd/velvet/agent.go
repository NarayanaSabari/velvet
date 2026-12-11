package main

import (
	"encoding/json"
	"flag"
	"fmt"
	"net/http"
	"os/exec"
	"regexp"
	"strings"
)

// ghRun runs the GitHub CLI. Tests replace it.
var ghRun = func(args ...string) ([]byte, error) {
	out, err := exec.Command("gh", args...).Output()
	if ee, ok := err.(*exec.ExitError); ok && len(ee.Stderr) > 0 {
		return out, fmt.Errorf("%s", strings.TrimSpace(string(ee.Stderr)))
	}
	return out, err
}

var githubIssueRe = regexp.MustCompile(`^(?:https://github\.com/)?([\w.-]+/[\w.-]+)(?:#|/issues/)([0-9]+)$`)

// importIssue files a GitHub issue as a ticket in this project. It reads the
// issue with the user's own gh login, so Velvet needs no extra GitHub access.
// The GitHub issue is closed only with --close.
func (e env) importIssue(args []string) error {
	ref := ""
	if len(args) > 0 && !strings.HasPrefix(args[0], "-") {
		ref, args = args[0], args[1:]
	}
	fs := flag.NewFlagSet("import", flag.ContinueOnError)
	fs.SetOutput(e.errOut)
	closeIt := fs.Bool("close", false, "close the GitHub issue with a comment naming the new ticket")
	if err := fs.Parse(args); err != nil {
		return fail(exitUsage, "%s", err)
	}
	m := githubIssueRe.FindStringSubmatch(ref)
	if m == nil || fs.NArg() != 0 {
		return fail(exitUsage, "usage: velvet import OWNER/REPO#N [--close] (or a github.com issue URL)")
	}
	repo, number := m[1], m[2]
	raw, err := ghRun("issue", "view", number, "-R", repo, "--json", "title,body,url,state")
	if err != nil {
		return fail(exitNetwork, "could not read %s#%s with gh: %s", repo, number, err)
	}
	var gh struct {
		Title string `json:"title"`
		Body  string `json:"body"`
		URL   string `json:"url"`
		State string `json:"state"`
	}
	if err := json.Unmarshal(raw, &gh); err != nil || strings.TrimSpace(gh.Title) == "" {
		return fail(exitAPI, "gh returned no issue for %s#%s", repo, number)
	}
	desc := strings.TrimSpace(gh.Body)
	if desc != "" {
		desc += "\n\n"
	}
	desc += "Imported from " + gh.URL
	var created issue
	if err := e.api.Do(http.MethodPost, e.scoped("/issues"), nil, map[string]any{"title": gh.Title, "description": desc, "priority": 0}, &created); err != nil {
		return apiError(err)
	}
	fmt.Fprintln(e.out, created.Key)
	if !*closeIt {
		return nil
	}
	if gh.State != "" && !strings.EqualFold(gh.State, "OPEN") {
		fmt.Fprintf(e.errOut, "%s#%s is already %s; left as is.\n", repo, number, strings.ToLower(gh.State))
		return nil
	}
	if _, err := ghRun("issue", "close", number, "-R", repo, "--comment", "Moved to Velvet as "+created.Key+"."); err != nil {
		return fail(exitNetwork, "created %s, but could not close %s#%s: %s", created.Key, repo, number, err)
	}
	fmt.Fprintf(e.errOut, "Closed %s#%s.\n", repo, number)
	return nil
}

type stringList []string

func (s *stringList) String() string     { return strings.Join(*s, ",") }
func (s *stringList) Set(v string) error { *s = append(*s, v); return nil }

// ship records finished work in one call: evidence, a log entry, and a status
// change only when --status is given, because status is the person's decision.
func (e env) ship(args []string) error {
	if len(args) == 0 || !looksLikeKey(args[0]) {
		return fail(exitUsage, "usage: velvet ship KEY [--pr REF]... [--log BODY] [--kind K] [--status S]")
	}
	key := strings.ToUpper(args[0])
	fs := flag.NewFlagSet("ship", flag.ContinueOnError)
	fs.SetOutput(e.errOut)
	var refs stringList
	fs.Var(&refs, "pr", "PR URL, owner/repo#N, or commit sha; repeatable")
	body := fs.String("log", "", "work log entry")
	kind := fs.String("kind", "", "progress, decision, blocker, or note")
	status := fs.String("status", "", "new status, only when the user asked for it")
	if err := fs.Parse(args[1:]); err != nil {
		return fail(exitUsage, "%s", err)
	}
	if fs.NArg() != 0 {
		return fail(exitUsage, "unexpected ship arguments: %s", strings.Join(fs.Args(), " "))
	}
	if len(refs) == 0 && strings.TrimSpace(*body) == "" && *status == "" {
		return fail(exitUsage, "give at least one of --pr, --log, --status")
	}
	if *kind != "" && !kinds[*kind] {
		return fail(exitUsage, "invalid --kind; use progress, decision, blocker, or note")
	}
	if *status != "" && !statuses[*status] {
		return fail(exitUsage, "status must be one of backlog, todo, in_progress, in_review, done, cancelled")
	}
	for _, ref := range refs {
		if err := e.attachRef(key, ref); err != nil {
			return err
		}
	}
	if strings.TrimSpace(*body) != "" {
		payload := map[string]string{"body": *body}
		if *kind != "" {
			payload["kind"] = *kind
		}
		if err := e.api.Do(http.MethodPost, e.scoped("/issues/"+key+"/comments"), nil, payload, nil); err != nil {
			return apiError(err)
		}
		fmt.Fprintf(e.out, "Logged to %s.\n", key)
	}
	if *status != "" {
		return e.status([]string{key, *status})
	}
	return nil
}
