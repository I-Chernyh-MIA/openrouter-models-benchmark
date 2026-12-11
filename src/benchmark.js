'use strict';

const fs = require('node:fs/promises');
const path = require('node:path');
const axios = require('axios');
const { createLogger } = require('./logger');

function parseIterationCount(value) {
    const count = Number(value);

    if (!Number.isSafeInteger(count) || count < 1) {
        throw new Error('Количество итераций должно быть положительным целым числом.');
    }

    return count;
}

async function loadRequests(requestFileName, modelsFileName) {
    const requestFilePath = path.resolve(requestFileName);
    const requestContents = await fs.readFile(requestFilePath, 'utf8');
    /** @type { object | null | unknown } */
    const request = JSON.parse(requestContents);

    if (typeof request !== 'object' || !Object.keys(request).length || !request) {
        throw new Error('Файл запроса должен содержать непустой JSON-объект.');
    }

    if (typeof request.url !== 'string' || request.url.length === 0) {
        throw new Error(`В файле запроса у объекта отсутствует URL.`);
    }

    const modelsFilePath = path.resolve(modelsFileName);
    const modelsContents = await fs.readFile(modelsFilePath, 'utf8');
    /** @type { string[] | unknown[] | unknown } */
    const models = JSON.parse(modelsContents);

    if (!Array.isArray(models) || !models.length) {
        throw new Error('Файл моделей должен содержать непустой JSON-массив.');
    }

    models.forEach((model, index) => {
        if (typeof model !== 'object' || !model?.model || !model?.effort) {
            throw new TypeError(
                `Ожидалось, что в модель #${index + 1} будет передан объект с непустыми полями 'model' и 'effort'.`,
            );
        }

        if (typeof model.model !== 'string') {
            throw new TypeError(`Ожидалось, в поле 'model' модели #${index + 1} будет строкой.`);
        }

        if (
            !['max', 'xhigh', 'high', 'medium', 'low', 'minimal', 'none', null].includes(
                model.effort,
            )
        ) {
            throw new RangeError(
                `Ожидалось, что в поле 'effort' модели #${index + 1} поступит одно из следующих значений: ` +
                    "'max', 'xhigh', 'high', 'medium', 'low', 'minimal', 'none', null",
            );
        }
    });

    return [request, models];
}

/**
 * @typedef {{
 *  prompt_tokens: number;
 *  completion_tokens: number;
 *  total_tokens: number;
 *  cached_tokens: number;
 *  cost: number;
 * }} UsageInfo
 */

/**
 * @typedef {{
 *  success: true;
 *  durationMs: number;
 *  usage_info: UsageInfo;
 * } | {
 *  success: false;
 *  durationMs: number
 * }} RequestResult
 */

/**
 * @returns { Promise<RequestResult> }
 */
async function executeRequest(config, output, requestIndex, iteration) {
    const startedAt = process.hrtime.bigint();

    try {
        const response = await axios(config);
        const stat = { success: true, durationMs: elapsedMilliseconds(startedAt) };

        if (response.data?.usage) {
            const { prompt_tokens, completion_tokens, total_tokens, prompt_tokens_details, cost } =
                response.data.usage;

            stat.usage_info = {
                prompt_tokens,
                completion_tokens,
                total_tokens,
                cached_tokens: prompt_tokens_details?.cached_tokens ?? 0,
                cost,
            };
        }

        await output(
            `Запрос ${requestIndex + 1}, итерация ${iteration + 1}: ${JSON.stringify(stat)}`,
        );

        return stat;
    } catch (e) {
        const stat = { success: false, durationMs: elapsedMilliseconds(startedAt) };

        await output(
            `Запрос ${requestIndex + 1}, итерация ${iteration + 1}: ${JSON.stringify(stat)}`,
        );
        await output('Response data:', e?.response?.data);

        return stat;
    }
}

function elapsedMilliseconds(startedAt) {
    return Number(process.hrtime.bigint() - startedAt) / 1_000_000;
}

/**
 * @param { RequestResult[] } results
 */
