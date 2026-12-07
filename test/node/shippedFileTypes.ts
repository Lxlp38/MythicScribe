import fileTypes from '../../data-v2/meta/filetypes.json';
import { setFileTypes } from '../../src/common/fileType';

/**
 * Puts the file types that the extension ships in use. Each test file has its own copy of the
 * extension's code, whose file types come with the Datasets: a test file that loads none needs this.
 */
export function useShippedFileTypes(): void {
    setFileTypes(fileTypes);
}
