import Adapt from 'core/js/adapt';

/**
 * Course note on AI-made content: a one-line banner the learner can dismiss.
 *
 * The course generator writes `_globals._extensions._blockNavigation._aiNotice.text`
 * into course.json when parts of the course were created or edited with AI. The text
 * is rendered HTML with one `.localized-content` span per locale/proficiency, so the
 * content selector's visibility CSS picks the right sentence like everywhere else.
 * Courses without the key get nothing: this module is then inert.
 *
 * The banner sits under the top bar, above the current block, on every page until the
 * learner closes it. It is not a block: it adds nothing to the block count, progress or
 * tracking. It is a notice, not an alert: no role="alert", no live region, and it never
 * moves focus on its own.
 *
 * Closing it is remembered twice: in the LMS's suspend data (`Adapt.offlineStorage`,
 * via spoor) so it follows the learner across devices, and in localStorage per course,
 * because outside an LMS spoor only keeps a temporary in-memory store.
 */
export const AI_NOTICE_ID = 'bn-ai-notice';
const STORAGE_NAME = 'aiNoticeDismissed';
const CLOSE_I18N_KEY = 'cs.close.aria';
const FALLBACK_CLOSE_LABEL = 'Schließen';

function config() {
    return Adapt.course?.get('_globals')?._extensions?._blockNavigation?._aiNotice || null;
}

function localStorageKey() {
    const courseId = Adapt.course?.get('_globals')?._courseId || Adapt.course?.get('_id') || 'course';
    return `blockNavigation.aiNoticeDismissed.${courseId}`;
}

export default class AiNotice {
    constructor(controller) {
        this.controller = controller;
        this._onClose = this._onClose.bind(this);
        // The top bar renders once per page; the banner goes in right below it.
        Adapt.on('blockNavigation:rendered', ({el} = {}) => {
            if (el?.id === 'block-navigation-container') this.attach(el);
        });
        // A page without block navigation (a single block) has no top bar: the banner
        // then goes at the top of the page itself. Registered after the controller's
        // own pageView:ready handler, so the top bar, if any, already exists.
        Adapt.on('pageView:ready', (view) => {
            if (!this.controller.footerView) this.attachToPage(view);
        });
    }

    isActive() {
        return Boolean(config()?.text) && !this.isDismissed();
    }

    isDismissed() {
        try {
            if (Adapt.offlineStorage?.get(STORAGE_NAME) === true) return true;
        } catch (e) { /* noop */
        }
        try {
            if (window.localStorage.getItem(localStorageKey()) === 'true') return true;
        } catch (e) { /* noop */
        }
        return false;
    }

    dismiss() {
        try {
            Adapt.offlineStorage?.set(STORAGE_NAME, true);
        } catch (e) { /* noop */
        }
        try {
            window.localStorage.setItem(localStorageKey(), 'true');
        } catch (e) { /* noop */
        }
    }

    /**
     * Insert the banner into the top bar: at the end of the settings row (language and
     * read-aloud buttons), right above the title bar. Inside that row, not between it
     * and the title bar, because the row carries the page background — the top bar's
     * own wrapper is painted in the title bar's colour and would show around it.
     */
    attach(topBarEl) {
        this.remove();
        if (!topBarEl || !this.isActive()) return;
        const banner = this.build();
        const settingsRow = topBarEl.querySelector('.block-navigation-content-settings-container');
        if (settingsRow) {
            settingsRow.appendChild(banner);
        } else {
            topBarEl.insertBefore(banner, topBarEl.firstChild);
        }
    }

    attachToPage(view) {
        this.remove();
        if (!this.isActive()) return;
        const pageEl = view?.el || view?.$el?.get?.(0);
        const host = pageEl?.querySelector('.page__inner') || pageEl;
        if (!host) return;
        host.insertBefore(this.build(), host.firstChild);
    }

    remove() {
        document.getElementById(AI_NOTICE_ID)?.remove();
    }

    build() {
        const sel = this.controller.currentSelection;
        const lpKey = `${sel?.locale || 'de'}-${sel?.proficiency || 'original'}`;
        const label = this.controller._getI18nMap?.()[CLOSE_I18N_KEY]?.[lpKey] || FALLBACK_CLOSE_LABEL;

        const banner = document.createElement('div');
        banner.id = AI_NOTICE_ID;
        banner.className = 'bn-ai-notice';

        const icon = document.createElement('span');
        icon.className = 'bn-ai-notice__icon';
        icon.setAttribute('aria-hidden', 'true');

        const text = document.createElement('p');
        text.className = 'bn-ai-notice__text';
        text.innerHTML = config().text;

        const close = document.createElement('button');
        close.type = 'button';
        close.className = 'bn-ai-notice__close';
        close.setAttribute('aria-label', label);
        close.setAttribute('data-i18n-aria', CLOSE_I18N_KEY);
        close.title = label;
        close.setAttribute('data-i18n-title', CLOSE_I18N_KEY);
        close.innerHTML = '<span aria-hidden="true">×</span>';
        close.addEventListener('click', this._onClose);

        banner.append(icon, text, close);
        return banner;
    }

    _onClose(e) {
        e.preventDefault();
        const banner = document.getElementById(AI_NOTICE_ID);
        const hadFocus = banner?.contains(document.activeElement);
        this.dismiss();
        this.remove();
        // The close button had focus and is gone: hand focus to the current block
        // rather than letting it fall back to the document.
        if (hadFocus) this._focusCurrentBlock();
    }

    _focusCurrentBlock() {
        try {
            // Same target as block navigation itself: the current block's heading.
            if (this.controller.navBlocks?.length) {
                this.controller.announceCurrent();
                return;
            }
        } catch (e) { /* noop */
        }
        const heading = document.querySelector('.page [role="heading"], .page h1, .page h2');
        if (!heading) return;
        if (!heading.hasAttribute('tabindex')) heading.setAttribute('tabindex', '-1');
        heading.focus();
    }
}
