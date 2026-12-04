import atlasJson from '../../../data-v2/atlas.json';
import { AtlasDirectoryNode, AtlasFileNodeImpl, AtlasRootNodeImpl } from './types/AtlasNode';

export const atlasDataNode = new AtlasRootNodeImpl(atlasJson as AtlasDirectoryNode);

export const atlasJsonFileNode = new AtlasFileNodeImpl(
    {
        name: 'atlas.json',
        type: 'file',
        hash: 'static-internal',
    },
    'data-v2'
);
