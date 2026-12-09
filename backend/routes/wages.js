const express = require('express');
const mongoose = require('mongoose');
const models = require('../models/programModels');
const { getWageMeta, searchPlaces, lookupWages, compareAreas, caseProjection, caseWageContext } = require('../services/oflcWages');
const { titleOccupations, employerPay } = require('../services/lotteryInputs');

// Public reads of the OFLC wage tables, and the wage context shown on case pages.
function createWageRoutes({ db }) {
    const router = express.Router();
    const send = (res, maxAge) => async promise => {
        try {
            res.set('Cache-Control', `public, max-age=${maxAge}`).json(await promise);
        } catch (error) {
            if (error.status === 400) return res.status(400).set('Cache-Control', 'no-store').json({ error: error.message });
            console.error('Wage tables request failed:', error.message);
            res.status(503).set('Cache-Control', 'no-store').json({ error: error.status === 503 ? error.message : 'Wage levels are temporarily unavailable. Please try again.' });
        }
    };
    const text = value => typeof value === 'string' ? value : undefined;
    router.get('/meta', (_req, res) => send(res, 600)(getWageMeta(db())));
    router.get('/places', (req, res) => send(res, 600)(searchPlaces(db(), text(req.query.q))));
    router.get('/lookup', (req, res) => send(res, 600)(lookupWages(db(), { soc: text(req.query.soc), place: text(req.query.place), year: text(req.query.year) })));
    router.get('/compare', (req, res) => send(res, 600)(compareAreas(db(), { soc: text(req.query.soc), year: text(req.query.year) })));
    // Inputs for the H-1B lottery odds estimator, from the H-1B LCA disclosures.
    router.get('/titles', (req, res) => send(res, 3600)(titleOccupations(db(), text(req.query.q))));
    router.get('/employer-pay', (req, res) => send(res, 3600)(employerPay(db(), text(req.query.employer), text(req.query.soc))));
    router.get('/case/:id', async (req, res) => {
        if (!mongoose.isObjectIdOrHexString(req.params.id)) return res.status(404).json({ error: 'Case not found' });
        return send(res, 300)((async () => {
            const _id = new mongoose.Types.ObjectId(req.params.id);
            for (const [program, Model] of Object.entries(models)) {
                const record = await Model.collection.findOne({ _id }, { projection: caseProjection(program), maxTimeMS: 5000 });
                if (record) return caseWageContext(db(), record, program);
            }
            return { available: false, reason: 'no-case' };
        })());
    });
    return router;
}
module.exports = { createWageRoutes };
