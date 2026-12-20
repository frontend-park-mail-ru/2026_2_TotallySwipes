import { ApiError, onAccountBlocked } from '../api/api.js';
import { emptyStateTemplate } from '../blocks/empty-state/empty-state.js';
import { setActiveMenuLink } from '../blocks/menu/menu.js';
import { showAccountBlockedModal } from '../blocks/modal/modal.js';
import { renderProfileViewPage } from '../blocks/profile-view/profile-view.js';
import { Router } from '../router.js';
import { getElement } from '../utils/dom.js';
import { createConfig, getAdminMe, isForbidden, listConfigs, listScopes } from './api/admin-api.js';
import type { Config } from './api/admin-api.types.js';
import { renderAdminLayout } from './blocks/admin-layout/admin-layout.js';
import { renderAdminReports } from './blocks/admin-reports/admin-reports.js';
import { initConfigCreate } from './blocks/config-create/config-create.js';
import { renderConfigDetails } from './blocks/config-details/config-details.js';
import { initConfigList } from './blocks/config-list/config-list.js';

const root = getElement(document, '#root');

function redirectToLogin(error: unknown): boolean {
    if (root.inert || !(error instanceof ApiError) || error.status !== 401) return false;
    const path = location.pathname;
    const next = /^\/admin\/reports(?:\/profile\/\d+)?\/?$/.test(path) ? path : '/admin/';
    location.replace(`/login?next=${encodeURIComponent(next)}`);
    return true;
}

function renderLoadError(page: HTMLElement, error: unknown, retry: () => void): void {
    const forbidden = isForbidden(error);
    page.innerHTML = emptyStateTemplate({
        image: '/icons/mascot-error.svg',
        title: forbidden ? 'Нет доступа' : 'Не удалось загрузить настройки',
        text: forbidden ? 'Админка доступна пользователям с правами администратора.' : '',
        actions: forbidden
            ? [{ text: 'В приложение', view: 'primary', action: 'product' }]
            : [{ text: 'Повторить', view: 'primary', action: 'retry' }],
    });

    if (forbidden) {
        getElement(page, '[data-action="product"]').addEventListener('click', () =>
            location.assign('/'),
        );
    } else {
        getElement(page, '[data-action="retry"]').addEventListener('click', retry);
    }
}

async function startAdmin(): Promise<void> {
    root.textContent = 'Загрузка админки...';
    try {
        const admin = await getAdminMe();
        renderAdminLayout(root, admin.email);
        const main = getElement(root, '.admin-layout__main');
        const dialogs = getElement(root, '.admin-layout__dialogs');
        const router = new Router(main);
        const list = document.createElement('div');
        let setConfigItems: ((items: readonly Config[]) => void) | undefined;

        async function renderList(container: HTMLElement): Promise<void> {
            const page = document.createElement('div');
            page.textContent = 'Загрузка настроек...';
            container.replaceChildren(page);
            try {
                const [items, scopeInfo] = await Promise.all([
                    listConfigs(),
                    setConfigItems ? [] : listScopes(),
                ]);
                if (!page.isConnected) return;
                if (!setConfigItems) {
                    const scopes = scopeInfo.map(({ scope }) => scope);
                    const openCreate = initConfigCreate(
                        dialogs,
                        scopes,
                        async (draft) => {
                            try {
                                return await createConfig(draft);
                            } catch (error) {
                                redirectToLogin(error);
                                throw error;
                            }
                        },
                        (created) => {
                            if (list.isConnected) router.go(`/admin/configs/${created.id}`);
                        },
                    );
                    setConfigItems = initConfigList(list, scopes, openCreate);
                }
                setConfigItems(items);
                page.replaceWith(list);
            } catch (error) {
                if (page.isConnected && !redirectToLogin(error)) {
                    renderLoadError(page, error, () => void renderList(container));
                }
            }
        }

        router
            .register('/admin/', renderList)
            .register('/admin/configs', renderList)
            .register('/admin/configs/:configId', (container, router, { configId }) => {
                void renderConfigDetails(container, router, configId, redirectToLogin);
            })
            .register('/admin/reports', (container) =>
                renderAdminReports(container, redirectToLogin),
            )
            .register('/admin/reports/profile/:userId', (container, _router, { userId }) => {
                renderProfileViewPage(container, Number(userId), {
                    fromReports: true,
                    redirectToLogin,
                });
            })
            .register('*', () => router.go('/admin/configs', { replace: true }))
            .beforeEach((path) =>
                /^\/admin\/(?:configs(?:\/[^/]+)?|reports(?:\/profile\/[^/]+)?)\/$/.test(path)
                    ? path.slice(0, -1)
                    : null,
            )
            .onChange((path) => {
                document.title = path.startsWith('/admin/reports')
                    ? 'Жалобы — OnlineConf'
                    : 'OnlineConf — настройки';
                setActiveMenuLink(path === '/admin/' ? '/admin/configs' : path);
                root.querySelectorAll('.admin-sidebar__menu .menu__link').forEach((link) => {
                    if (link.classList.contains('menu__link_active')) {
                        link.setAttribute('aria-current', 'page');
                    } else {
                        link.removeAttribute('aria-current');
                    }
                });
            })
            .start();
    } catch (error) {
        if (!root.inert && !redirectToLogin(error)) renderLoadError(root, error, startAdmin);
    }
}

onAccountBlocked(() => showAccountBlockedModal(root));
void startAdmin();