function summarize(results) {
    const durations = results.map(({ durationMs }) => durationMs).sort((a, b) => a - b);
    const totalDuration = durations.reduce((total, duration) => total + duration, 0);
    const nearestRank = (percentile) =>
        durations[Math.ceil((percentile / 100) * durations.length) - 1];

    /** @type { UsageInfo[] } */
    const usageInfo = results
        .filter(({ success, usage_info }) => success && usage_info)
        .map(({ usage_info }) => usage_info);
    const totalTokens = usageInfo.reduce(
        (total, usage) => ({
            input: {
                value: total.input.value + usage.prompt_tokens,
                length: total.input.length + 1,
            },
            output: {
                value: total.output.value + usage.completion_tokens,
                length: total.output.length + 1,
            },
            cached: {
                value: total.cached.value + usage.cached_tokens,
                length: usage.cached_tokens ? total.cached.length + 1 : total.cached.length,
            },
        }),
        {
            input: { value: 0, length: 0 },
            output: { value: 0, length: 0 },
            cached: { value: 0, length: 0 },
        },
    );
    const totalCost = usageInfo.reduce(
        (total, usage) => ({
            uncached: {
                value: total.uncached.value + (!usage.cached_tokens ? usage.cost : 0),
                length: !usage.cached_tokens ? total.uncached.length + 1 : total.uncached.length,
            },
            cached: {
                value: total.cached.value + (usage.cached_tokens && usage.cost),
                length: usage.cached_tokens ? total.cached.length + 1 : total.cached.length,
            },
        }),
        { uncached: { value: 0, length: 0 }, cached: { value: 0, length: 0 } },
    );

    const getAvg = ({ value, length }) => value / (length || 1);

    return {
        successful: results.filter(({ success }) => success).length,
        p50Ms: nearestRank(50),
        p95Ms: nearestRank(95),
        p99Ms: nearestRank(99),
        averageMs: totalDuration / durations.length,
        averageTokens: {
            input: getAvg(totalTokens.input),
            output: getAvg(totalTokens.output),
            cached: getAvg(totalTokens.cached),
        },
        averageCost: {
            uncached: getAvg(totalCost.uncached),
            cached: getAvg(totalCost.cached),
        },
    };
}

async function run(request, models, iterationCount, output) {
    const summaries = [];

    const before = new Date();

    const formatter = new Intl.DateTimeFormat('ru-RU', {
        timeZone: 'Asia/Novosibirsk',
        dateStyle: 'full',
        timeStyle: 'medium',
    });

    await output('=============== ЗАПУСК ТЕСТА ===============');
    await output(`Начало положено в ${formatter.format(before)}`);

    for (const [modelIndex, model] of models.entries()) {
        const config = { ...request };
        const { model: modelName, effort } = model;
        const requestLabel = `Модель ${modelName}, запрос ${modelIndex + 1}`;
        const results = [];

        config.data.model = modelName;
        config.data.reasoning.effort = effort;

        await output(`${requestLabel}: старт!`);

        for (let iteration = 0; iteration < iterationCount; iteration += 1) {
            results.push(await executeRequest(config, output, modelIndex, iteration));
        }

        const statistics = summarize(results);

        await output(
            `${requestLabel}: успешно ${statistics.successful}/${iterationCount}; ` +
                `время (мс): p50=${statistics.p50Ms.toFixed(2)}, ` +
                `p95=${statistics.p95Ms.toFixed(2)}, ` +
                `p99=${statistics.p99Ms.toFixed(2)}, ` +
                `avg=${statistics.averageMs.toFixed(2)}`,
        );

        await output(
            `Расход токенов (avg): ` +
                `входных=${statistics.averageTokens.input}, ` +
                `выходных=${statistics.averageTokens.output}, ` +
                `кэшировано=${statistics.averageTokens.cached}, ` +
                `всего=${statistics.averageTokens.input + statistics.averageTokens.output}`,
        );

        await output(
            `Затрачено $ на запрос (avg): ` +
                `чистый промпт=${statistics.averageCost.uncached}, ` +
                `где применимо кэширование=${statistics.averageCost.cached}`,
        );

        summaries.push(statistics);
    }

    const after = new Date();

    await output(`Тест закончен в ${formatter.format(after)}`);
    await output(`Времени затрачено: ${new Date(after - before).toISOString().slice(11, -1)}`);

    return summaries;
}

/**
 * @param  { string[] } args
 */
async function start(
    ...[
        iterationArgumentFuncArg,
        modelsFileFuncArg = path.join(__dirname, '../config/models.json'),
        requestFileFuncArg = path.join(__dirname, '../config/request.json'),
        logFileFuncArg = path.join(__dirname, '../benchmark.log'),
    ]
) {
    const args = () => {
        if (iterationArgumentFuncArg) {
            return [
                iterationArgumentFuncArg,
                modelsFileFuncArg,
                requestFileFuncArg,
                logFileFuncArg,
            ];
        }

        const [
            ,
            ,
            iterationTemp,
            modelsFileTemp = modelsFileFuncArg,
            requestFileTemp = requestFileFuncArg,
            logFileTemp = logFileFuncArg,
        ] = process.argv;

        return [iterationTemp, modelsFileTemp, requestFileTemp, logFileTemp];
    };

    const [iterationArgument, modelsFile, requestsFile, logFile] = args();

    if (!iterationArgument) {
        throw new Error(
            'Использование: node benchmark.js <число-итераций> [файл-моделей] [файл-запроса] [лог-файл]',
        );
    }

    const iterationCount = parseIterationCount(iterationArgument);
    const [request, models] = await loadRequests(requestsFile, modelsFile);

    const logger = await createLogger(logFile).info;

    await run(request, models, iterationCount, logger);
}

if (require.main === module) {
    start().catch((error) => {
        console.error(`Ошибка: ${error.message}`);
        process.exitCode = 1;
    });
}

module.exports = {
    start,
    executeRequest,
    loadRequests,
    parseIterationCount,
    run,
    summarize,
};
