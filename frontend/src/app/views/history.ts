import { ChangeDetectionStrategy, Component, ElementRef, computed, effect, inject, signal, untracked, viewChild } from '@angular/core';
import { NgIcon } from '@ng-icons/core';
import { SnCommandBarImports, SnInspectorImports, SnResizable, SnStatusPage } from '@spartan-native/desktop-ui';
import { SnDialogActionsImports } from '@spartan-native/helm';
import { HlmBadgeImports } from '@spartan-ng/helm/badge';
import { HlmButtonImports } from '@spartan-ng/helm/button';
import { HlmCollapsibleImports } from '@spartan-ng/helm/collapsible';
import { HlmSheetImports } from '@spartan-ng/helm/sheet';
import { HlmSkeletonImports } from '@spartan-ng/helm/skeleton';
import { HlmTableImports } from '@spartan-ng/helm/table';
import { ExportService, HistoryService, core, m } from '../lib/api';
import { AGENTS, AGENT_PRODUCT, ctx, errText, fmtD, fmtT, fmtUSD, pct, shortModel, total } from '../lib/format';
import { PageImports } from '../lib/page';
import { AppState, addUsage } from '../lib/state';
import { AgentTag, FindingsList, Segmented, SessionMeta, TONE, TokenBreakdown } from './shared';

const KIND_LABEL: Record<string, string> = {
  thinking: 'thinking', text: 'note', shell: 'shell', read: 'read', edit: 'edit', search: 'search', agent: 'agent', advisor: 'advisor', tool: 'tool', system: 'system',
};

// ---------- chat ----------

