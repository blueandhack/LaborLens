const express = require('express');
const { readFile } = require('node:fs/promises');
const { pathToFileURL } = require('node:url');
const path = require('node:path');
const { getProfile, suggestions, publicEmployer, listEmployers, featuredEmployers, sitemapEmployers, topSponsors } = require('../services/employers');
let renderer;
async function renderDocument(url, profile, employers, sponsors) {
    renderer ||= import(pathToFileURL(path.resolve(__dirname, '../../frontend/dist-ssr/entry-server.js')).href);
    const [module, template] = await Promise.all([renderer, readFile(path.resolve(__dirname, '../../frontend/dist/profile-shell.html'), 'utf8')]);
    return module.renderEmployerDocument(url, profile, template, employers, sponsors);
}
function createEmployerRoutes({ db, models, render = renderDocument }) {
    const api = express.Router(), pages = express.Router();
    const preparing = async slug => slug.length <= 110 && /^[a-z0-9-]+--[a-f0-9]{24}$/.test(slug)
        && !(await db().collection('discovery_state').findOne({ _id: 'employers' }, { projection: { ready: 1 }, maxTimeMS: 1000 }))?.ready;
    api.get('/status', async (_req, res, next) => {
        try {
            const [directory, worksites] = await Promise.all([db().collection('discovery_state').findOne({ _id: 'employers' }), db().collection('discovery_state').findOne({ _id: 'worksites' })]);
            res.set('Cache-Control', 'public, max-age=30').json({ ready: Boolean(directory?.ready), building: Boolean(directory?.building), updatedAt: directory?.updatedAt || null, worksites: worksites?.programs || {} });
        } catch (error) { next(error); }
    });
    api.get('/', async (req, res, next) => {
        try {
            if (req.query.directory === '1') return res.set('Cache-Control', 'public, max-age=30').json(await listEmployers(db(), req.query, { countOnly: req.query.count === 'only' }));
            const employers = req.query.q !== undefined ? await suggestions(db(), req.query.q)
                : (await featuredEmployers(db(), 20)).map(publicEmployer);
            res.set('Cache-Control', 'public, max-age=30').json({ employers });
        } catch (error) { next(error); }
    });
    // The ranking reads up to 1,500 summaries, so each process reuses it for an hour.
    let ranking = null;
    const sponsors = () => {
        if (!ranking || ranking.expires < Date.now()) {
            const value = topSponsors(db());
            ranking = { value, expires: Date.now() + 60 * 60 * 1000 };
            value.catch(() => { if (ranking?.value === value) ranking = null; });
        }
        return ranking.value;
    };
    api.get('/top-sponsors', async (_req, res, next) => {
        try { res.set('Cache-Control', 'public, max-age=300').json(await sponsors()); } catch (error) { next(error); }
    });
    api.get('/:slug', async (req, res, next) => {
        try {
            const profile = await getProfile(db(), models, req.params.slug);
            if (!profile) {
                if (await preparing(req.params.slug)) return res.status(503).set('Cache-Control', 'no-store').set('Retry-After', '30').json({ error: 'Employer directory is being prepared. Please try again shortly.' });
                return res.status(404).set('Cache-Control', 'no-store').json({ error: 'Employer profile not found.' });
            }
            res.set('Cache-Control', profile.ready ? 'public, max-age=60' : 'no-store').json(profile);
        } catch (error) { next(error); }
    });
    pages.get('/', async (req, res, next) => {
        if (req.originalUrl.split('?')[0].endsWith('/')) return res.redirect(301, '/employers' + (req.originalUrl.includes('?') ? req.originalUrl.slice(req.originalUrl.indexOf('?')) : ''));
        try {
            const directory = await listEmployers(db(), req.query);
            res.type('html').set('Cache-Control', 'public, max-age=60').send(await render(req.originalUrl, null, directory));
        } catch (error) { next(error); }
    });
    // Building the list reads every summary, so each process reuses it for an hour.
    let sitemap = null;
    pages.get('/sitemap.xml', async (_req, res, next) => {
        try {
            if (!sitemap || sitemap.expires < Date.now()) {
                const rows = await sitemapEmployers(db());
                const xml = '<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">' + [...new Map(rows.map(row => [row.slug, row])).values()].map(row => `<url><loc>https://laborlens.fyi/employers/${row.slug}</loc><lastmod>${row.updatedAt.toISOString()}</lastmod></url>`).join('') + '</urlset>';
                sitemap = { xml, expires: Date.now() + 60 * 60 * 1000 };
            }
            res.type('application/xml').set('Cache-Control', 'public, max-age=300').send(sitemap.xml);
        } catch (error) { next(error); }
    });
    pages.get('/top-h1b-sponsors', async (req, res, next) => {
        if (req.originalUrl.split('?')[0].endsWith('/')) return res.redirect(301, '/employers/top-h1b-sponsors');
        try {
            const ranking = await sponsors();
            // Sorted or filtered views share the page; only the default view is indexed.
            const indexable = ranking.employers.length > 0 && !req.originalUrl.includes('?');
            res.type('html').set('Cache-Control', 'public, max-age=300').set('X-Robots-Tag', indexable ? 'index, follow' : 'noindex, follow')
                .send(await render(req.originalUrl, null, null, ranking));
        } catch (error) { next(error); }
    });
    pages.get('/:slug', async (req, res, next) => {
        try {
            const profile = await getProfile(db(), models, req.params.slug);
            if (!profile && await preparing(req.params.slug)) return res.status(503).set('Cache-Control', 'no-store').set('Retry-After', '30')
                .set('X-Robots-Tag', 'noindex, follow').type('html').send(await render('/employers', null, []));
            if (profile && profile.slug !== req.params.slug) return res.redirect(301, '/employers/' + profile.slug);
            res.status(profile ? 200 : 404).set('Cache-Control', profile?.ready ? 'public, max-age=60' : 'no-store')
                .set('X-Robots-Tag', profile?.indexable ? 'index, follow' : 'noindex, follow').type('html')
                .send(await render(profile ? '/employers/' + profile.slug : '/not-found', profile));
        } catch (error) { next(error); }
    });
    function failure(error, _req, res, _next) {
        console.error('Employer discovery failed:', error.message);
        res.status(error.status || 503).set('Cache-Control', 'no-store').json({ error: error.status === 400 ? error.message : 'Employer information is temporarily unavailable. You can still search cases.' });
    }
    api.use(failure); pages.use(failure);
    return { api, pages };
}
module.exports = { createEmployerRoutes };
