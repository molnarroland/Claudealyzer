package adapters

import (
	"sort"
	"time"

	"claudealyzer/internal/model"
)

// Finalize fills the session summary from turns, calls and subagents.
func Finalize(s *model.Session) {
	var own, sub, advisor model.Usage
	models := map[string]int64{}
	byModel := map[string]model.Usage{}
	daily := map[string]float64{}
	days := map[string]model.DayStat{}
	hourly := map[int64]float64{}
	addCalls := func(calls []model.Call) {
		for _, c := range calls {
			if c.Role == model.RoleAdvisor {
				advisor.Add(c.Usage)
			}
			if c.Model != "" && c.Model != "<synthetic>" {
				// The main model is the one that did the work: an advisor is listed, but never wins.
				weight := c.Usage.Total()
				if c.Role == model.RoleAdvisor {
					weight = 0
				}
				models[c.Model] += weight
				u := byModel[c.Model]
				u.Add(c.Usage)
				byModel[c.Model] = u
			}
			if c.Time > 0 {
				d := time.UnixMilli(c.Time).Local().Format("2006-01-02")
				daily[d] += c.Usage.CostUSD
				ds := days[d]
				ds.Usage.Add(c.Usage)
				days[d] = ds
				hourly[time.UnixMilli(c.Time).Truncate(time.Hour).Unix()] += c.Usage.CostUSD
			}
		}
	}
	for _, c := range s.Calls {
		own.Add(c.Usage)
	}
	addCalls(s.Calls)
	for i := range s.Subagents {
		a := &s.Subagents[i]
		a.Usage = model.Usage{}
		for _, c := range a.Calls {
			a.Usage.Add(c.Usage)
			if c.Role != model.RoleAdvisor && c.Usage.Context() > a.PeakContext {
				a.PeakContext = c.Usage.Context()
			}
		}
		for i := len(a.Calls) - 1; i >= 0 && a.Model == ""; i-- {
			if a.Calls[i].Role != model.RoleAdvisor {
				a.Model = a.Calls[i].Model
			}
		}
		a.TurnCount = len(a.Turns)
		sub.Add(a.Usage)
		addCalls(a.Calls)
		if a.ParentTurn >= 0 && a.ParentTurn < len(s.Turns) {
			s.Turns[a.ParentTurn].SubagentUsage.Add(a.Usage)
		}
	}
	total := own
	total.Add(sub)
	s.Usage = total
	s.SubagentUsage = sub
	s.AdvisorUsage = advisor
	s.SubagentCount = len(s.Subagents)
	s.TurnCount = len(s.Turns)
	for _, t := range s.Turns {
		if t.StartedAt > 0 && t.Prompt != "" && t.Prompt != "(session start)" {
			d := time.UnixMilli(t.StartedAt).Local().Format("2006-01-02")
			ds := days[d]
			ds.Prompts++
			days[d] = ds
		}
	}
	s.Daily = daily
	s.Hourly = hourly
	s.EditedFiles = editedFiles(s)
	s.Days = days
	s.ByModel = byModel
	s.Models = s.Models[:0]
	type mt struct {
		m string
		t int64
	}
	var ms []mt
	for m, t := range models {
		ms = append(ms, mt{m, t})
	}
	sort.Slice(ms, func(i, j int) bool {
		if ms[i].t != ms[j].t {
			return ms[i].t > ms[j].t
		}
		return ms[i].m < ms[j].m
	})
	for _, x := range ms {
		s.Models = append(s.Models, x.m)
	}
	if len(ms) > 0 {
		s.MainModel = ms[0].m
	}
	s.PeakContext = 0
	for _, t := range s.Turns {
		if t.PeakContext > s.PeakContext {
			s.PeakContext = t.PeakContext
		}
		if s.StartedAt == 0 || (t.StartedAt > 0 && t.StartedAt < s.StartedAt) {
			s.StartedAt = t.StartedAt
		}
		if e := t.StartedAt + t.DurationMs; e > s.EndedAt {
			s.EndedAt = e
		}
	}
	for _, c := range s.Calls {
		if c.Time > s.EndedAt {
			s.EndedAt = c.Time
		}
	}
	if total.Calls == 0 {
		s.NoUsageData = true
	}
	if s.Title == "" {
		for _, t := range s.Turns {
			if t.Prompt != "" && t.Prompt != "(session start)" {
				s.Title = OneLine(t.Prompt, 80)
				break
			}
		}
	}
	if s.Title == "" {
		s.Title = "Untitled session"
	}
}

// ToSummary strips the heavy parts.
func ToSummary(s *model.Session) model.SessionSummary { return s.SessionSummary }

const maxEditedFiles = 40

// editedFiles counts edit steps per file over the session and its subagents, keeping the most edited.
func editedFiles(s *model.Session) map[string]int {
	n := map[string]int{}
	count := func(turns []model.Turn) {
		for _, t := range turns {
			for _, st := range t.Steps {
				if st.Kind == model.StepEdit {
					for _, f := range st.Files {
						n[f]++
					}
				}
			}
		}
	}
	count(s.Turns)
	for _, a := range s.Subagents {
		count(a.Turns)
	}
	if len(n) <= maxEditedFiles {
		return n
	}
	type fc struct {
		f string
		c int
	}
	all := make([]fc, 0, len(n))
	for f, c := range n {
		all = append(all, fc{f, c})
	}
	sort.Slice(all, func(i, j int) bool {
		if all[i].c != all[j].c {
			return all[i].c > all[j].c
		}
		return all[i].f < all[j].f
	})
	out := make(map[string]int, maxEditedFiles)
	for _, x := range all[:maxEditedFiles] {
		out[x.f] = x.c
	}
	return out
}