@Component({
  selector: 'cz-chat',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [NgIcon, SnStatusPage, HlmButtonImports, HlmBadgeImports, HlmCollapsibleImports, HlmSkeletonImports],
  host: { class: 'flex min-h-0 min-w-0 flex-col' },
  template: `
    @if (state.subagentId()) {
      <div class="flex min-w-0 shrink-0 items-center gap-2 border-b px-4 py-1.5 text-[12.5px]">
        <button hlmBtn variant="ghost" size="xs" (click)="state.openSubagent(null)"><ng-icon name="lucideArrowLeft" /> Back to the session</button>
        <b class="truncate font-medium">{{ state.subagent()?.description }}</b>
        <span hlmBadge variant="secondary">{{ state.subagent()?.type }}</span>
        <span class="ml-auto shrink-0 text-muted-foreground">started in turn {{ (parentTurn() ?? 0) + 1 }}</span>
      </div>
    }
    <div #body class="grid min-h-0 flex-1 auto-rows-max content-start gap-6 overflow-auto px-5 pt-4 pb-16 scroll-thin">
      @if (state.loading()) {
        @for (i of [1, 2, 3]; track i) {
          <div class="grid gap-2"><hlm-skeleton class="ml-auto h-10 w-2/3" /><hlm-skeleton class="h-8 w-full" /><hlm-skeleton class="h-14 w-5/6" /></div>
        }
      } @else if (state.error()) {
        <sn-status-page icon="lucideTriangleAlert" title="This session could not be read" [description]="state.error()!" />
      } @else {
        @for (t of state.turns(); track $index; let i = $index) {
          <div class="-m-2 grid cursor-pointer gap-2 rounded-lg border border-transparent p-2 hover:bg-muted/40" [id]="'turn-' + i"
            [class.!border-border]="state.turn() === i" [class.bg-muted/50]="state.turn() === i" (click)="selectTurn(i)">
            @if (t.prompt) {
              <div class="selectable max-w-[78%] justify-self-end whitespace-pre-wrap rounded-[14px_14px_4px_14px] bg-primary px-3 py-2 text-[13.5px] text-primary-foreground">{{ clip(t.prompt) }}</div>
            }
            <div hlmCollapsible [expanded]="open().has(i)" class="overflow-hidden rounded-lg border bg-card" (click)="$event.stopPropagation()">
              <button hlmCollapsibleTrigger class="flex w-full cursor-pointer items-center gap-2 px-3 py-2 text-left text-[12.5px] text-muted-foreground" (click)="toggle(i)">
                <span class="inline-block transition-transform" [class.rotate-90]="open().has(i)">›</span>
                <b class="font-medium text-foreground">Worked for {{ fmtD(t.durationMs) || '—' }}</b>
                · {{ (t.steps ?? []).length }} steps{{ agentsIn(t) ? ' · ' + agentsIn(t) + ' subagents' : '' }}
                @if (modelsOf(t); as run) {
                  @if (run.main.length > 1 || run.advisor.length) {
                    <span class="flex min-w-0 items-center gap-1" [title]="run.title">
                      @for (x of run.main; track x) { @if (!$first) { <span aria-hidden="true">→</span> } <span hlmBadge variant="outline">{{ shortModel(x) }}</span> }
                      @for (x of run.advisor; track x.model) {
                        <span hlmBadge variant="outline" class="advisor-tag"><ng-icon name="lucideLightbulb" /> {{ shortModel(x.model) }}{{ x.calls > 1 ? ' ×' + x.calls : '' }}</span>
                      }
                    </span>
                  }
                }
                <span class="ml-auto flex shrink-0 items-center gap-2 tabular">
                  @if (t.compacted) { <span hlmBadge variant="outline">compacted</span> }
                  <span>peak ctx {{ fmtT(t.peakContext) }}</span>
                  <span hlmBadge variant="secondary">{{ fmtUSD(t.usage.costUSD + t.subagentUsage.costUSD) }}</span>
                </span>
              </button>
              @if (open().has(i)) {
                <div hlmCollapsibleContent class="grid border-t">
                  @for (st of t.steps ?? []; track st.id) {
                    <div class="grid grid-cols-[62px_minmax(0,1fr)_auto] items-center gap-2.5 border-t border-border/60 px-3 py-1 text-[12.5px] first:border-t-0"
                      [class.bg-[color-mix(in_srgb,var(--s3)_7%,transparent)]]="st.kind === 'agent'"
                      [class.advisor-row]="st.kind === 'advisor'"
                      [class.cursor-pointer]="clickable(st)" [class.hover:bg-accent]="clickable(st)"
                      [attr.role]="clickable(st) ? 'button' : null" [attr.tabindex]="clickable(st) ? 0 : null"
                      (click)="clickable(st) && state.openStep(st.id, i)" (keydown.enter)="clickable(st) && state.openStep(st.id, i)">
                      <span class="mono text-[11px] text-muted-foreground">{{ KIND_LABEL[st.kind] }}</span>
                      <span class="truncate" [class.mono]="!prose(st)" [class.italic]="prose(st)" [class.text-muted-foreground]="prose(st)" [class.text-[var(--crit-text)]]="st.isError" [title]="st.title">{{ st.title }}</span>
                      <span class="flex items-center gap-1.5 tabular text-[11.5px] text-muted-foreground">
                        @if (st.category) {
                          <span hlmBadge [class]="st.durationMs > 120000 ? TONE['high'] : st.durationMs > 30000 ? TONE['medium'] : ''" variant="outline">{{ st.category === 'heavy' ? 'CPU' : st.category }}</span>
                        }
                        @if (st.resultTokens > 20000) { <span hlmBadge [class]="TONE['medium']">{{ fmtT(st.resultTokens) }} tok</span> }
                        @if (st.isError) { <span hlmBadge [class]="TONE['high']">error</span> }
                        @if (st.kind === 'advisor') {
                          @if (st.model) { <span hlmBadge variant="outline" class="advisor-tag"><ng-icon name="lucideLightbulb" /> {{ shortModel(st.model) }}</span> }
                          @if (st.usage; as u) { <span>{{ fmtT(total(u)) }} tok</span><span hlmBadge variant="secondary">{{ u.unpricedTokens ? '—' : fmtUSD(u.costUSD) }}</span> }
                          @else { <span>no answer</span> }
                        }
                        {{ fmtD(st.durationMs) }}
                        @if (st.subagentId) {
                          <button hlmBtn variant="outline" size="xs" (click)="$event.stopPropagation(); state.openSubagent(st.subagentId)">Open</button>
                        } @else if (st.kind === 'agent') {
                          <span hlmBadge variant="secondary">subagent</span>
                        }
                      </span>
                    </div>
                  } @empty {
                    <div class="px-3 py-1.5 text-[12.5px] text-muted-foreground">No intermediate steps.</div>
                  }
                </div>
              }
            </div>
            @if (t.answer) {
              <div class="flex items-start gap-2.5">
                <span class="mono grid size-[22px] shrink-0 place-items-center rounded-md bg-muted text-[10px] font-bold text-muted-foreground">{{ initial() }}</span>
                <div class="grid max-w-[92%] gap-1.5 text-[13.5px]">
                  <p class="selectable m-0 whitespace-pre-wrap">{{ clip(t.answer) }}</p>
                  <div class="flex flex-wrap gap-1.5 text-[11.5px] text-muted-foreground">
                    <span>{{ fmtT(t.usage.output) }} out</span>·<span>{{ fmtT(t.usage.cacheRead) }} cache read</span>·<span>{{ t.usage.calls }} calls</span>
                  </div>
                </div>
              </div>
            }
          </div>
        } @empty {
          <sn-status-page icon="lucideMessagesSquare" title="No session open" description="Pick a session from a project in the sidebar." />
        }
      }
    </div>
  `,
})
export class Chat {
  protected readonly state = inject(AppState);
  protected readonly fmtD = fmtD;
  protected readonly fmtT = fmtT;
  protected readonly fmtUSD = fmtUSD;
  protected readonly shortModel = shortModel;
  protected readonly KIND_LABEL = KIND_LABEL;
  protected readonly TONE = TONE;
  private readonly body = viewChild<ElementRef<HTMLElement>>('body');
  protected readonly total = total;
  readonly open = signal(new Set<number>());
  readonly initial = computed(() => (AGENTS[this.state.session()?.agent ?? 'claude'] ?? 'C')[0]);
  readonly parentTurn = computed(() => {
    const id = this.state.subagentId();
    return this.state.session()?.subagents?.find((a) => a.id === id)?.parentTurn ?? null;
  });

