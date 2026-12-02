const { exerciseQueryFootprints } = require('./queryFootprints.states.js');
exerciseQueryFootprints(require('competition-factory'));
console.log('[query footprints cjs] packed planner + partial-record guard passed');
