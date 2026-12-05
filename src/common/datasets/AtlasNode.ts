import atlasJson from '../../../data-v2/atlas.json';
import { AtlasDirectoryNode, AtlasRootNodeImpl } from './types/AtlasNode';

export const atlasDataNode = new AtlasRootNodeImpl(atlasJson as AtlasDirectoryNode);
