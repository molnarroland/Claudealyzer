import { NgTemplateOutlet } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject, OnInit } from '@angular/core';
import { SnCommandBarImports, SnMenuImports, SnMenuItem, SnPageCommands, SnResizable, SnStatusBarImports, SnTooltip, SnWindowImports } from '@spartan-native/desktop-ui';
import { isWails } from '@spartan-native/host-wails';
import { injectPlatformFamily, injectSkin, skinFamily } from '@spartan-native/theme';
import { NgIcon } from '@ng-icons/core';
import { HlmButtonImports } from '@spartan-ng/helm/button';
import { ExportService, SourceService } from './lib/api';
import { AGENTS, fmtUSD } from './lib/format';
import { PageChrome } from './lib/page';
import { AppState, VIEWS, View, ViewGroup } from './lib/state';
import { Calendar } from './views/calendar';
import { Analysis, Overview } from './views/analysis';
import { Costs } from './views/costs';
import { History } from './views/history';
import { Settings } from './views/settings';
import { Segmented } from './views/shared';
import { ScopeFilters, Sidebar } from './views/sidebar';
import { Budgets } from './views/budgets';
import { Compare } from './views/compare';
import { ProjectDashboard } from './views/project';
import { Search } from './views/search';
import { Trends } from './views/trends';

/**
 * The window: the sidebar, and the content under one toolbar. The toolbar is desktop-ui's command
 * bar; the open page fills it (`snPageCommands`, `czPageEnd`, `cz-page-title`) and a session's views
 * switch in it. Mac look: a full-height sidebar with the traffic lights in its top strip, and the
 * toolbar as the window's title bar. Other looks: a title bar across the window, the rest below.
 * `snSheetHost` lets macOS sheets hang from the title bar.
 */
