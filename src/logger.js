'use strict';

const fs = require('node:fs/promises');
const path = require('node:path');

/**
 * @param { 'info' | 'warn' | 'error' | 'log' } level
 */
function getConsole(level) {
    if (typeof level !== 'string') {
        return console.log;
    }

    switch (level.toLowerCase()) {
        case 'info':
            return console.info;
        case 'warn':
            return console.warn;
        case 'error':
            return console.error;
        case 'log':
        default:
            return console.log;
    }
}

/**
 * @param { string } logPath
 * @param { 'info' | 'warn' | 'error' | 'log' } level
 */
async function logger(logPath, level) {
    return async (...lines) => {
        const date = new Date().toISOString().split('T').join(' ');
        const line = lines
            .map((line) => {
                if (
                    ['bigint', 'boolean', 'number', 'string', 'symbol', 'undefined'].includes(
                        typeof line,
                    )
                ) {
                    return String(line);
                } else if (typeof line === 'function') {
                    return `[Function: ${line?.name}]`;
                }

                return JSON.stringify(line);
            })
            .join(' ');

        const consoleLine = ['info', 'warn', 'error'].includes(level)
            ? `[${date}] [${level.toUpperCase()}] ${line}`
            : `[${date}] ${line}`;

        getConsole(level)(consoleLine);
        await fs.appendFile(logPath, `${consoleLine}\n`, 'utf8');
    };
}

function createLogger(logFile = path.join(__dirname, './logger.log')) {
    const logPath = path.resolve(logFile);

    return {
        info: logger(logPath, 'info'),
        warn: logger(logPath, 'warn'),
        error: logger(logPath, 'error'),
        log: logger(logPath, 'log'),
    };
}

module.exports = {
    createLogger,
};
