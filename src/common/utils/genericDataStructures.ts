export abstract class ArrayListNode<T> {
    elements: T[] = [];

    constructor(elements: T[]) {
        for (const element of elements) {
            this.insert(element);
        }
    }

    // Should return true if value1 is considered less than value2.
    abstract compare(value1: T, value2: T | number): boolean;

    // Insert in the array in order using binary search for index lookup.
    insert(value: T): void {
        const index = this.findInsertionIndex(value);
        this.elements.splice(index, 0, value);
    }

    // Binary search to find the correct insertion index.
    private findInsertionIndex(value: T): number {
        let left = 0;
        let right = this.elements.length;
        while (left < right) {
            const mid = Math.floor((left + right) / 2);
            if (this.compare(this.elements[mid], value)) {
                left = mid + 1;
            } else {
                right = mid;
            }
        }
        return left;
    }

    // Binary search for the bound key.
    // For floor queries (floor = true), returns the greatest element ≤ value.
    // For ceiling queries (floor = false), returns the smallest element ≥ value.
    getBoundKey(value: T | number, floor = true): T | undefined {
        let left = 0;
        let right = this.elements.length - 1;

        while (left <= right) {
            const mid = Math.floor((left + right) / 2);
            if (this.compare(this.elements[mid], value)) {
                left = mid + 1;
            } else {
                right = mid - 1;
            }
        }

        if (floor) {
            return right >= 0 ? this.elements[right] : undefined;
        } else {
            return left < this.elements.length ? this.elements[left] : undefined;
        }
    }
}