@Component({
  selector: 'app-root',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    NgTemplateOutlet, NgIcon, HlmButtonImports, SnCommandBarImports, SnResizable, SnWindowImports, SnStatusBarImports, SnMenuImports, SnTooltip, Sidebar, ScopeFilters, Segmented,
    History, Search, Analysis, Overview, Calendar, Costs, ProjectDashboard, Compare, Trends, Budgets, Settings,
  ],
  host: { class: 'sn-window flex h-screen min-h-0 flex-col overflow-hidden', snSheetHost: '' },
  template: `
    @if (!mac()) {
      <sn-title-bar title="Claudealyzer" [windowControls]="windowControls">
        <img snTitleBarIcon src="favicon.ico" alt="" width="16" height="16" />
        <sn-menubar snTitleBarStart [menu]="menu()" ariaLabel="Application menu" />
      </sn-title-bar>
    }
    <div class="flex min-h-0 flex-1">
      @if (state.sidebarOpen() || !mac()) {
        <cz-sidebar class="shrink-0" [windowChrome]="!mac() ? 'none' : windowControls === 'native' ? 'native' : 'drawn'" [collapsed]="!state.sidebarOpen()"
          snResizable="cz-sidebar" [resizeRatio]="0.2" [resizeMin]="248" [resizeMaxRatio]="0.4" [resizeDisabled]="!state.sidebarOpen()" resizeLabel="Resize the sidebar" />
      }
      <div class="flex min-h-0 min-w-0 flex-1 flex-col">
        <sn-command-bar [title]="page.title()" titlePosition="start" [commands]="pageCommands.template()" class="border-b" [class.cz-toolbar]="mac()">
          <span snCommandBarStart class="flex items-center gap-2">
            @if (mac() && !state.sidebarOpen()) {
              @if (windowControls === 'native') { <span class="w-[4.5rem]"></span> } @else { <sn-window-controls /> }
            }
            <button hlmBtn variant="ghost" size="icon-sm" [snTooltip]="state.sidebarOpen() ? 'Hide sidebar' : 'Show sidebar'" aria-label="Sidebar"
              [attr.aria-expanded]="state.sidebarOpen()" (click)="state.sidebarOpen.set(!state.sidebarOpen())"><ng-icon name="lucidePanelLeft" /></button>
            @if (mac()) { <sn-menubar [menu]="menu()" ariaLabel="Application menu" /> }
          </span>
          @if (state.view() !== 'settings') {
            <button snCommand label="Filters" icon="lucideFilter" [variant]="state.narrowed() ? 'accent' : 'default'" [priority]="3"
              [attr.aria-expanded]="state.filtersOpen()" (click)="state.filtersOpen.set(!state.filtersOpen())"></button>
          }
          <span snCommandBarEnd class="flex shrink-0 items-center gap-2">
            <ng-container [ngTemplateOutlet]="page.end()" />
            @if (state.group() === 'session' && state.current()) {
              <cz-segmented label="Session view" [options]="sessionViews" [value]="state.view()" (valueChange)="state.go($event)" />
            }
          </span>
        </sn-command-bar>
        @if (state.filtersOpen() && state.view() !== 'settings') {
          <div role="group" aria-label="Filters" class="shrink-0 border-b px-4 py-2"><cz-scope-filters /></div>
        }
        <main class="sn-content grid min-h-0 min-w-0 flex-1 grid-rows-[minmax(0,1fr)]">
          @switch (state.view()) {
            @case ('history') { <cz-history /> }
            @case ('analysis') { <cz-analysis /> }
            @case ('overview') { <cz-overview /> }
            @case ('calendar') { <cz-calendar /> }
            @case ('costs') { <cz-costs /> }
            @case ('search') { <cz-search /> }
            @case ('project') { <cz-project /> }
            @case ('compare') { <cz-compare /> }
            @case ('trends') { <cz-trends /> }
            @case ('budgets') { <cz-budgets /> }
            @case ('settings') { <cz-settings /> }
          }
        </main>
      </div>
    </div>
    <!-- Notices: exports and spending alerts. -->
    <div class="pointer-events-none fixed right-4 bottom-9 z-50 grid w-[22rem] gap-2" aria-live="polite">
      @for (t of state.toasts(); track t.id) {
        <div role="status" class="pointer-events-auto grid gap-0.5 rounded-lg border border-l-[3px] bg-popover px-3 py-2 text-[12.5px] text-popover-foreground shadow-lg"
          [style.border-left-color]="t.tone === 'error' ? 'var(--crit)' : t.tone === 'warn' ? 'var(--warn)' : t.tone === 'ok' ? 'var(--ok)' : 'var(--s1)'">
          <div class="flex items-start gap-2">
            <b class="min-w-0 flex-1 font-semibold">{{ t.title }}</b>
            <button hlmBtn variant="ghost" size="icon-xs" aria-label="Dismiss" (click)="state.dismiss(t.id)"><ng-icon name="lucideX" /></button>
          </div>
          @if (t.body) { <span class="selectable break-words text-muted-foreground">{{ t.body }}</span> }
          @if (t.alert) {
            <button hlmBtn variant="link" size="xs" class="h-auto justify-self-start p-0" (click)="openAlert(t.alert); state.dismiss(t.id)">
              {{ t.alert.kind === 'session' ? 'Open session' : 'Open budgets & limits' }}
            </button>
          }
        </div>
      }
    </div>
    <sn-status-bar ariaLabel="Status">
      <span snStatusItem live>{{ scanText() }}</span>
      <span snStatusItem>{{ state.projects().length }} projects · {{ state.sources().length }} sources</span>
      @if (state.narrowed()) { <span snStatusItem>Filtered: {{ filterText() }}</span> }
      <span snStatusItem snStatusBarEnd class="tabular">{{ fmtUSD(totalCost()) }} list price</span>
    </sn-status-bar>
  `,
})
export class App implements OnInit {
  protected readonly state = inject(AppState);
  protected readonly page = inject(PageChrome);
  protected readonly pageCommands = inject(SnPageCommands);
  protected readonly sessionViews: { id: View; label: string }[] = [
    { id: 'history', label: 'Chat' },
    { id: 'analysis', label: 'Analysis' },
    { id: 'costs', label: 'Cost' },
  ];
  protected readonly fmtUSD = fmtUSD;
  /** macOS draws its own traffic lights in the hidden-inset title bar; elsewhere the window is frameless. */
  protected readonly windowControls = isWails() && injectPlatformFamily()() === 'macos' ? 'native' : 'custom';
  private readonly skin = injectSkin();
  /** The Mac look (macOS 26 or 13–15), whatever OS it runs on: the toolbar is the title bar. */
  readonly mac = computed(() => skinFamily(this.skin()) === 'macos');

  readonly totalCost = computed(() => this.state.projects().reduce((a, p) => a + p.costUSD, 0));

  readonly scanText = computed(() => {
    const s = this.state.scan();
    if (s?.running) return `Reading ${s.source} · ${s.done} / ${s.total}`;
    return s?.last ? `Up to date · ${new Date(s.last).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}` : 'Ready';
  });

