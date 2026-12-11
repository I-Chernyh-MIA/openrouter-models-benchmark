'use strict';

const benchmark = require('./src/benchmark');

const main = async () => {
    await benchmark.start(5);
};

main();
