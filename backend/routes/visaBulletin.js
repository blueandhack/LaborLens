const express = require('express');
const { getVisaBulletin } = require('../services/visaBulletin');

function createVisaBulletinRoutes({ db }) {
    const router = express.Router();
    router.get('/', async (_req, res) => {
        try {
            res.set('Cache-Control', 'public, max-age=600').json(await getVisaBulletin(db()));
        } catch (error) {
            console.error('Visa Bulletin failed:', error.message);
            res.status(503).set('Cache-Control', 'no-store').json({ error: 'Visa Bulletin dates are temporarily unavailable. Please try again.' });
        }
    });
    return router;
}
module.exports = { createVisaBulletinRoutes };