  constructor() {
    // Reset expansion when the transcript changes; expand + scroll when asked.
    effect(() => {
      this.state.turns();
      untracked(() => this.open.set(new Set(this.state.turn() != null ? [this.state.turn()!] : [])));
    });
    effect(() => {
      const req = this.state.scrollToTurn();
      if (!req) return;
      untracked(() => {
        const s = new Set(this.open());
        s.add(req.turn);
        this.open.set(s);
        setTimeout(() => this.body()?.nativeElement.querySelector('#turn-' + req.turn)?.scrollIntoView({ block: 'start' }), 30);
      });
    });
  }

  toggle(i: number): void {
    const s = new Set(this.open());
    if (s.has(i)) s.delete(i);
    else s.add(i);
    this.open.set(s);
    this.state.turn.set(i);
  }
  selectTurn(i: number): void {
    this.state.turn.set(this.state.turn() === i ? null : i);
  }
  /** The models one prompt ran on: those that did the work, in order, and the advisors they asked. */
  modelsOf(t: m.Turn): { main: string[]; advisor: { model: string; calls: number }[]; title: string } {
    const asked = new Map<string, number>();
    for (const st of t.steps ?? []) if (st.kind === 'advisor' && st.usage) asked.set(st.model, (asked.get(st.model) ?? 0) + 1);
    // An advisor may be the same model as the one asking: then it has more calls than it was asked.
    const main = (t.models ?? []).filter((x) => (t.byModel?.[x]?.calls ?? 0) > (asked.get(x) ?? 0));
    const advisor = [...asked].map(([model, calls]) => ({ model, calls }));
    const cost = (x: string) => `${x}: ${fmtUSD(t.byModel?.[x]?.costUSD)}`;
    const title = [...new Set([...main, ...asked.keys()])].map(cost).join('\n') + (advisor.length ? `\nAdvice: ${fmtUSD(t.advisorUsage.costUSD)}` : '');
    return { main, advisor, title };
  }
  agentsIn(t: m.Turn): number {
    return (t.steps ?? []).filter((s) => s.kind === 'agent').length;
  }
  prose(st: m.Step): boolean {
    return st.kind === 'thinking' || st.kind === 'text' || st.kind === 'system';
  }
  clickable(st: m.Step): boolean {
    return !this.prose(st) || st.input.length > 200;
  }
  clip(s: string): string {
    return s.length > 6000 ? s.slice(0, 6000) + '\n…' : s;
  }
}

// ---------- usage & insights panel (inspector content) ----------

