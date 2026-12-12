import { ChangeDetectionStrategy, Component, computed, effect, inject, input, linkedSignal, signal, untracked } from '@angular/core';
import { NgIcon } from '@ng-icons/core';
import { SnContextMenu, SnMenuItem, SnSearchField, SnSidebarNavImports, SnTooltip, SnTree, SnTreeItem, SnWindowControls } from '@spartan-native/desktop-ui';
import { HlmButtonImports } from '@spartan-ng/helm/button';
import { HlmInputImports } from '@spartan-ng/helm/input';
import { HlmProgressImports } from '@spartan-ng/helm/progress';
import { ExportService, core } from '../lib/api';
import { AGENTS, errText, fmtUSD, fmtWhen, shortModel } from '../lib/format';
import { AppState, RangePreset, VIEWS, presetRange } from '../lib/state';
import { Segmented } from './shared';
import { version } from '../../../package.json';

/** Source, agent, model and date filters. They narrow the project tree and every view but the open session. */
@Component({
  selector: 'cz-scope-filters',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [NgIcon, HlmInputImports, HlmButtonImports, SnTooltip],
  host: { class: 'flex flex-wrap items-center gap-2' },
  template: `
    <select hlmInput class="h-7 w-32 text-[13px]" aria-label="Model filter" [snTooltip]="'Only sessions that used this model'" (change)="state.setFilter({ model: $any($event.target).value })">
      <option value="" [selected]="!state.filter().model">All models</option>
      @for (mi of state.models(); track mi.model) {
        <option [value]="mi.model" [selected]="state.filter().model === mi.model">{{ shortModel(mi.model) }} · {{ mi.sessions }}</option>
      }
      @if (state.filter().model && !hasModel()) { <option [value]="state.filter().model" selected>{{ shortModel(state.filter().model) }}</option> }
    </select>
    <select hlmInput class="h-7 w-28 text-[13px]" aria-label="Date range" [snTooltip]="'Only sessions active in this range'" (change)="setPreset($any($event.target).value)">
      @for (p of presets; track p.id) { <option [value]="p.id" [selected]="state.rangePreset() === p.id">{{ p.label }}</option> }
    </select>
    @if (state.rangePreset() === 'custom') {
      <input hlmInput type="date" class="h-7 w-32 text-[12px]" aria-label="From" [value]="state.filter().from" (change)="state.setFilter({ from: $any($event.target).value })" />
      <input hlmInput type="date" class="h-7 w-32 text-[12px]" aria-label="To" [value]="state.filter().to" (change)="state.setFilter({ to: $any($event.target).value })" />
    }
        <select hlmInput class="h-7 w-44 text-[13px]" aria-label="Source" (change)="state.selectSource($any($event.target).value)">
      <option value="all" [selected]="state.sourceId() === 'all'">All sources · {{ state.sources().length }} folders</option>
      @for (s of state.sources(); track s.id) {
        <option [value]="s.id" [selected]="state.sourceId() === s.id">{{ s.name }} · {{ AGENTS[s.agent] ?? s.agent }} · {{ s.dirShort }}</option>
      }
    </select>
    @if (agents().length > 2) {
      <select hlmInput class="h-7 w-32 text-[13px]" aria-label="Agent filter" (change)="state.selectAgent($any($event.target).value)">
        @for (a of agents(); track a.id) { <option [value]="a.id" [selected]="state.agent() === a.id">{{ a.id === 'all' ? 'All agents' : a.label }}</option> }
      </select>
    }
    @if (state.narrowed()) {
      <button hlmBtn variant="ghost" size="sm" (click)="state.clearFilter()"><ng-icon name="lucideFilterX" /> Clear</button>
    }
  `,
})
export class ScopeFilters {
  protected readonly state = inject(AppState);
  protected readonly AGENTS = AGENTS;
  protected readonly shortModel = shortModel;
  protected readonly presets: { id: RangePreset; label: string }[] = [
    { id: 'any', label: 'Any time' },
    { id: 'today', label: 'Today' },
    { id: '7d', label: 'Last 7 days' },
    { id: '30d', label: 'Last 30 days' },
    { id: 'month', label: 'This month' },
    { id: 'lastMonth', label: 'Last month' },
    { id: 'custom', label: 'Custom…' },
  ];
  readonly hasModel = computed(() => this.state.models().some((m) => m.model === this.state.filter().model));
  setPreset(p: RangePreset): void {
    if (p === 'custom') {
      const cur = this.state.filter();
      const r = cur.from || cur.to ? { from: cur.from, to: cur.to } : presetRange('30d');
      void this.state.setFilter(r, 'custom');
      return;
    }
    void this.state.setFilter(presetRange(p), p);
  }
  readonly agents = computed(() => {
    const have = new Set(this.state.sources().map((s) => s.agent as string));
    return [{ id: 'all', label: 'All' }, ...['claude', 'codex', 'gemini', 'opencode'].filter((a) => have.has(a)).map((a) => ({ id: a, label: AGENTS[a] }))];
  });
}

