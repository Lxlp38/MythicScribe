import * as path from 'path';
import * as fs from 'fs';
import crypto from 'crypto';

import { AtlasNode } from '../../src/common/datasets/types/AtlasNode';

function buildTree(dirPath: string): AtlasNode {
    const node: AtlasNode = {
        name: path.basename(dirPath),
        type: 'directory',
        children: [],
    };

    // Sorted as MythicChecker does, so that both write the same atlas.
    const entries = fs.readdirSync(dirPath).sort();

    for (const entry of entries) {
        const fullPath = path.join(dirPath, entry);
        const entryStat = fs.statSync(fullPath);
        if (entryStat.isDirectory()) {
            node.children!.push(buildTree(fullPath));
        } else {
            const content = fs.readFileSync(fullPath, 'utf8');
            const hash = generateEnumHash(entry, content);
            node.children!.push({
                name: entry,
                type: 'file',
                hash: hash,
            });
        }
    }

    return node;
}

function run(dir: string): AtlasNode | null {
    if (!dir) {
        console.error('Please provide a directory path.');
        return null;
    }

    const tree = buildTree(path.resolve(dir));
    return tree;
}

export function generateEnumAtlas() {
    // Not of `data`, which only versions before data-v2 read: MythicChecker writes that one's atlas.
    const dir = path.join(__dirname, '../../data-v2');
    const previousJsonPath = path.join(__dirname, '../../data-v2/atlas.json');
    // Remove previous atlas if it exists
    if (fs.existsSync(previousJsonPath)) {
        fs.unlinkSync(previousJsonPath);
    }

    const node = run(dir);
    if (node) {
        const outputPath = path.join(__dirname, '../../data-v2/atlas.json');
        fs.mkdirSync(path.dirname(outputPath), { recursive: true });
        fs.writeFileSync(outputPath, JSON.stringify(node, null, undefined), 'utf8');
        console.log(`Enum atlas generated at ${outputPath}`);
    }
}

// Hashes the file as the repo stores it (LF), so a checkout with CRLF files writes the same atlas.
function generateEnumHash(name: string, content: string): string {
    const stored = content.replace(/\r\n/g, '\n');
    return crypto
        .createHash('sha256')
        .update(name + stored)
        .digest('hex');
}