@Component({
  selector: 'cz-panel',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [SnInspectorImports, HlmButtonImports, HlmTableImports, SessionMeta, TokenBreakdown, FindingsList, Segmented],
  host: { class: 'grid w-full min-w-0 content-start gap-4' },
  template: `
    @if (state.scope(); as sc) {
      <div class="grid gap-2">
        @if (sc.kind === 'Session') { <cz-session-meta /> } @else { <span class="truncate text-[13px] font-semibold" [title]="sc.name">{{ sc.name }}</span> }
        @if (state.turn() != null) {
          <button hlmBtn variant="outline" size="xs" class="justify-self-start" (click)="state.turn.set(null)">Show whole {{ state.subagentId() ? 'subagent' : 'session' }}</button>
        }
        <cz-segmented label="Panel" [options]="tabs()" [value]="state.panelTab()" (valueChange)="state.panelTab.set($event)" />
      </div>
      <sn-inspector-section title="List price (API-equivalent)">
        <div class="grid gap-0.5">
          <span class="tabular text-[1.75rem] leading-tight font-bold tracking-tight">{{ sc.usage.unpricedTokens && !sc.usage.costUSD ? 'Price unknown' : fmtUSD(sc.usage.costUSD) }}</span>
          <span class="text-xs text-muted-foreground">{{ effectiveHint(sc.usage.costUSD) }}</span>
          <button hlmBtn variant="link" size="xs" class="h-auto justify-self-start p-0" (click)="state.go('costs')">What does this mean?</button>
        </div>
      </sn-inspector-section>
      <sn-inspector-section title="Usage">
        <sn-inspector-property label="Total tokens"><span class="tabular">{{ fmtT(total(sc.usage)) }}</span></sn-inspector-property>
        <sn-inspector-property label="Output"><span class="tabular">{{ fmtT(sc.usage.output) }}{{ sc.usage.reasoning ? ' · ' + fmtT(sc.usage.reasoning) + ' thinking' : '' }}</span></sn-inspector-property>
        <sn-inspector-property label="Peak context"><span class="tabular">{{ fmtT(peak()) }}</span></sn-inspector-property>
        <sn-inspector-property label="Cache hit"><span class="tabular">{{ cacheHit(sc.usage) }}</span></sn-inspector-property>
        <sn-inspector-property label="API calls"><span class="tabular">{{ sc.usage.calls }}</span></sn-inspector-property>
      </sn-inspector-section>
      @if (state.panelTab() === 'usage') {
        <sn-inspector-section title="Cost share by token type">
          <cz-token-breakdown [usage]="sc.usage" [hideCacheWrite]="!sc.usage.cacheWrite5m && !sc.usage.cacheWrite1h" />
        </sn-inspector-section>
        @if (sc.advisor.calls) {
          <sn-inspector-section title="Advisor">
            <sn-inspector-property label="Asked"><span class="tabular">{{ sc.advisor.calls }} time{{ sc.advisor.calls === 1 ? '' : 's' }}</span></sn-inspector-property>
            <sn-inspector-property label="Tokens"><span class="tabular">{{ fmtT(ctx(sc.advisor)) }} in · {{ fmtT(sc.advisor.output) }} out</span></sn-inspector-property>
            <sn-inspector-property label="Cost"><span class="tabular">{{ fmtUSD(sc.advisor.costUSD) }} · {{ pct(sc.advisor.costUSD, sc.usage.costUSD) }} of the {{ sc.kind.toLowerCase() }}</span></sn-inspector-property>
          </sn-inspector-section>
        }
        @if (models().length) {
          <sn-inspector-section title="Models">
            <div hlmTableContainer class="rounded-lg border">
              <table hlmTable class="text-xs">
                <thead hlmTHead><tr hlmTr><th hlmTh>Model</th><th hlmTh class="text-right">Tokens</th><th hlmTh class="text-right">Cost</th></tr></thead>
                <tbody hlmTBody>
                  @for (r of models(); track r.model) {
                    <tr hlmTr><td hlmTd class="mono">{{ r.model }}</td><td hlmTd class="text-right tabular">{{ fmtT(r.tokens) }}</td><td hlmTd class="text-right tabular">{{ r.unpriced ? '—' : fmtUSD(r.cost) }}</td></tr>
                  }
                </tbody>
              </table>
            </div>
          </sn-inspector-section>
        }
        @if (sc.kind === 'Session' && state.session()?.reportedCost != null) {
          <p class="m-0 text-xs text-muted-foreground">{{ agentName() }}'s own cost total is {{ fmtUSD(state.session()!.reportedCost!) }} ({{ diff(sc.usage.costUSD, state.session()!.reportedCost!) }}).</p>
        }
        @if (sc.kind === 'Session' && state.session()?.subagentUsage?.costUSD) {
          <p class="m-0 text-xs text-muted-foreground">Includes {{ state.session()!.subagentCount }} subagents: {{ fmtUSD(state.session()!.subagentUsage.costUSD) }}.</p>
        }
        @for (w of state.session()?.warnings ?? []; track w) {
          <p class="m-0 text-xs text-[var(--warn)]">Parsed with warnings: {{ w }}</p>
        }
      } @else {
        <cz-findings [findings]="findings()" [showLinks]="state.turn() == null" empty="No findings for this scope." />
      }
    }
  `,
})
export class Panel {
  protected readonly state = inject(AppState);
  protected readonly fmtT = fmtT;
  protected readonly fmtUSD = fmtUSD;
  protected readonly total = total;
  protected readonly ctx = ctx;
  protected readonly pct = pct;
  readonly peak = computed(() => Math.max(0, ...(this.state.scope()?.turns ?? []).map((t) => t.peakContext)));
  readonly agentName = computed(() => AGENT_PRODUCT[this.state.session()?.agent ?? ''] ?? 'The agent');
  readonly findings = computed(() => {
    const d = this.state.detail();
    if (!d) return [];
    const sub = this.state.subagentId();
    const t = this.state.turn();
    if (t != null) return (d.allFindings ?? []).filter((f) => f.turn === t && (f.subagentId || null) === sub);
    if (sub) return (d.findings ?? []).filter((f) => f.subagentId === sub);
    return d.findings ?? [];
  });
  readonly countBad = computed(() => this.findings().filter((f) => f.severity !== 'ok').length);
  readonly tabs = computed(() => [
    { id: 'usage' as const, label: 'Usage' },
    { id: 'insights' as const, label: this.countBad() ? `Insights (${this.countBad()})` : 'Insights' },
  ]);
  readonly models = computed(() => {
    const sc = this.state.scope();
    const s = this.state.session();
    if (!sc || !s) return [];
    let by: Record<string, m.Usage | undefined> = s.byModel ?? {};
    if (sc.kind !== 'Session') {
      by = {};
      const add = (model: string, u: m.Usage) => addUsage((by[model] ??= {} as m.Usage), u);
      for (const t of sc.turns) for (const [model, u] of Object.entries(t.byModel ?? {})) add(model, u!);
      // A turn's totals include the subagents it started.
      if (sc.kind === 'Turn' && !this.state.subagentId()) for (const a of s.subagents ?? []) if (a.parentTurn === this.state.turn()) add(a.model, a.usage);
    }
    return Object.entries(by)
      .map(([model, u]) => ({ model, tokens: total(u!), cost: u!.costUSD, unpriced: u!.unpricedTokens > 0 && !u!.costUSD }))
      .sort((a, b) => b.tokens - a.tokens);
  });
  cacheHit(u: m.Usage): string {
    const c = ctx(u);
    return c ? Math.round((u.cacheRead / c) * 100) + '%' : '—';
  }
  diff(a: number, b: number): string {
    const d = (a / b - 1) * 100;
    return `estimate ${d >= 0 ? '+' : ''}${d.toFixed(1)}%`;
  }
  effectiveHint(list: number): string {
    const d = this.state.detail();
    if (!d) return '';
    const b = d.billing;
    const e = d.effective;
    switch (b.kind) {
      case 'api':
        return b.discountPct ? `API key: you paid ${fmtUSD(list * (1 - b.discountPct / 100))}` : 'API key: billed per token, you paid this';
      case 'free':
        return 'Free tier: no charge';
      case 'subscription':
      case 'team': {
        if (!e.periodList) return 'Subscription';
        const eff = (b.fee * list) / e.periodList;
        return `≈ ${fmtUSD(eff)} of your plan${eff > 0 ? ` · ${(list / eff).toFixed(1)}× value` : ''}`;
      }
      default:
        return 'Billing not set for this source';
    }
  }
}