const clip = (t = '') => (t.length > 32 ? t.slice(0, 31) + '…' : t);

/** Tree values: a project folder, or a session leaf. */
const pv = (key: string) => 'p:' + key;
const sv = (s: { sourceId: string; id: string }) => `s:${s.sourceId}/${s.id}`;

/**
 * The window's navigation. Top to bottom: search, the Library (views across projects), the projects
 * with their sessions, settings. What you pick decides the content: a Library view, a project's
 * dashboard (folder), or a session (leaf), whose own views switch in the toolbar.
 */
@Component({
  selector: 'cz-sidebar',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [NgIcon, SnSidebarNavImports, SnSearchField, SnTooltip, SnTree, SnTreeItem, SnContextMenu, SnWindowControls, HlmProgressImports, Segmented],
  host: { class: 'flex min-h-0' },
  template: `
    <!-- Only the project tree scrolls: search, the Library and settings stay put. -->
    <sn-sidebar-nav aria-label="Navigation" class="sn-sidebar min-h-0 min-w-0" style="overflow: hidden" [collapsed]="collapsed()"
      [style.flex]="collapsed() ? null : '1 1 0'">
      @if (windowChrome() !== 'none') {
        <!-- Mac look: the window's top strip. Draggable; the traffic lights are the OS's own ('native') or drawn here. -->
        <div class="window-strip flex h-7 shrink-0 items-center px-1.5">
          @if (windowChrome() === 'drawn') { <sn-window-controls /> }
        </div>
      }
      @if (!collapsed()) {
        <sn-search-field class="mx-1 my-1 shrink-0" placeholder="Search" label="Filter projects and sessions; Enter searches every transcript"
          [(value)]="q" (submitted)="q().trim() && state.openSearch(q().trim())" />
      } @else {
        <button snSidebarItem icon="lucideSearch" [active]="state.view() === 'search'" (click)="state.openSearch()">Search</button>
      }
      <sn-sidebar-section class="shrink-0" [title]="collapsed() ? '' : 'Library'">
        @for (v of views; track v.id) {
          <button snSidebarItem [icon]="v.icon" [active]="state.view() === v.id" [attr.aria-current]="state.view() === v.id ? 'page' : null" (click)="state.go(v.id)">
            {{ v.label }}
          </button>
        }
      </sn-sidebar-section>

      @if (collapsed()) {
        <span class="flex-1"></span>
      } @else {
        <sn-sidebar-section title="Projects" class="relative" style="display: flex; flex-direction: column; flex: 1 1 0; min-height: 0">
          <cz-segmented class="absolute end-1 top-1" label="Sort sessions" [options]="sorts" [value]="state.sessionSort()" (valueChange)="state.setSort($event)" />
          <div class="mt-1 min-h-0 flex-1 overflow-x-hidden overflow-y-auto scroll-thin">
            <sn-tree aria-label="Projects and sessions" [selection]="sel()" (selectionChange)="select($event)" (activated)="activate($event)">
              @for (p of filtered(); track p.key) {
                <sn-tree-item [value]="pv(p.key)" [label]="p.name" icon="lucideFolder" [expandable]="p.sessionCount > 0"
                  [expanded]="isOpen(p.key)" (expandedChange)="setOpen(p.key, $event)" [snTooltip]="projectTip(p)"
                  [snContextMenu]="projectMenu(p)" [attr.data-slot]="'sn-tree-item'">
                  <span snTreeItemEnd class="tabular text-[11px] opacity-70">{{ p.unpriced && !p.costUSD ? '—' : fmtUSD(p.costUSD) }}</span>
                  @for (s of p.sessions; track sv(s)) {
                    <!-- snContextMenu sets its own data-slot, which would drop the tree item's styles: bind it back -->
                    <sn-tree-item [value]="sv(s)" [label]="s.title || 'Untitled session'" [snContextMenu]="menuFor(s)" [attr.data-slot]="'sn-tree-item'" [snTooltip]="sessionTip(s)">
                      <span snTreeItemEnd class="flex items-center gap-1.5">
                        @if (s.findingsHigh) {
                          <span class="size-1.5 shrink-0 rounded-full bg-[var(--crit)]" [attr.aria-label]="s.findingsHigh + ' high findings'"></span>
                        }
                        <span class="tabular text-[11px] opacity-70">{{ s.noUsageData ? '—' : fmtUSD(s.usage.costUSD) }}</span>
                      </span>
                    </sn-tree-item>
                  }
                </sn-tree-item>
              }
            </sn-tree>
            @if (q().trim()) {
              <button type="button" class="mx-1 mt-1 flex w-[calc(100%-0.5rem)] cursor-pointer items-center gap-1.5 rounded-md px-2 py-1 text-left text-[12.5px] text-muted-foreground hover:bg-accent"
                (click)="state.openSearch(q().trim())">
                <ng-icon name="lucideSearch" class="shrink-0" /> <span class="truncate">Search all transcripts for “{{ q().trim() }}”</span>
              </button>
            }
            @if (!filtered().length) {
              <p class="m-0 px-2 py-1 text-[13px] text-muted-foreground">
                @if (state.scan()?.running) { Reading history… } @else if (q()) { Nothing matches. } @else { No sessions yet. Add a source in Settings. }
              </p>
            }
          </div>
        </sn-sidebar-section>
      }

      @if (state.scan()?.running && !collapsed()) {
        <div class="grid shrink-0 gap-1 px-2 pb-1 text-xs text-muted-foreground">
          <span>Reading {{ state.scan()!.source }} · {{ state.scan()!.done }} / {{ state.scan()!.total }}</span>
          <hlm-progress class="h-1" [value]="(state.scan()!.done / (state.scan()!.total || 1)) * 100"><hlm-progress-indicator /></hlm-progress>
        </div>
      }
      <sn-sidebar-section class="shrink-0 border-t pt-1">
        <button snSidebarItem [icon]="settings.icon" [active]="state.view() === 'settings'" [attr.aria-current]="state.view() === 'settings' ? 'page' : null" (click)="state.go('settings')">
          {{ settings.label }}
        </button>
        @if (!collapsed()) { <span class="tabular block px-2 pb-1 text-[11px] text-muted-foreground">Claudealyzer v{{ version }}</span> }
      </sn-sidebar-section>
    </sn-sidebar-nav>
  `,
})
export class Sidebar {
  protected readonly state = inject(AppState);
  /** Mac look only: the sidebar's top strip holds the traffic lights (the OS's own, or drawn). */
  readonly windowChrome = input<'none' | 'native' | 'drawn'>('none');
  /** Folded to icons (the Library and settings). The Mac look hides the sidebar instead. */
  readonly collapsed = input(false);
  protected readonly fmtUSD = fmtUSD;
  protected readonly version = version;
  protected readonly views = VIEWS.filter((v) => v.group === 'library');
  protected readonly settings = VIEWS.find((v) => v.id === 'settings')!;
  readonly q = this.state.treeQuery;
  protected readonly pv = pv;
  protected readonly sv = sv;
  protected readonly sorts = [
    { id: 'recent' as const, label: 'Recent' },
    { id: 'cost' as const, label: 'Cost' },
  ];
  /** Projects the user opened in the tree; the selected project is always opened. */
  private readonly open = this.state.treeOpen;