  /** One definition: the macOS global menu bar with the Wails host, an in-window menu bar elsewhere. */
  readonly menu = computed<SnMenuItem[]>(() => {
    const view = this.state.view();
    const hasSession = !!this.state.current();
    const item = (group: ViewGroup) =>
      VIEWS.filter((v) => v.group === group).map<SnMenuItem>((v) => ({
        id: 'view-' + v.id,
        label: v.label,
        type: 'radio',
        checked: view === v.id,
        enabled: group !== 'session' || hasSession,
        accelerator: 'mod+' + v.key,
        action: () => this.state.go(v.id),
      }));
    return [
      { role: 'appMenu' },
      {
        label: 'File',
        submenu: [
          { id: 'add-source', label: 'Add source…', accelerator: 'mod+shift+n', action: () => this.state.requestAddSource() },
          { id: 'rescan', label: 'Rescan sources', accelerator: 'mod+shift+r', action: () => void SourceService.Rescan() },
          { type: 'separator' },
          {
            id: 'export-md',
            label: 'Export session as Markdown…',
            accelerator: 'mod+e',
            enabled: hasSession,
            action: () => this.exportSession('md'),
          },
          { id: 'export-json', label: 'Export session as JSON…', enabled: hasSession, action: () => this.exportSession('json') },
          {
            id: 'export-sessions',
            label: 'Export sessions as CSV…',
            accelerator: 'mod+shift+e',
            action: () => void this.state.exported(ExportService.SessionsCSV('', this.state.sourceId(), this.state.agent(), 0, this.state.filter()), 'Sessions CSV'),
          },
          {
            id: 'export-days',
            label: 'Export daily usage as CSV…',
            action: () => void this.state.exported(ExportService.CalendarCSV('', this.state.sourceId(), this.state.agent(), '', this.state.filter()), 'Daily usage CSV'),
          },
          { type: 'separator' },
          { role: 'close' },
        ],
      },
      { role: 'editMenu' },
      {
        label: 'View',
        submenu: [
          ...item('session'),
          { type: 'separator' },
          ...item('project'),
          ...item('library'),
          { type: 'separator' },
          { id: 'view-search', label: 'Search', accelerator: 'mod+k', action: () => this.state.openSearch() },
          { type: 'separator' },
          {
            id: 'sidebar',
            label: 'Sidebar',
            type: 'checkbox',
            checked: this.state.sidebarOpen(),
            accelerator: 'mod+alt+s',
            action: () => this.state.sidebarOpen.update((o) => !o),
          },
          {
            id: 'filters',
            label: 'Filters',
            type: 'checkbox',
            checked: this.state.filtersOpen(),
            accelerator: 'mod+alt+f',
            action: () => this.state.filtersOpen.update((o) => !o),
          },
          {
            id: 'panel',
            label: 'Usage & insights panel',
            type: 'checkbox',
            checked: this.state.panelOpen(),
            accelerator: 'mod+alt+i',
            action: () => this.state.panelOpen.update((o) => !o),
          },
          { type: 'separator' },
          { id: 'settings', label: 'Sources & settings', accelerator: 'mod+,', action: () => this.state.go('settings') },
          { role: 'toggleFullscreen' },
        ],
      },
      { role: 'windowMenu' },
    ];
  });

  readonly filterText = computed(() => {
    const f = this.state.filter();
    const bits: string[] = [];
    const src = this.state.sources().find((s) => s.id === this.state.sourceId());
    if (src) bits.push(src.name);
    if (this.state.agent() !== 'all') bits.push(AGENTS[this.state.agent()] ?? this.state.agent());
    if (f.model) bits.push(f.model.replace(/^claude-/, ''));
    if (f.from || f.to) bits.push(`${f.from || '…'} – ${f.to || '…'}`);
    return bits.join(' · ');
  });

  exportSession(kind: 'md' | 'json'): void {
    const c = this.state.current();
    if (!c) return;
    void this.state.exported(kind === 'md' ? ExportService.SessionMarkdown(c.sourceId, c.id, true) : ExportService.SessionJSON(c.sourceId, c.id), kind === 'md' ? 'Markdown' : 'JSON');
  }

  openAlert(a: { kind: string; sourceId: string; sessionId: string; projectKey: string }): void {
    if (a.kind === 'session' && a.sessionId) void this.state.openFrom(a.projectKey, a.sourceId, a.sessionId);
    else this.state.go('budgets');
  }

  ngOnInit(): void {
    void this.state.init();
  }
}
