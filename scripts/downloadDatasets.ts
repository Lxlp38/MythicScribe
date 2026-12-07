import ScriptComposer from './ScriptComposer';
import { downloadPublishedDatasets } from './suite/publishedDatasets';

const composer = new ScriptComposer({
    callbacks: [downloadPublishedDatasets],
    name: 'Download the Published datasets',
});

void composer.run();