// ---------- step detail sheet ----------

@Component({
  selector: 'cz-step-sheet',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [HlmSheetImports, HlmButtonImports, HlmBadgeImports, SnDialogActionsImports, AgentTag, FindingsList],
  template: `
    <hlm-sheet side="right" [state]="state.sheetStep() ? 'open' : 'closed'" (closed)="state.sheetStep.set(null)">
      <hlm-sheet-content *hlmSheetPortal="let ctx" class="!w-[35rem] !max-w-[92vw] gap-0 p-0">
        @if (detail(); as d) {
          <hlm-sheet-header class="grid gap-1 border-b p-4 pr-12">
            <span class="cz-label">Step {{ d.step.index + 1 }} of {{ d.turnSteps }} · turn {{ d.turn + 1 }} · {{ d.step.tool || d.step.kind }}</span>
            <h3 hlmSheetTitle class="mono selectable text-sm break-all">{{ d.step.title }}</h3>
            <div class="flex flex-wrap items-center gap-1.5">
              @if (d.step.category) { <span hlmBadge [class]="TONE['medium']">{{ d.step.category === 'heavy' ? 'CPU-heavy' : d.step.category }}</span> }
              @if (d.step.exitCode != null) { <span hlmBadge [class]="d.step.exitCode ? TONE['high'] : ''" variant="secondary">exit {{ d.step.exitCode }}</span> }
              @if (d.step.isError) { <span hlmBadge [class]="TONE['high']">error</span> }
              <cz-agent [agent]="d.agent" />
            </div>
          </hlm-sheet-header>
          <div class="grid min-h-0 content-start gap-4 overflow-auto p-4 scroll-thin">
            <dl class="m-0 grid grid-cols-[150px_minmax(0,1fr)] gap-x-3 gap-y-1.5 text-[12.5px]">
              <dt class="text-muted-foreground">Started</dt><dd class="m-0 tabular">{{ started(d.step.startedAt) }}</dd>
              <dt class="text-muted-foreground">Wall time</dt>
              <dd class="m-0 tabular"><b>{{ fmtD(d.step.durationMs) || '—' }}</b>{{ d.step.durationMs && d.turnDurationMs ? ' · ' + pctOf(d.step.durationMs, d.turnDurationMs) + ' of the turn' : '' }}</dd>
              @if (d.step.kind === 'advisor') {
                <dt class="text-muted-foreground">Advisor model</dt><dd class="m-0 mono">{{ d.step.model || '—' }}</dd>
                @if (d.step.usage; as u) {
                  <dt class="text-muted-foreground">Tokens</dt>
                  <dd class="m-0 tabular">{{ fmtT(contextOf(u)) }} in · {{ fmtT(u.output) }} out <span class="text-muted-foreground">(it reads the whole conversation)</span></dd>
                  <dt class="text-muted-foreground">Cost</dt><dd class="m-0 tabular"><b>{{ u.unpricedTokens ? 'Price unknown' : fmtUSD(u.costUSD) }}</b></dd>
                } @else {
                  <dt class="text-muted-foreground">Usage</dt><dd class="m-0">Not recorded: the advisor gave no answer.</dd>
                }
              } @else {
              <dt class="text-muted-foreground">Tokens into context</dt>
              <dd class="m-0 tabular">{{ fmtT(d.step.resultTokens) }} <span class="text-muted-foreground">(re-sent on {{ d.laterCalls }} later calls)</span></dd>
              <dt class="text-muted-foreground">Estimated cost</dt><dd class="m-0 tabular">{{ fmtUSD(d.estCostUSD) }} <span class="text-muted-foreground">(cache write + later cache reads)</span></dd>
              }
              <dt class="text-muted-foreground">Same step</dt>
              <dd class="m-0">
                @if (d.repeats > 1) { <span hlmBadge [class]="TONE['medium']">{{ d.repeats }}× in this turn</span> {{ fmtD(d.repeatsMs) }} total } @else { Ran once in this turn }
                @if (d.sessionRepeats > d.repeats) { <span class="text-muted-foreground"> · {{ d.sessionRepeats }}× in the session</span> }
              </dd>
            </dl>
            @if (d.step.input) {
              <div class="grid gap-1.5"><span class="cz-label">{{ d.step.kind === 'shell' ? 'Command' : 'Input' }}</span><pre class="out">{{ d.step.input }}</pre></div>
            }
            <div class="grid gap-1.5">
              <span class="cz-label">{{ d.step.kind === 'advisor' ? 'Advice' : 'Output' }}{{ d.output.length > 20000 ? ' (tail)' : '' }}</span>
              <pre class="out">{{ tail(d.output) || (d.step.kind === 'advisor' ? '(no answer recorded)' : '(no output)') }}</pre>
            </div>
            @if (d.findings?.length) {
              <cz-findings [findings]="d.findings!" [showLinks]="false" />
            }
          </div>
          <hlm-sheet-footer snDialogButtons class="!flex-row justify-end gap-2 border-t p-3">
            <button hlmBtn variant="outline" size="sm" (click)="copy(d.step.kind === 'advisor' ? d.output : d.step.input || d.step.title)">{{ copied() ? 'Copied' : 'Copy ' + (d.step.kind === 'shell' ? 'command' : d.step.kind === 'advisor' ? 'advice' : 'input') }}</button>
            <button hlmBtn size="sm" snDefaultAction (click)="state.sheetStep.set(null)">Close</button>
          </hlm-sheet-footer>
        } @else if (err()) {
          <p class="p-4 text-sm text-[var(--crit-text)]">{{ err() }}</p>
        } @else {
          <p class="p-4 text-sm text-muted-foreground">Loading…</p>
        }
      </hlm-sheet-content>
    </hlm-sheet>
  `,
})
export class StepSheet {
  protected readonly state = inject(AppState);
  protected readonly fmtD = fmtD;
  protected readonly fmtT = fmtT;
  protected readonly fmtUSD = fmtUSD;
  protected readonly contextOf = ctx; // "ctx" is the sheet portal's variable in the template
  protected readonly TONE = TONE;
  readonly detail = signal<core.StepDetail | null>(null);
  readonly err = signal<string | null>(null);
  readonly copied = signal(false);

