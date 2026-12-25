import { Router } from './router.js';
import { getElement } from './utils/dom.js';
import {
    clearPendingSwipes,
    getChatSummary,
    logout,
    onAccountBlocked,
    onFeatureDisabled,
    onUnauthorized,
} from './api/api.js';
import { isNetworkError, showOfflineToast } from './network.js';
import type { AuthResponse, ChatSummary } from './api/api.types.js';
import { restoreSession, isAuthenticated, isProfileComplete, setAuthenticated } from './session.js';
import { withLayout } from './blocks/layout/layout.js';
import { setActiveMenuLink } from './blocks/menu/menu.js';
import { renderFeedPage } from './blocks/feed/feed.js';
import { renderTestPage } from './blocks/test/test.js';
import { renderTestResultPage } from './blocks/test-result/test-result.js';
import { renderLoginPage, renderRegisterPage } from './blocks/auth/auth.js';
import { showAccountBlockedModal, showModal } from './blocks/modal/modal.js';
import { renderMatchesPage } from './blocks/matches/matches.js';
import { renderPlaceSearchPage } from './blocks/place-search/place-search.js';
import { renderProfileViewPage } from './blocks/profile-view/profile-view.js';
import { renderProfileEditPage } from './blocks/profile-edit/profile-edit.js';
import {
    renderMessagesPage,
    updateMessagesPage,
    updateMessagesUnreadCount,
} from './blocks/messages/messages.js';
import { createAppSocket } from './api/chat-socket.js';
import { createChatSummary } from './chat-summary.js';
import { createSuperlikesBalance } from './superlikes.js';
import {
    clearMatchNotification,
    initMatchNotification,
    showMatchNotification,
} from './blocks/match-notification/match-notification.js';
import { updateSidebarUnreadCount } from './blocks/sidebar/sidebar.js';
import { refreshRuntimeConfig, startRuntimeConfig, stopRuntimeConfig } from './runtime-config.js';

const GUEST_PATHS = ['/login', '/register'];
const ONBOARDING_PATH = '/register';
const root = getElement(document, '#root');
const SERVER_ERROR_MODAL = {
    image: '/icons/mascot-error.svg',
    title: 'Произошла ошибка',
    text: 'Ошибка на сервере. Обновите страницу или повторите попытку позднее.',
    buttonText: 'Повторить',
};
const OFFLINE_MODAL = {
    image: '/icons/mascot-error.svg',
    title: 'Нет соединения',
    text: 'Проверьте подключение к интернету и повторите попытку.',
    buttonText: 'Повторить',
};

/**
 * Создаёт роутер, регистрирует страницы и правила доступа к ним, запускает
 * приложение. Вызывается, когда состояние сессии уже известно.
 */
