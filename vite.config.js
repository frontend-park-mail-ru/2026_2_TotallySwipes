import { resolve } from 'node:path';
import { defineConfig } from 'vite';
import Handlebars from 'handlebars';
import babel from '@rolldown/plugin-babel';
import checker from 'vite-plugin-checker';
import babelConfig from './babel.config.json' with { type: 'json' };

/**
 * Превращает .hbs в ES-модуль: шаблон компилируется при сборке,
 * а в браузер попадает только рантайм handlebars.
 *
 * @returns {import('vite').Plugin}
 */
function handlebarsPlugin() {
    return {
        name: 'handlebars',
        transform(code, id) {
            if (!id.endsWith('.hbs')) {
                return null;
            }

            const spec = Handlebars.precompile(code);

            return {
                code: [
                    "import Handlebars from 'handlebars/runtime';",
                    `export default Handlebars.template(${spec});`,
                ].join('\n'),
                map: null,
            };
        },
    };
}

function serveAdminEntry(server) {
    server.middlewares.use((req, res, next) => {
        const url = req.url ?? '';
        const location = url.replace(/^\/admin(?=\?|$)/, '/admin/');

        if (location !== url) {
            res.writeHead(308, { Location: location }).end();
            return;
        }

        if (
            (req.method === 'GET' || req.method === 'HEAD') &&
            /^\/admin\/(?:configs(?:\/[^/?]+)?|reports(?:\/profile\/[^/?]+)?)\/?(?:\?|$)/.test(url)
        ) {
            req.url = '/admin/index.html';
        }
        next();
    });
}

export default defineConfig({
    plugins: [
        {
            name: 'admin-entry',
            configureServer: serveAdminEntry,
            configurePreviewServer: serveAdminEntry,
        },
        handlebarsPlugin(),
        babel(babelConfig),
        checker({ typescript: true, enableBuild: false }),
    ],

    oxc: false,
    build: {
        rolldownOptions: {
            input: [
                resolve(import.meta.dirname, 'index.html'),
                resolve(import.meta.dirname, 'admin/index.html'),
            ],
        },
    },
    server: {
        host: true,
        port: 8000,
        strictPort: true,
    },
    preview: {
        host: true,
        port: 8000,
        strictPort: true,
    },
    optimizeDeps: {
        include: ['handlebars/runtime'],
    },
});
