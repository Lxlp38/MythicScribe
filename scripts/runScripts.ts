import ScriptComposer from './ScriptComposer';
import { generateDatasetTypes } from './suite/generateDatasetTypes';
import { generateEnumList } from './suite/generateEnumList';
import { writePackageData } from './suite/writePackageData';

const composer = new ScriptComposer({
    callbacks: [generateDatasetTypes, generateEnumList, writePackageData],
    name: 'Run Scripts',
});

void composer.run();