function startApp() {
    const router = new Router(root);

    const chatSummary = createChatSummary();
    const superlikesBalance = createSuperlikesBalance();
    let summaryRequestVersion = 0;

    function handleChatSummary(summary: ChatSummary) {
        if (!chatSummary.applyChatSummary(summary)) return;

        updateSidebarUnreadCount(summary.unread_chats_count);
        updateMessagesUnreadCount(summary.unread_chats_count);
    }

    const appSocket = createAppSocket(handleChatSummary, superlikesBalance.applySuperlikesBalance);
    appSocket.subscribeToReconnect(() => {
        refreshChatSummary();
        superlikesBalance.refreshSuperlikesBalance().catch(() => {
            // console.error('Не удалось обновить баланс суперлайков:', error);
        });
    });
    initMatchNotification();
    appSocket.subscribeToMatchNotifications(showMatchNotification);
    let unsubscribeFromMessages: (() => void) | undefined;
    let disposeFeed: (() => void) | undefined;
    let disposeMatches: (() => void) | undefined;
    let disposePlaceSearch: (() => void) | undefined;
    let disposeProfileEdit: (() => void) | undefined;

    async function startChatSession() {
        if (!isAuthenticated()) return;

        appSocket.connect();
        await refreshChatSummary();
    }

    async function refreshChatSummary() {
        const requestVersion = ++summaryRequestVersion;

        try {
            const summary = await getChatSummary();
            if (requestVersion === summaryRequestVersion && isAuthenticated()) {
                handleChatSummary(summary);
            }
        } catch {
            // if (requestVersion === summaryRequestVersion) {
            //     console.error('Не удалось загрузить сводку чатов:', error);
            // }
        }
    }

    function endSession() {
        summaryRequestVersion++;
        chatSummary.clear();
        appSocket.disconnect();
        superlikesBalance.clearSuperlikesBalance();
        clearPendingSwipes();
        clearFeed();
        clearMatches();
        clearPlaceSearch();
        clearMatchNotification();
    }

    const messagesPage = withLayout((root, router, params) => {
        clearMessagesSubscription();
        unsubscribeFromMessages = renderMessagesPage(
            root,
            router,
            params,
            appSocket,
            chatSummary.getUnreadChatCount,
        );
    }, updateMessagesPage);

    function clearMessagesSubscription() {
        if (!unsubscribeFromMessages) return;

        unsubscribeFromMessages();
        unsubscribeFromMessages = undefined;
    }

    function clearProfileEdit() {
        disposeProfileEdit?.();
        disposeProfileEdit = undefined;
    }

    function clearFeed() {
        disposeFeed?.();
        disposeFeed = undefined;
    }

    function clearMatches() {
        disposeMatches?.();
        disposeMatches = undefined;
    }

    function clearPlaceSearch() {
        disposePlaceSearch?.();
        disposePlaceSearch = undefined;
    }

    onFeatureDisabled(() => {
        refreshRuntimeConfig();
    });

    onAccountBlocked(() => {
        showAccountBlockedModal(root);
        endSession();
        clearMessagesSubscription();
        clearProfileEdit();
        stopRuntimeConfig();
    });

    onUnauthorized(() => {
        if (!isAuthenticated()) {
            return;
        }

        endSession();
        stopRuntimeConfig();

        setAuthenticated(false);
        router.go('/login', { replace: true });
    });

    /**
     * При входе обновляет сессию и возвращает в админку или на главную страницу.
     *
     * @param response - Ответ бэкенда на вход.
     */
    function handleLogin(response: AuthResponse) {
        setAuthenticated(true, response.missing);
        const next = new URLSearchParams(location.search).get('next');
        if (next && (next === '/admin/' || /^\/admin\/reports(?:\/profile\/\d+)?\/?$/.test(next))) {
            location.replace(next);
            return;
        }

        router.go('/');
        startChatSession();
        startRuntimeConfig();
    }

    /**
     * При регистрации проверяет сессию и отправляет на тест или на вход.
     * При ошибке предлагает повторить, без сети - только тост. Отказ от повтора
     * тоже уводит со страницы регистрации. Если анкета всё ещё не заполнена, правила доступа возвращают
     * на регистрацию.
     */
    async function handleRegister() {
        /**
         * Уходит со страницы регистрации: на тест, если пользователь вошёл,
         * иначе - на вход.
         */
        function leaveRegistration() {
            router.go(isAuthenticated() ? '/test' : '/login', { replace: true });
        }

        try {
            await restoreSession();
            if (isAuthenticated()) {
                startChatSession();
                startRuntimeConfig();
            } else {
                endSession();
                stopRuntimeConfig();
            }
        } catch (error) {
            // console.error('Не удалось проверить сессию после регистрации:', error);
            if (isNetworkError(error)) {
                showOfflineToast();
                leaveRegistration();
                return;
            }

            showModal({
                ...SERVER_ERROR_MODAL,
                onClose: (returnValue) => {
                    if (returnValue === 'confirm') {
                        handleRegister();
                    } else {
                        leaveRegistration();
                    }
                },
            });
            return;
        }

        leaveRegistration();
    }

    /**
     * При выходе завершает сессию и отправляет на вход. При ошибке предлагает
     * повторить, без сети - только тост. Отказ от повтора возвращает на главную
     * без выхода.
     */
    async function handleLogout() {
        try {
            await logout();
            endSession();
            stopRuntimeConfig();
        } catch (error) {
            // console.error('Не удалось завершить сессию на сервере:', error);
            if (isNetworkError(error)) {
                showOfflineToast();
                router.go('/', { replace: true });
                return;
            }

            showModal({
                ...SERVER_ERROR_MODAL,
                onClose: (returnValue) => {
                    if (returnValue === 'confirm') {
                        handleLogout();
                    } else {
                        router.go('/', { replace: true });
                    }
                },
            });
            return;
        }

        setAuthenticated(false);
        router.go('/login', { replace: true });
    }

    router
        .register('/login', (root) => renderLoginPage(root, { onLogin: handleLogin }))
        .register('/register', (root) =>
            renderRegisterPage(root, {
                resume: isAuthenticated(),
                onAccountCreated: startRuntimeConfig,
                onRegister: handleRegister,
            }),
        )
        .register('/logout', handleLogout)
        .register(
            '/',
            withLayout((root, router) => {
                clearFeed();
                disposeFeed = renderFeedPage(root, router, superlikesBalance);
            }),
        )
        .register('/test', withLayout(renderTestPage))
        .register('/test/result', withLayout(renderTestResultPage))
        .register(
            '/matches',
            withLayout((root) => {
                clearMatches();
                disposeMatches = renderMatchesPage(root);
            }),
        )
        .register(
            '/matches/:matchId/places',
            withLayout((root, router, params) => {
                clearPlaceSearch();
                disposePlaceSearch = renderPlaceSearchPage(root, router, params);
            }),
        )
        .register(
            '/profile',
            withLayout((root) => {
                clearProfileEdit();
                disposeProfileEdit = renderProfileEditPage(root, superlikesBalance);
            }),
        )
        .register('/messages', messagesPage)
        .register('/messages/:chatId', messagesPage)
        .register(
            '/profile/:userId',
            withLayout((container, _router, params) =>
                renderProfileViewPage(container, Number(params.userId)),
            ),
        )
        .register(
            '*',
            withLayout((container) => {
                container.textContent = 'Страница не найдена';
            }),
        )
        .beforeEach((path) => {
            const isGuestPath = GUEST_PATHS.includes(path);

            if (!isAuthenticated()) {
                return isGuestPath ? null : '/login';
            }

            if (path === '/logout') {
                return null;
            }

            if (!isProfileComplete()) {
                return path === ONBOARDING_PATH ? null : ONBOARDING_PATH;
            }

            return isGuestPath ? '/' : null;
        })
        .onChange((path) => {
            setActiveMenuLink(path);
            updateSidebarUnreadCount(chatSummary.getUnreadChatCount());
            if (path !== ONBOARDING_PATH && !isAuthenticated()) stopRuntimeConfig();
            if (path !== '/') clearFeed();
            if (path !== '/matches') clearMatches();
            if (!/^\/matches\/[^/]+\/places$/.test(path)) clearPlaceSearch();
            if (GUEST_PATHS.includes(path)) clearMatchNotification();
            if (path !== '/profile') clearProfileEdit();
            if (path === '/messages' || /^\/messages\/[^/]+$/.test(path)) return;

            clearMessagesSubscription();
        });

    router.start();
    startChatSession();
    if (isAuthenticated()) {
        startRuntimeConfig();
    }
}

