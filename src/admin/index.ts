import { getElement } from '../utils/dom.js';
import { mockAdmin, mockConfigs, mockScopes } from './api/admin-mocks.js';
import { renderAdminLayout } from './blocks/admin-layout/admin-layout.js';
import { initConfigCreate } from './blocks/config-create/config-create.js';
import { initConfigList } from './blocks/config-list/config-list.js';

const root = getElement(document, '#root');
renderAdminLayout(root, mockAdmin.email);

const main = getElement(root, '.admin-layout__main');
const dialogs = getElement(root, '.admin-layout__dialogs');
const items = [...mockConfigs];

const openCreate = initConfigCreate(dialogs, mockScopes, ({ name, ...draft }) => {
    const key = `${draft.scope}.${name}`;
    if (items.some((item) => item.key === key)) {
        return 'Настройка с таким ключом уже существует.';
    }

    items.push({ ...draft, key, updated_at: new Date().toISOString(), updated_by: mockAdmin });
    setConfigItems(items);
    return null;
});

const setConfigItems = initConfigList(main, mockScopes, openCreate);
setConfigItems(items);