  constructor() {
    effect(() => {
      const k = this.state.projectKey();
      if (k != null) untracked(() => this.setOpen(k, true));
    });
  }

  /** Projects with the sessions to show under each; a search matches project names and paths, and the titles of loaded sessions. */
  readonly filtered = computed(() => {
    const q = this.q().trim().toLowerCase();
    const all = this.state.projectSessions();
    return this.state.projects().flatMap((p) => {
      const sessions = all[p.key] ?? [];
      if (!q || p.name.toLowerCase().includes(q) || p.path.toLowerCase().includes(q)) return [{ ...p, sessions, hits: false }];
      const hit = sessions.filter((s) => s.title.toLowerCase().includes(q));
      return hit.length ? [{ ...p, sessions: hit, hits: true }] : [];
    });
  });

  /** What the content shows: the project's folder on its dashboard, the session's leaf on the session's views, else nothing. */
  private readonly treeSelection = computed<string[]>(
    () => {
      const g = this.state.group();
      const k = this.state.projectKey();
      if (g === 'project') return k != null ? [pv(k)] : [];
      const c = this.state.current();
      if (g !== 'session' || !c) return [];
      const shown = Object.entries(this.state.projectSessions()).some(([key, rows]) => this.open().has(key) && rows.some((s) => s.sourceId === c.sourceId && s.id === c.id));
      return shown ? [sv(c)] : [];
    },
    { equal: (a, b) => a[0] === b[0] },
  );
  readonly sel = linkedSignal(() => this.treeSelection());

  isOpen(key: string): boolean {
    return this.open().has(key) || (!!this.q() && !!this.filtered().find((p) => p.key === key)?.hits);
  }
  setOpen(key: string, open: boolean): void {
    if (this.open().has(key) === open) return;
    const s = new Set(this.open());
    if (open) s.add(key);
    else {
      s.delete(key);
      this.closing = true;
      setTimeout(() => (this.closing = false));
    }
    this.open.set(s);
    if (open && !this.state.projectSessions()[key]) void this.state.loadProjectSessions(key);
  }