/**
 * Проверяет сессию и запускает приложение. При ошибке предлагает повторить
 * проверку. Без сети - модалка «Нет соединения», а не «ошибка на сервере».
 */
async function checkSession() {
    try {
        await restoreSession();
    } catch (error) {
        if (root.inert) return;
        // console.error('Не удалось восстановить сессию:', error);
        showModal({
            ...(isNetworkError(error) ? OFFLINE_MODAL : SERVER_ERROR_MODAL),
            onClose: checkSession,
        });
        return;
    }

    startApp();
}

function registerServiceWorker() {
    if (!import.meta.env.PROD) {
        return;
    }

    if ('serviceWorker' in navigator) {
        navigator.serviceWorker
            .register('/sw.js')
            // .then(function (registration) {
            //     registration.addEventListener('updatefound', () => {
            //         const installingWorker = registration.installing;
            //         console.log('A new service worker is being installed:', installingWorker);
            //     });
            // })
            .catch(function () {
                // console.log('Service worker registration failed:', error);
            });
    } else {
        // console.log('Service workers are not supported.');
    }
}

registerServiceWorker();
// пропала сеть, когда приложение уже открыто: не блокируем, загруженное остаётся
window.addEventListener('offline', showOfflineToast);
onAccountBlocked(() => showAccountBlockedModal(root));
checkSession();
