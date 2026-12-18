const express = require('express');
const { getProcessingTimes } = require('../services/processingTimes');

function createProcessingTimesRoutes({ db }) {
    const router = express.Router();
    router.get('/', async (_req, res) => {
        try {
            res.set('Cache-Control', 'public, max-age=600').json(await getProcessingTimes(db()));
        } catch (error) {
            console.error('Processing times failed:', error.message);
            res.status(503).set('Cache-Control', 'no-store').json({ error: 'Processing times are temporarily unavailable. Please try again.' });
        }
    });
    return router;
}
module.exports = { createProcessingTimesRoutes };