  private find(v: string): { project: string; row?: core.SessionRow } | null {
    if (v.startsWith('p:')) return { project: v.slice(2) };
    for (const [project, rows] of Object.entries(this.state.projectSessions())) {
      const row = rows.find((s) => sv(s) === v);
      if (row) return { project, row };
    }
    return null;
  }

  /** The tree moves the selection up when the user closes the folder it is in; that is not a click on the folder. */
  private closing = false;

  /** A folder opens the project's dashboard; a leaf opens that session. */
  async select(values: readonly string[]): Promise<void> {
    const hit = values[0] ? this.find(values[0]) : null;
    if (hit?.row) {
      const c = this.state.current();
      if (!c || sv(c) !== values[0] || this.state.subagentId()) await this.state.openFrom(hit.project, hit.row.sourceId, hit.row.id, null, false);
      if (this.state.group() !== 'session') this.state.go('history');
    } else if (hit && !this.closing) {
      await this.state.showProject(hit.project);
    }
    // The tree moved its own selection; put it back on what the app shows.
    this.sel.set(this.treeSelection());
  }
  /** Enter or double-click on a session: open its analysis. */
  async activate(v: string): Promise<void> {
    const hit = this.find(v);
    if (!hit?.row) return;
    await this.state.openFrom(hit.project, hit.row.sourceId, hit.row.id, null, false);
    this.state.go('analysis');
  }

  menuFor(s: core.SessionRow): SnMenuItem[] {
    const open = (then: () => void) => () => void this.state.openFrom(s.projectKey, s.sourceId, s.id, null, false).then(then);
    return [
      { id: 'open', label: 'Open', action: open(() => this.state.go('history')) },
      { id: 'analyze', label: 'Session analysis', action: open(() => this.state.go('analysis')) },
      { id: 'costs', label: 'Cost explained', action: open(() => this.state.go('costs')) },
      { id: 'compare', label: this.state.compareA() && !this.state.compareB() ? 'Compare with “' + clip(this.state.compareA()!.title) + '”' : 'Compare with…', action: () => this.state.compareWith({ sourceId: s.sourceId, id: s.id, title: s.title }) },
      { type: 'separator' },
      { id: 'export-md', label: 'Export as Markdown…', action: () => void this.state.exported(ExportService.SessionMarkdown(s.sourceId, s.id, true), 'Markdown') },
      { id: 'export-json', label: 'Export as JSON…', action: () => void this.state.exported(ExportService.SessionJSON(s.sourceId, s.id), 'JSON') },
      { id: 'copy-md', label: 'Copy as Markdown', action: () => void this.copyMarkdown(s) },
      { id: 'copy-id', label: 'Copy session ID', action: () => void navigator.clipboard.writeText(s.id) },
    ];
  }

  projectMenu(p: core.Project): SnMenuItem[] {
    const select = (v: 'calendar' | 'trends') => () => {
      this.state.reach.set('project');
      void this.state.showProject(p.key).then(() => this.state.go(v));
    };
    return [
      { id: 'dashboard', label: 'Project dashboard', action: () => void this.state.showProject(p.key) },
      { id: 'calendar', label: 'Calendar', action: select('calendar') },
      { id: 'trends', label: 'Insight trends', action: select('trends') },
      { type: 'separator' },
      { id: 'export', label: 'Export sessions as CSV…', action: () => void this.state.exported(ExportService.SessionsCSV(p.key, this.state.sourceId(), this.state.agent(), 0, this.state.filter()), 'Sessions CSV') },
    ];
  }

  private async copyMarkdown(s: core.SessionRow): Promise<void> {
    try {
      await navigator.clipboard.writeText(await ExportService.SessionMarkdownText(s.sourceId, s.id, false));
      this.state.toast('Transcript copied', 'Prompts and answers as Markdown', 'ok');
    } catch (e) {
      this.state.toast('Could not copy the transcript', errText(e), 'error');
    }
  }

  sessionTip(s: core.SessionRow): string {
    const bits = [AGENTS[s.agent] ?? s.agent, fmtWhen(s.endedAt || s.startedAt), `${s.turnCount} turn${s.turnCount === 1 ? '' : 's'}`];
    if (s.subagentCount) bits.push(`${s.subagentCount} agents`);
    if (s.findingsHigh) bits.push(`${s.findingsHigh} high findings`);
    return `${s.title}\n${bits.join(' · ')}`;
  }
  projectTip(p: { path: string; sessionCount: number; agents: string[] | null }): string {
    const agents = (p.agents ?? []).map((a) => AGENTS[a] ?? a).join(', ');
    return `${p.path}\n${p.sessionCount} session${p.sessionCount === 1 ? '' : 's'}${agents ? ' · ' + agents : ''}`;
  }
}
