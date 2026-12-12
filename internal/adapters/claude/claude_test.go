package claude

import (
	"context"
	"math"
	"testing"

	"claudealyzer/internal/adapters"
	"claudealyzer/internal/model"
)

func load(t *testing.T) *model.Session {
	t.Helper()
	a := Adapter{}
	files, err := a.ListSessions("testdata")
	if err != nil || len(files) != 1 {
		t.Fatalf("ListSessions = %v, %v", files, err)
	}
	s, err := a.LoadSession(context.Background(), "testdata", files[0])
	if err != nil {
		t.Fatal(err)
	}
	return s
}

func TestTurnsAndSteps(t *testing.T) {
	s := load(t)
	if s.Title != "Fix failing tests" || s.ProjectKey != "/tmp/demo" || s.GitBranch != "main" {
		t.Errorf("meta = %q %q %q", s.Title, s.ProjectKey, s.GitBranch)
	}
	if len(s.Turns) != 1 {
		t.Fatalf("turns = %d, want 1 (meta prompt hidden)", len(s.Turns))
	}
	tr := s.Turns[0]
	if tr.Prompt != "Run the tests and fix them" || tr.Answer != "Fixed: the test passes now." {
		t.Errorf("prompt/answer = %q / %q", tr.Prompt, tr.Answer)
	}
	if len(tr.Steps) != 3 {
		t.Fatalf("steps = %d, want thinking + bash + agent", len(tr.Steps))
	}
	bash := tr.Steps[1]
	if bash.Kind != model.StepShell || bash.Category != "test" || bash.DurationMs != 150000 || !bash.IsError {
		t.Errorf("bash step = %+v", bash)
	}
	if tr.Steps[2].SubagentID != "abc123" {
		t.Errorf("agent step not linked: %+v", tr.Steps[2])
	}
}

func TestUsageCountedOncePerMessage(t *testing.T) {
	s := load(t)
	own := s.Usage
	own.CostUSD -= s.SubagentUsage.CostUSD
	// msg_1 appears on two lines; its final line (50 output) wins.
	if got := s.Usage.Output - s.SubagentUsage.Output; got != 50+40+20 {
		t.Errorf("own output = %d, want 110", got)
	}
	if s.Usage.Calls != 4 {
		t.Errorf("calls = %d, want 3 main + 1 subagent", s.Usage.Calls)
	}
	if s.Usage.CacheWrite1h != 1000 || s.Usage.CacheWrite5m != 300 {
		t.Errorf("cache writes = %d/%d", s.Usage.CacheWrite1h, s.Usage.CacheWrite5m)
	}
	if s.ReportedCost == nil || *s.ReportedCost != 0.05 {
		t.Errorf("reported = %v", s.ReportedCost)
	}
	if s.PeakContext != 6301 {
		t.Errorf("peak = %d", s.PeakContext)
	}
	// Opus 5.5: in 4, 5m 5, 1h 8, read 0.2, out 20 ($/MTok).
	want := (4*4 + 300*5 + 1000*8 + 17200*0.2 + 110*20) / 1e6
	if math.Abs(own.CostUSD-want) > 1e-9 {
		t.Errorf("own cost = %v, want %v", own.CostUSD, want)
	}
}

func TestSubagent(t *testing.T) {
	s := load(t)
	if len(s.Subagents) != 1 {
		t.Fatalf("subagents = %d", len(s.Subagents))
	}
	a := s.Subagents[0]
	if a.Type != "general-purpose" || a.ParentTurn != 0 || a.Model != "claude-haiku-5-5" || len(a.Turns) != 1 {
		t.Errorf("subagent = %+v", a)
	}
	if s.Turns[0].SubagentUsage.Calls != 1 {
		t.Errorf("subagent usage not rolled into parent turn")
	}
}

func TestQuickTypeSkipsBlobs(t *testing.T) {
	if typ, ok := quickType([]byte(`{"type":"api-request-blob","x":1}`)); !ok || keep[typ] {
		t.Errorf("quickType = %q %v", typ, ok)
	}
	_ = adapters.Cut
}

// Sonnet does the work and asks Opus for advice inside one response. The response's own totals
// leave the advisor out and add up both Sonnet requests.
func TestAdvisor(t *testing.T) {
	a := Adapter{}
	files, err := a.ListSessions("testdata_advisor")
	if err != nil || len(files) != 1 {
		t.Fatalf("ListSessions = %v, %v", files, err)
	}
	s, err := a.LoadSession(context.Background(), "testdata_advisor", files[0])
	if err != nil {
		t.Fatal(err)
	}
	tr := s.Turns[0]
	if tr.Usage.Calls != 3 || tr.AdvisorUsage.Calls != 1 || tr.AdvisorUsage.Input != 21000 || tr.AdvisorUsage.Output != 2000 {
		t.Errorf("turn usage = %+v, advisor %+v", tr.Usage, tr.AdvisorUsage)
	}
	// Opus 5.5: $4 in, $20 out. Sonnet 5.5: $2 in, $4 1h write, $0.1 read, $10 out.
	opus := (21000*4 + 2000*20) / 1e6
	sonnet := (4*2 + 3000*4 + 41000*0.1 + 1040*10) / 1e6
	if got := tr.ByModel["claude-opus-5-5"].CostUSD; math.Abs(got-opus) > 1e-9 {
		t.Errorf("advisor cost = %v, want %v", got, opus)
	}
	if got := tr.ByModel["claude-sonnet-5-5"].CostUSD; math.Abs(got-sonnet) > 1e-9 {
		t.Errorf("main cost = %v, want %v", got, sonnet)
	}
	if tr.Usage.Reasoning != 100 {
		t.Errorf("reasoning = %d, want the response's 100", tr.Usage.Reasoning)
	}
	// The largest single Sonnet request, not both added up and not the advisor's.
	if tr.PeakContext != 23002 {
		t.Errorf("peak = %d, want 23002", tr.PeakContext)
	}
	st := tr.Steps[0]
	if st.Kind != model.StepAdvisor || st.Model != "claude-opus-5-5" || st.DurationMs != 60000 || st.Usage == nil || st.Usage.Output != 2000 || st.Output != encryptedAdvice {
		t.Errorf("advisor step = %+v", st)
	}
	if s.MainModel != "claude-sonnet-5-5" || len(s.Models) != 2 {
		t.Errorf("main model = %s of %v", s.MainModel, s.Models)
	}
	if s.AdvisorUsage.Calls != 1 {
		t.Errorf("session advisor usage = %+v", s.AdvisorUsage)
	}
	// An advisor that never answered: the step stays, without usage.
	if st := s.Turns[1].Steps[0]; st.Kind != model.StepAdvisor || st.Usage != nil || st.Model != "claude-opus-5-5" {
		t.Errorf("unanswered advisor step = %+v", st)
	}
}

func TestAdvisorText(t *testing.T) {
	for raw, want := range map[string]struct {
		text string
		bad  bool
	}{
		`{"type":"advisor_result","text":"Split it."}`:                   {"Split it.", false},
		`{"type":"advisor_redacted_result","encrypted_content":"x"}`:     {encryptedAdvice, false},
		`{"type":"advisor_tool_result_error","error_code":"overloaded"}`: {"The advisor failed: overloaded", true},
	} {
		if text, bad := advisorText([]byte(raw)); text != want.text || bad != want.bad {
			t.Errorf("advisorText(%s) = %q %v", raw, text, bad)
		}
	}
}
