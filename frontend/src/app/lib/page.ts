import { ChangeDetectionStrategy, Component, DestroyRef, Directive, Injectable, TemplateRef, effect, inject, input, signal } from '@angular/core';

/**
 * What the open page puts into the window's one toolbar. Its commands go through desktop-ui's
 * `snPageCommands`; this adds the title and the controls at the end (scope, range, …).
 */
@Injectable({ providedIn: 'root' })
export class PageChrome {
  readonly title = signal('');
  readonly end = signal<TemplateRef<unknown> | null>(null);
}

/** Names the page in the toolbar: `<cz-page-title [title]="…" />`. Draws nothing itself. */
@Component({
  selector: 'cz-page-title',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { hidden: '' },
  template: '',
})
export class PageTitle {
  readonly title = input.required<string>();
  constructor() {
    const page = inject(PageChrome);
    effect(() => page.title.set(this.title()));
  }
}

/** The page's controls at the toolbar's end: `<ng-template czPageEnd>…</ng-template>`. */
@Directive({ selector: 'ng-template[czPageEnd]' })
export class PageEnd {
  constructor() {
    const page = inject(PageChrome);
    const tpl = inject<TemplateRef<unknown>>(TemplateRef);
    page.end.set(tpl);
    // The next page may already have put its own in place.
    inject(DestroyRef).onDestroy(() => page.end() === tpl && page.end.set(null));
  }
}

export const PageImports = [PageTitle, PageEnd] as const;
