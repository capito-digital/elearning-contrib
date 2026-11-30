import Adapt from 'core/js/adapt';
import offlineStorage from 'core/js/offlineStorage';
import {isPreview} from './ChapterJump';

/**
 * Course note on AI-made content: a one-line banner the learner can dismiss.
 *
 * The course generator writes `_globals._extensions._blockNavigation._aiNotice.text`
 * into course.json when parts of the course were created or edited with AI. The text
 * is rendered HTML with one `.localized-content` span per locale/proficiency, so the
 * content selector's visibility CSS picks the right sentence like everywhere else.
 * Courses without the key get nothing: this module is then inert.
 *
 * Position: inside the top bar, at the end of the settings row (language and
 * read-aloud buttons), right above the title bar, on every page until the learner
 * closes it. On a page without block navigation (a single block, no top bar) it sits
 * at the top of the page instead. It is not a block: it adds nothing to the block
 * count, progress or tracking. It is a notice, not an alert: no role="alert", no live
 * region, and it never moves focus on its own.
 *
 * Closing it is remembered as a signature of the notice text, so a changed notice
 * (e.g. a course that now also contains AI images) is shown again:
 * - in an LMS: in the suspend data only (it follows the learner across devices, and
 *   another learner on the same browser still sees it);
 * - outside an LMS (the suspend data is then an in-memory store): in localStorage,
 *   per course;
 * - in an authoring preview: not at all, so the author keeps seeing what learners see.
 *
 * Uses these BlockNavigation controller members: footerView, currentSelection,
 * _getI18nMap(), currentBlock() and _getBlock$().
 */
export const AI_NOTICE_ID = 'bn-ai-notice';
const ROW_CLASS = 'has-ai-notice';
const STORAGE_NAME = 'aiNoticeDismissed';
const CLOSE_I18N_KEY = 'cs.close.aria';
const FALLBACK_CLOSE_LABEL = 'Schließen';

function aiNoticeConfig() {
    return Adapt.course?.get('_globals')?._extensions?._blockNavigation?._aiNotice || null;
}

function localStorageKey() {
    const courseId = Adapt.course?.get('_globals')?._courseId || Adapt.course?.get('_id') || 'course';
    return `blockNavigation.aiNoticeDismissed.${courseId}`;
}

/** Short, stable signature of the notice text (32-bit FNV-1a, base 36). */
function signature(text) {
    let hash = 0x811c9dc5;
    for (let i = 0; i < text.length; i++) {
        hash ^= text.charCodeAt(i);
        hash = Math.imul(hash, 0x01000193);
    }
    return (hash >>> 0).toString(36);
}

/**
 * True when no real LMS keeps the suspend data:
 * - spoor's mock LMS is running (`window.ISCOOKIELMS` set by index.html and the test
 *   harness; only index_lms.html, the SCORM entry point, leaves it null). spoor then
 *   counts as connected, but nothing it stores outlives the visit;
 * - no storage handler at all;
 * - spoor on its temporary in-memory store (no LMS connection, or spoor disabled).
 *   offlineStorage has no public accessor for this, hence the handler lookup.
 */
function withoutLms() {
    if (window.ISCOOKIELMS !== undefined && window.ISCOOKIELMS !== null) return true;
    if (!offlineStorage.hasHandler()) return true;
    const handler = offlineStorage._handler;
    if (typeof handler?.useTemporaryStore !== 'function') return false;
    try {
        return handler.useTemporaryStore();
    } catch (e) {
        return false;
    }
}

export default class AiNotice {
    constructor(controller) {
        this.controller = controller;
        this.closedThisSession = false;
        this._onClose = this._onClose.bind(this);
        // The top bar renders once per page; the banner goes into its settings row.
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
        return Boolean(aiNoticeConfig()?.text) && !this.isDismissed();
    }

    isDismissed() {
        if (this.closedThisSession) return true;
        if (isPreview()) return false;
        const current = signature(aiNoticeConfig()?.text || '');
        try {
            if (offlineStorage.get(STORAGE_NAME) === current) return true;
        } catch (e) { /* noop */
        }
        if (withoutLms()) {
            try {
                if (window.localStorage.getItem(localStorageKey()) === current) return true;
            } catch (e) { /* noop */
            }
        }
        return false;
    }

    dismiss() {
        this.closedThisSession = true;
        if (isPreview()) return;
        const current = signature(aiNoticeConfig()?.text || '');
        try {
            offlineStorage.set(STORAGE_NAME, current);
        } catch (e) { /* noop */
        }
        if (withoutLms()) {
            try {
                window.localStorage.setItem(localStorageKey(), current);
            } catch (e) { /* noop */
            }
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
            settingsRow.classList.add(ROW_CLASS);
            settingsRow.appendChild(banner);
        } else {
            topBarEl.insertBefore(banner, topBarEl.firstChild);
        }
    }

    attachToPage(view) {
        this.remove();
        if (!this.isActive()) return;
        const pageEl = view?.el;
        const host = pageEl?.querySelector('.page__inner') || pageEl;
        if (!host) return;
        host.insertBefore(this.build(), host.firstChild);
    }

    remove() {
        const banner = document.getElementById(AI_NOTICE_ID);
        banner?.parentElement?.classList.remove(ROW_CLASS);
        banner?.remove();
    }

    build() {
        const sel = this.controller.currentSelection;
        const lpKey = `${sel?.locale || 'de'}-${sel?.proficiency || 'original'}`;
        const label = this.controller._getI18nMap()[CLOSE_I18N_KEY]?.[lpKey] || FALLBACK_CLOSE_LABEL;

        const banner = document.createElement('div');
        banner.id = AI_NOTICE_ID;
        banner.className = 'bn-ai-notice';

        const icon = document.createElement('span');
        icon.className = 'bn-ai-notice__icon';
        icon.setAttribute('aria-hidden', 'true');

        const text = document.createElement('p');
        text.className = 'bn-ai-notice__text';
        text.innerHTML = aiNoticeConfig().text;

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
        const button = e.currentTarget;
        // Keyboard activation (Enter/Space) fires a click with detail 0; a pointer
        // click counts its clicks. Browsers also focus a button on mouse click, so
        // "had focus" alone would move focus, and show the heading's focus ring,
        // after a mouse close too.
        const keyboardClose = document.activeElement === button &&
            (e.detail === 0 || button.matches(':focus-visible'));
        this.dismiss();
        this.remove();
        // After a keyboard close the focused button is gone: hand focus to the current
        // block's heading (the same target block navigation uses), without scrolling.
        // A mouse close leaves focus alone.
        if (keyboardClose) this._focusCurrentBlock();
    }

    _focusCurrentBlock() {
        const candidates = [this._currentBlockHeading(), this._pageHeading()];
        for (const target of candidates) {
            if (!target) continue;
            if (!target.hasAttribute('tabindex')) target.setAttribute('tabindex', '-1');
            target.focus({preventScroll: true});
            // Not focusable yet (block not rendered or hidden): try the next one.
            if (document.activeElement === target) return;
        }
    }

    _currentBlockHeading() {
        try {
            const block = this.controller.currentBlock();
            if (!block) return null;
            return this.controller._getBlock$(block)?.find('[role="heading"]').get(0) || null;
        } catch (e) {
            return null;
        }
    }

    _pageHeading() {
        return document.querySelector('.block-navigation__title')
            || document.querySelector('.page [role="heading"], .page h1, .page h2');
    }
}
