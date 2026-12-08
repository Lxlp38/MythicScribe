import ScriptComposer from './ScriptComposer';
import { checkJsonFiles } from './suite/checkJsons';
import { ensurePublishedDatasets } from './suite/publishedDatasets';

const composer = new ScriptComposer({
    callbacks: [ensurePublishedDatasets, checkJsonFiles],
    name: 'Pre-Scripts',
});

void composer.run();