  constructor() {
    effect(() => {
      const id = this.state.sheetStep();
      const c = this.state.current();
      const sub = this.state.subagentId() ?? '';
      untracked(() => {
        this.detail.set(null);
        this.err.set(null);
        this.copied.set(false);
        if (!id || !c) return;
        HistoryService.Step(c.sourceId, c.id, sub, id)
          .then((d) => this.state.sheetStep() === id && this.detail.set(d))
          .catch((e) => this.err.set(errText(e)));
      });
    });
  }
  started(ms: number): string {
    return ms ? new Date(ms).toLocaleString('en-GB') : '—';
  }
  pctOf(a: number, b: number): string {
    return Math.round((a / b) * 100) + '%';
  }
  tail(s: string): string {
    return s.length > 20000 ? '…\n' + s.slice(-20000) : s;
  }
  copy(s: string): void {
    void navigator.clipboard.writeText(s).then(() => this.copied.set(true));
  }
}

// ---------- history screen ----------

@Component({
  selector: 'cz-history',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [PageImports, SnCommandBarImports, SnInspectorImports, SnResizable, Chat, Panel, StepSheet],
  host: { class: 'grid min-h-0 min-w-0 grid-rows-[minmax(0,1fr)]' },
  template: `
    <cz-page-title [title]="state.session()?.title ?? 'No session open'" />
    <ng-template snPageCommands>
      <button snCommand label="Export as Markdown" icon="lucideDownload" [priority]="1" [disabled]="!state.current()" (click)="exportMd()"></button>
      <button snCommand [label]="state.panelOpen() ? 'Hide usage & insights' : 'Show usage & insights'" icon="lucidePanelRight" hideLabel [priority]="2"
        [attr.aria-pressed]="state.panelOpen()" (click)="state.panelOpen.set(!state.panelOpen())"></button>
    </ng-template>
    <sn-inspector-layout class="h-full">
      <cz-chat class="flex-1" />
      <sn-inspector [title]="inspectorTitle()" [open]="state.panelOpen()" (openChange)="state.panelOpen.set($event)"
        snResizable="cz-inspector" [resizeRatio]="0.28" [resizeMin]="300" resizeLabel="Resize the usage panel">
        <cz-panel />
      </sn-inspector>
    </sn-inspector-layout>
    <cz-step-sheet />
  `,
})
export class History {
  protected readonly state = inject(AppState);
  exportMd(): void {
    const c = this.state.current();
    if (c) void this.state.exported(ExportService.SessionMarkdown(c.sourceId, c.id, true), 'Markdown');
  }
  readonly inspectorTitle = computed(() => {
    const sc = this.state.scope();
    if (!sc) return 'Usage & insights';
    return sc.kind === 'Turn' ? `Turn ${(this.state.turn() ?? 0) + 1}` : sc.kind;
  });
}
