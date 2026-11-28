import { ApiError } from '../api/api.js';
import { emptyStateTemplate } from '../blocks/empty-state/empty-state.js';
import { getElement } from '../utils/dom.js';
import { createConfig, getAdminMe, isForbidden, listConfigs, listScopes } from './api/admin-api.js';
import { renderAdminLayout } from './blocks/admin-layout/admin-layout.js';
import { initConfigCreate } from './blocks/config-create/config-create.js';
import { initConfigList } from './blocks/config-list/config-list.js';

const root = getElement(document, '#root');

function redirectToLogin(error: unknown): boolean {
    if (!(error instanceof ApiError) || error.status !== 401) return false;
    location.replace('/login?next=/admin/');
    return true;
}

function renderLoadError(error: unknown): void {
    const forbidden = isForbidden(error);
    root.innerHTML = emptyStateTemplate({
        image: '/icons/mascot-error.svg',
        title: forbidden ? 'Нет доступа' : 'Не удалось загрузить настройки',
        text: forbidden ? 'Админка доступна пользователям с правами администратора.' : '',
        actions: forbidden
            ? [{ text: 'В приложение', view: 'primary', href: '/' }]
            : [{ text: 'Повторить', view: 'primary', action: 'retry' }],
    });

    root.querySelector('[data-action="retry"]')?.addEventListener('click', startAdmin);
}

async function startAdmin(): Promise<void> {
    root.textContent = 'Загрузка настроек…';
    try {
        const admin = await getAdminMe();
        const [scopeInfo, items] = await Promise.all([listScopes(), listConfigs()]);
        const scopes = scopeInfo.map(({ scope }) => scope);

        renderAdminLayout(root, admin.email);
        const main = getElement(root, '.admin-layout__main');
        const dialogs = getElement(root, '.admin-layout__dialogs');
        const openCreate = initConfigCreate(dialogs, scopes, async (draft) => {
            try {
                const created = await createConfig(draft);
                items.push(created);
                items.sort((a, b) => a.key.localeCompare(b.key));
                setConfigItems(items);
            } catch (error) {
                redirectToLogin(error);
                throw error;
            }
        });
        const setConfigItems = initConfigList(main, scopes, openCreate);
        setConfigItems(items);
    } catch (error) {
        if (!redirectToLogin(error)) renderLoadError(error);
    }
}

void startAdmin();
